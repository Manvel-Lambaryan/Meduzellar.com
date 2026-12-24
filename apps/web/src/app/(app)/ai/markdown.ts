/**
 * The Markdown a model writes, read into a tree that React renders as elements: the text is
 * never treated as HTML. Links keep only http(s) addresses; images become links.
 */
export type Inline =
  | { type: 'text'; text: string }
  | { type: 'code'; text: string }
  | { type: 'break' }
  | { type: 'strong' | 'em'; children: Inline[] }
  | { type: 'link'; href: string; children: Inline[] };

export type Block =
  | { type: 'paragraph'; children: Inline[] }
  | { type: 'heading'; level: 1 | 2 | 3; children: Inline[] }
  | { type: 'code'; language: string; text: string }
  | { type: 'list'; ordered: boolean; start: number; items: Block[][] }
  | { type: 'quote'; children: Block[] }
  | { type: 'table'; header: Inline[][]; rows: Inline[][][] }
  | { type: 'rule' };

/** Deeper nesting than this is read as plain text. */
const maxDepth = 6;

export function safeHref(raw: string): string | null {
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

const letter = /[\p{L}\p{N}]/u;

export function parseInline(text: string, depth = 0): Inline[] {
  const out: Inline[] = [];
  let buffer = '';
  const flush = () => {
    if (buffer) out.push({ type: 'text', text: buffer });
    buffer = '';
  };
  let i = 0;
  while (i < text.length) {
    const char = text[i]!;
    const next = text[i + 1] ?? '';
    if (char === '\\' && /[\\`*_[\]()#+\-.!>|~]/.test(next)) {
      buffer += next;
      i += 2;
      continue;
    }
    if (char === '\n') {
      flush();
      out.push({ type: 'break' });
      i += 1;
      continue;
    }
    if (char === '`') {
      let ticks = 1;
      while (text[i + ticks] === '`') ticks += 1;
      const fence = '`'.repeat(ticks);
      const close = text.indexOf(fence, i + ticks);
      if (close > -1 && text[close + ticks] !== '`') {
        flush();
        out.push({
          type: 'code',
          text: text.slice(i + ticks, close).replace(/^ (.+) $/s, '$1'),
        });
        i = close + ticks;
        continue;
      }
      buffer += fence;
      i += ticks;
      continue;
    }
    if (depth < maxDepth && (char === '[' || (char === '!' && next === '['))) {
      const match = /^!?\[([^\]\n]{0,500})\]\(\s*<?([^()\s<>]{1,2000})>?\s*\)/.exec(
        text.slice(i, i + 2600),
      );
      const href = match && safeHref(match[2]!);
      if (match && href) {
        flush();
        out.push({ type: 'link', href, children: parseInline(match[1] || href, depth + 1) });
        i += match[0].length;
        continue;
      }
    }
    if (depth < maxDepth && (char === '*' || char === '_')) {
      const mark = next === char ? char + char : char;
      const start = i + mark.length;
      const opens =
        start < text.length &&
        !/\s/.test(text[start]!) &&
        !(char === '_' && letter.test(text[i - 1] ?? ''));
      if (opens) {
        let close = text.indexOf(mark, start + 1);
        while (
          close > -1 &&
          (/\s/.test(text[close - 1]!) ||
            (char === '_' && letter.test(text[close + mark.length] ?? '')))
        ) {
          close = text.indexOf(mark, close + 1);
        }
        if (close > -1) {
          flush();
          out.push({
            type: mark.length === 2 ? 'strong' : 'em',
            children: parseInline(text.slice(start, close), depth + 1),
          });
          i = close + mark.length;
          continue;
        }
      }
      buffer += mark;
      i += mark.length;
      continue;
    }
    buffer += char;
    i += 1;
  }
  flush();
  return out;
}

const fenceLine = /^ {0,3}(`{3,}|~{3,}) *([\w+#.-]*)[^`]*$/;
const headingLine = /^ {0,3}(#{1,6})\s+(.*)$/;
const ruleLine = /^ {0,3}([-*_])(\s*\1){2,}\s*$/;
const quoteLine = /^ {0,3}> ?/;
const itemLine = /^( *)([-*+]|\d{1,9}[.)])(\s+|$)/;
const tableRule = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((cell) => cell.trim());

const startsBlock = (line: string) =>
  fenceLine.test(line) ||
  headingLine.test(line) ||
  ruleLine.test(line) ||
  quoteLine.test(line) ||
  itemLine.test(line);

export function parseMarkdown(source: string, depth = 0): Block[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  if (depth > maxDepth) return [{ type: 'paragraph', children: [{ type: 'text', text: source }] }];
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (!line.trim()) {
      i += 1;
      continue;
    }
    const fence = fenceLine.exec(line);
    if (fence) {
      const [, mark, language] = fence;
      const closing = new RegExp(`^ {0,3}${mark![0]}{${mark!.length},}\\s*$`);
      const indent = line.length - line.trimStart().length;
      const body: string[] = [];
      i += 1;
      // While the answer is still arriving, an open fence runs to the end.
      while (i < lines.length && !closing.test(lines[i]!)) {
        body.push(lines[i]!.replace(new RegExp(`^ {0,${indent}}`), ''));
        i += 1;
      }
      i += 1;
      blocks.push({ type: 'code', language: language ?? '', text: body.join('\n') });
      continue;
    }
    const heading = headingLine.exec(line);
    if (heading) {
      blocks.push({
        type: 'heading',
        level: Math.min(heading[1]!.length, 3) as 1 | 2 | 3,
        children: parseInline(heading[2]!.replace(/\s+#+\s*$/, '')),
      });
      i += 1;
      continue;
    }
    if (ruleLine.test(line)) {
      blocks.push({ type: 'rule' });
      i += 1;
      continue;
    }
    if (quoteLine.test(line)) {
      const quoted: string[] = [];
      while (i < lines.length && quoteLine.test(lines[i]!)) {
        quoted.push(lines[i]!.replace(quoteLine, ''));
        i += 1;
      }
      blocks.push({ type: 'quote', children: parseMarkdown(quoted.join('\n'), depth + 1) });
      continue;
    }
    if (line.includes('|') && tableRule.test(lines[i + 1] ?? '') && lines[i + 1]!.includes('-')) {
      const header = cells(line).map((cell) => parseInline(cell));
      const rows: Inline[][][] = [];
      i += 2;
      while (i < lines.length && lines[i]!.includes('|') && lines[i]!.trim()) {
        rows.push(cells(lines[i]!).map((cell) => parseInline(cell)));
        i += 1;
      }
      blocks.push({ type: 'table', header, rows });
      continue;
    }
    const item = itemLine.exec(line);
    if (item) {
      const indent = item[1]!.length;
      const ordered = /\d/.test(item[2]!);
      const items: string[][] = [];
      let start = 1;
      if (ordered) start = Number.parseInt(item[2]!, 10);
      while (i < lines.length) {
        const current = lines[i]!;
        const marker = itemLine.exec(current);
        if (marker && marker[1]!.length <= indent + 1) {
          if (marker[1]!.length < indent || /\d/.test(marker[2]!) !== ordered) break;
          items.push([current.slice(marker[0].length)]);
        } else if (!current.trim()) {
          // A blank line ends the list unless more of it follows.
          const after = lines.slice(i + 1).find((entry) => entry.trim()) ?? '';
          const more = itemLine.exec(after);
          if (!(after.startsWith(' '.repeat(indent + 2)) || more?.[1]?.length === indent)) break;
          items.at(-1)?.push('');
        } else if (current.startsWith(' '.repeat(indent + 2))) {
          items.at(-1)?.push(current.slice(indent + 2));
        } else if (!startsBlock(current) && items.length && items.at(-1)!.at(-1)?.trim()) {
          items.at(-1)!.push(current.trim());
        } else break;
        i += 1;
      }
      blocks.push({
        type: 'list',
        ordered,
        start,
        items: items.map((entry) => parseMarkdown(entry.join('\n'), depth + 1)),
      });
      continue;
    }
    const paragraph: string[] = [line];
    i += 1;
    const startsTable = () => lines[i]!.includes('|') && tableRule.test(lines[i + 1] ?? '');
    while (i < lines.length && lines[i]!.trim() && !startsBlock(lines[i]!) && !startsTable()) {
      paragraph.push(lines[i]!);
      i += 1;
    }
    blocks.push({ type: 'paragraph', children: parseInline(paragraph.join('\n').trim()) });
  }
  return blocks;
}
