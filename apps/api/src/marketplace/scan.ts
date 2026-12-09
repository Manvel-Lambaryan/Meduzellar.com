import { createHash } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';

/**
 * Marketplace M3: the checks behind a Product Passport. The archive is only read; nothing in it
 * is ever executed. Anything this code cannot fully read is refused (fail closed).
 * ponytail: runs in the API process for development; move to an isolated worker before any
 * wider use.
 */
export const scannerVersion = 'meduzellar-basic-1';

export const scanLimits = {
  /** Compressed upload (owner 2026-12-08). Hosted it goes straight to Blob. */
  archive: 50 * 1024 * 1024,
  entries: 5000,
  file: 50 * 1024 * 1024,
  total: 200 * 1024 * 1024,
} as const;

/** What these checks do not do; shown with every Passport. */
export const notCovered = [
  'virus signatures',
  'known vulnerabilities in dependencies',
  'licences',
  'in-depth code analysis',
  'running the code',
];

export type Check = {
  id: 'archive' | 'secrets' | 'binaries' | 'commands' | 'contents';
  result: 'passed' | 'notes' | 'failed';
  findings: string[];
};

export type Passport = {
  sha256: string;
  size: number;
  files: number;
  checkedAt: string;
  scanner: string;
  checks: Check[];
  notCovered: string[];
};

class Refused extends Error {}
const refuse = (reason: string): never => {
  throw new Refused(reason);
};

type Entry = { name: string; content: Buffer };

/** Reads a plain ZIP completely, or refuses it. */
function unzip(zip: Buffer): Entry[] {
  let end = zip.length - 22;
  while (end >= 0 && zip.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0 || end + 22 + zip.readUInt16LE(end + 20) !== zip.length) {
    refuse('Not a complete ZIP file');
  }
  const count = zip.readUInt16LE(end + 10);
  const start = zip.readUInt32LE(end + 16);
  if (count === 0) refuse('The archive is empty');
  if (count > scanLimits.entries) refuse('Too many files');
  if (start + zip.readUInt32LE(end + 12) !== end) refuse('Unexpected data in the archive');

  const entries: Entry[] = [];
  const spans: [number, number, boolean][] = [];
  let at = start;
  let total = 0;
  for (let index = 0; index < count; index++) {
    if (zip.readUInt32LE(at) !== 0x02014b50) refuse('Damaged archive directory');
    const flags = zip.readUInt16LE(at + 8);
    const method = zip.readUInt16LE(at + 10);
    const packed = zip.readUInt32LE(at + 20);
    const size = zip.readUInt32LE(at + 24);
    const nameLength = zip.readUInt16LE(at + 28);
    const mode = zip.readUInt32LE(at + 38) >>> 16;
    const local = zip.readUInt32LE(at + 42);
    const name = zip.toString('utf8', at + 46, at + 46 + nameLength);
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);

    if (flags & 1) refuse('Password-protected files cannot be checked');
    if (method !== 0 && method !== 8) refuse('Unsupported compression');
    if (
      !name ||
      /^[/\\]|^[a-z]:|\\|\0/i.test(name) ||
      name.split('/').some((part) => part === '..')
    ) {
      refuse('A file path points outside the archive');
    }
    if ((mode & 0o170000) === 0o120000) refuse('Symbolic links are not allowed');
    total += size;
    if (size > scanLimits.file || total > scanLimits.total) refuse('Unpacked files are too large');

    if (zip.readUInt32LE(local) !== 0x04034b50) refuse('Damaged file entry');
    const localName = zip.readUInt16LE(local + 26);
    if (zip.toString('utf8', local + 30, local + 30 + localName) !== name) {
      refuse('The archive describes a file in two different ways');
    }
    const data = local + 30 + localName + zip.readUInt16LE(local + 28);
    if (data + packed > start) refuse('Damaged file entry');
    spans.push([local, data + packed, (flags & 8) !== 0]);

    const raw = zip.subarray(data, data + packed);
    const content =
      method === 0 ? raw : inflateRawSync(raw, { maxOutputLength: Math.max(size, 1) });
    if (content.length !== size) refuse('A file does not match its declared size');
    if (!name.endsWith('/')) entries.push({ name, content });
  }

  // Every byte before the directory belongs to a listed file, so nothing can hide between them.
  spans.sort((a, b) => a[0] - b[0]);
  let expected = 0;
  let descriptor = false;
  for (const [from, to, hasDescriptor] of [...spans, [start, start, false] as const]) {
    const gap = from - expected;
    if (descriptor ? gap !== 12 && gap !== 16 : gap !== 0) refuse('Hidden data in the archive');
    expected = to;
    descriptor = hasDescriptor;
  }
  return entries;
}

