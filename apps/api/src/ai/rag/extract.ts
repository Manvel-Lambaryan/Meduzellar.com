/**
 * Text from uploaded files (MA-DEC-044): TXT, Markdown, DOCX and PDF. A file is data only:
 * nothing in it is run, and archive members and pages are read with fixed limits.
 */
import { inflateRawSync } from 'node:zlib';
import { StudioError } from '../studio/errors.js';
import { cleanText } from './text.js';

export const uploadLimits = {
  bytes: 5 * 1024 * 1024,
  chars: 300_000,
  pages: 300,
  docxXmlBytes: 20 * 1024 * 1024,
} as const;

export type FileKind = 'txt' | 'markdown' | 'docx' | 'pdf';

export const mimeOf: Record<FileKind, string> = {
  txt: 'text/plain',
  markdown: 'text/markdown',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pdf: 'application/pdf',
};

export function fileKind(name: string): FileKind | undefined {
  const extension = name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  if (extension === 'txt') return 'txt';
  if (extension === 'md' || extension === 'markdown') return 'markdown';
  if (extension === 'docx') return 'docx';
  if (extension === 'pdf') return 'pdf';
  return undefined;
}

const unreadable = (reason: string) => new StudioError('EXTRACTION_FAILED', { reason });

function plainText(data: Buffer): string {
  const utf16 = data.length > 1 && data[0] === 0xff && data[1] === 0xfe;
  let value: string;
  try {
    value = new TextDecoder(utf16 ? 'utf-16le' : 'utf-8', { fatal: true }).decode(data);
  } catch {
    throw unreadable('NOT_UTF8');
  }
  if (value.includes('\u0000')) throw new StudioError('UNSUPPORTED_FILE', { reason: 'BINARY' });
  return value;
}

/** One member of a ZIP archive, found through the central directory. */
export function zipMember(data: Buffer, member: string, maxBytes: number): Buffer | undefined {
  const end = data.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0 || end + 22 > data.length) throw unreadable('NOT_A_ZIP');
  const entries = data.readUInt16LE(end + 10);
  let at = data.readUInt32LE(end + 16);
  for (let index = 0; index < entries && at + 46 <= data.length; index += 1) {
    if (data.readUInt32LE(at) !== 0x02014b50) throw unreadable('BAD_ARCHIVE');
    const flags = data.readUInt16LE(at + 8);
    const method = data.readUInt16LE(at + 10);
    const size = data.readUInt32LE(at + 20);
    const nameLength = data.readUInt16LE(at + 28);
    const skip = data.readUInt16LE(at + 30) + data.readUInt16LE(at + 32);
    const local = data.readUInt32LE(at + 42);
    const name = data.toString('utf8', at + 46, at + 46 + nameLength);
    at += 46 + nameLength + skip;
    if (name !== member) continue;
    if (flags & 1) throw unreadable('ENCRYPTED');
    if (local + 30 > data.length || data.readUInt32LE(local) !== 0x04034b50) {
      throw unreadable('BAD_ARCHIVE');
    }
    const start = local + 30 + data.readUInt16LE(local + 26) + data.readUInt16LE(local + 28);
    const content = data.subarray(start, start + size);
    if (method === 0) {
      if (content.length > maxBytes) throw unreadable('TOO_LARGE_INSIDE');
      return content;
    }
    if (method !== 8) throw unreadable('UNSUPPORTED_COMPRESSION');
    try {
      return inflateRawSync(content, { maxOutputLength: maxBytes });
    } catch {
      throw unreadable('BAD_ARCHIVE');
    }
  }
  return undefined;
}

const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decodeXml = (value: string) =>
  value.replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos);/gi, (all, name: string) => {
    if (name[0] !== '#') return entities[name.toLowerCase()] ?? all;
    const code =
      name[1] === 'x' || name[1] === 'X'
        ? Number.parseInt(name.slice(2), 16)
        : Number.parseInt(name.slice(1), 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });

/** Paragraphs of a Word document, headings as Markdown headings. */
export function docxText(data: Buffer): string {
  const xml = zipMember(data, 'word/document.xml', uploadLimits.docxXmlBytes);
  if (!xml) throw new StudioError('UNSUPPORTED_FILE', { reason: 'NOT_DOCX' });
  const paragraphs = xml.toString('utf8').split('</w:p>');
  const lines: string[] = [];
  let chars = 0;
  for (const paragraph of paragraphs) {
    const style = paragraph.match(/<w:pStyle\s+w:val="([^"]+)"/)?.[1] ?? '';
    const level = style === 'Title' ? 1 : Number(style.match(/^heading\s?([1-6])$/i)?.[1] ?? 0);
    let value = '';
    for (const match of paragraph.matchAll(
      /<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\s*\/>|<w:(?:br|cr)(?:\s[^>]*)?\/>/g,
    )) {
      value +=
        match[1] !== undefined ? decodeXml(match[1]) : match[0].includes('tab') ? '\t' : '\n';
    }
    if (!value.trim()) continue;
    lines.push(level ? `${'#'.repeat(level)} ${value.trim()}` : value);
    chars += value.length;
    if (chars > uploadLimits.chars) break;
  }
  return lines.join('\n\n');
}

async function pdfText(data: Buffer): Promise<string> {
  // ESM-only, and PDF.js is large: loaded on first use.
  const { getDocumentProxy } = await import('unpdf');
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>>;
  try {
    // The bundled PDF.js evaluates no code from the file (it has no eval or Function calls).
    pdf = await getDocumentProxy(new Uint8Array(data));
  } catch (error) {
    throw unreadable(
      (error as { name?: string }).name === 'PasswordException' ? 'PASSWORD' : 'BAD_PDF',
    );
  }
  try {
    if (pdf.numPages > uploadLimits.pages) throw unreadable('TOO_MANY_PAGES');
    const pages: string[] = [];
    let chars = 0;
    for (let number = 1; number <= pdf.numPages && chars <= uploadLimits.chars; number += 1) {
      const page = await pdf.getPage(number);
      const content = await page.getTextContent();
      let value = '';
      for (const item of content.items) {
        if (!('str' in item)) continue;
        value += item.str + (item.hasEOL ? '\n' : '');
      }
      chars += value.length;
      pages.push(value);
    }
    return pages.join('\n\n');
  } finally {
    await pdf.cleanup().catch(() => undefined);
  }
}

/** The text of an upload. Rejects with a StudioError the person can act on. */
export async function extractText(
  name: string,
  data: Buffer,
): Promise<{
  kind: FileKind;
  text: string;
}> {
  const kind = fileKind(name);
  if (!kind) throw new StudioError('UNSUPPORTED_FILE', { reason: 'EXTENSION' });
  if (!data.length) throw unreadable('EMPTY');
  if (data.length > uploadLimits.bytes) throw new StudioError('FILE_TOO_LARGE');
  if (kind === 'pdf' && data.subarray(0, 5).toString('latin1') !== '%PDF-') {
    throw new StudioError('UNSUPPORTED_FILE', { reason: 'NOT_PDF' });
  }
  if (kind === 'docx' && data.readUInt32LE(0) !== 0x04034b50) {
    throw new StudioError('UNSUPPORTED_FILE', { reason: 'NOT_DOCX' });
  }
  const raw =
    kind === 'pdf' ? await pdfText(data) : kind === 'docx' ? docxText(data) : plainText(data);
  const text = cleanText(raw);
  if (!text) throw unreadable('NO_TEXT');
  if (text.length > uploadLimits.chars) throw new StudioError('FILE_TOO_LARGE', { reason: 'TEXT' });
  return { kind, text };
}