const secrets: [string, RegExp][] = [
  ['private key', /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY(?: BLOCK)?-----/],
  ['AWS access key', /\bAKIA[0-9A-Z]{16}\b/],
  ['GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{60,})\b/],
  ['payment live key', /\b[sr]k_live_[A-Za-z0-9]{20,}\b/],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['Slack token', /\bxox[baprs]-[A-Za-z0-9-]{20,}\b/],
  ['AI provider key', /\bsk-(?:ant-|proj-)[A-Za-z0-9_-]{30,}/],
];

const commands: [string, RegExp][] = [
  ['downloads and runs a script', /\b(?:curl|wget)\b[^\n|]{0,200}\|\s*(?:sudo\s+)?(?:ba|z)?sh\b/],
  ['runs hidden (encoded) code', /\beval\s*\(\s*(?:atob|Buffer\.from)\s*\(/],
  ['encoded PowerShell command', /\bpowershell(?:\.exe)?\b[^\n]{0,100}\s-enc(?:odedcommand)?\b/i],
];

const blockedName =
  /\.(?:exe|dll|so|dylib|scr|msi|com|bat|cmd|ps1|vbs|jar|apk|zip|7z|rar|tar|gz|tgz|bz2|xz)$/i;

function isProgram(content: Buffer): boolean {
  if (content.length < 4) return false;
  const head = content.readUInt32BE(0);
  return (
    content.toString('latin1', 0, 2) === 'MZ' ||
    head === 0x7f454c46 ||
    head === 0xfeedface ||
    head === 0xfeedfacf ||
    head === 0xcffaedfe ||
    head === 0xcafebabe
  );
}

const check = (id: Check['id'], failed: string[], notes: string[] = []): Check => ({
  id,
  result: failed.length ? 'failed' : notes.length ? 'notes' : 'passed',
  findings: [...failed, ...notes].slice(0, 20),
});

export function scan(zip: Buffer, now = new Date()): { accepted: boolean; passport: Passport } {
  let entries: Entry[] = [];
  const archive: string[] = [];
  try {
    if (zip.length > scanLimits.archive) refuse('The archive is too large');
    entries = unzip(zip);
  } catch (error) {
    archive.push(error instanceof Refused ? error.message : 'The archive could not be read');
  }

  const leaked: string[] = [];
  const binaries: string[] = [];
  const risky: string[] = [];
  const notes: string[] = [];
  for (const { name, content } of entries) {
    // Findings name the file and the kind of problem, never the matched value.
    const shown = name.slice(0, 120);
    const base = name.split('/').pop()!.toLowerCase();
    const text = content.toString('latin1');
    if (/^\.env(?!\.(?:example|sample|template)$)(?:\..+)?$/.test(base)) {
      leaked.push(`${shown}: environment file`);
    }
    if (/^id_(?:rsa|ed25519|ecdsa|dsa)$/.test(base)) leaked.push(`${shown}: SSH key`);
    for (const [kind, pattern] of secrets) {
      if (pattern.test(text)) leaked.push(`${shown}: ${kind}`);
    }
    if (blockedName.test(base) || isProgram(content)) {
      binaries.push(`${shown}: program or nested archive`);
    }
    for (const [kind, pattern] of commands) {
      if (pattern.test(text)) risky.push(`${shown}: ${kind}`);
    }
    if (base === 'package.json' && /"(?:pre|post)?install"\s*:/.test(text)) {
      risky.push(`${shown}: runs a script on install`);
    }
  }
  if (entries.some(({ name }) => /(?:^|\/)node_modules\//.test(name))) {
    notes.push('node_modules is included');
  }
  if (entries.length && !entries.some(({ name }) => /(?:^|\/)readme(?:\.\w+)?$/i.test(name))) {
    notes.push('No README');
  }

  const checks = [
    check('archive', archive),
    // An unreadable archive fails every check: nothing in it was looked at.
    ...(archive.length
      ? []
      : [
          check('secrets', leaked),
          check('binaries', binaries),
          check('commands', risky),
          check('contents', [], notes),
        ]),
  ];
  return {
    accepted: checks.every((item) => item.result !== 'failed'),
    passport: {
      sha256: createHash('sha256').update(zip).digest('hex'),
      size: zip.length,
      files: entries.length,
      checkedAt: now.toISOString(),
      scanner: scannerVersion,
      checks,
      notCovered,
    },
  };
}
