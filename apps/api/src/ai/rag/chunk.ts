/**
 * Splits a document into passages for retrieval: along headings and paragraphs, then
 * sentences, with a configurable size and overlap. Each passage keeps its heading path.
 */
export type Chunk = { ordinal: number; heading: string; content: string };
export type ChunkSettings = { chunkChars: number; overlapChars: number };

export const maxChunks = 500;

type Section = { path: string[]; paragraphs: string[] };

function sections(text: string): Section[] {
  const result: Section[] = [];
  const stack: string[] = [];
  let section: Section = { path: [], paragraphs: [] };
  let paragraph: string[] = [];
  let fenced = false;
  const endParagraph = () => {
    const value = paragraph.join('\n').trim();
    if (value) section.paragraphs.push(value);
    paragraph = [];
  };
  const endSection = () => {
    endParagraph();
    if (section.paragraphs.length) result.push(section);
  };
  for (const line of text.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    const heading = fenced ? null : line.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (heading) {
      endSection();
      stack.length = heading[1]!.length - 1;
      stack[heading[1]!.length - 1] = heading[2]!;
      section = { path: stack.filter(Boolean), paragraphs: [] };
    } else if (!line.trim() && !fenced) {
      endParagraph();
    } else {
      paragraph.push(line);
    }
  }
  endSection();
  return result;
}

/** Pieces no longer than `size`, cut after sentences where possible, else between words. */
function pieces(paragraph: string, size: number): string[] {
  if (paragraph.length <= size) return [paragraph];
  const result: string[] = [];
  let current = '';
  for (const sentence of paragraph.split(/(?<=[.!?…։:;])\s+|\n/u)) {
    let rest = sentence;
    while (rest.length > size) {
      const space = rest.lastIndexOf(' ', size);
      const cut = space > size / 2 ? space : size;
      if (current) result.push(current);
      current = '';
      result.push(rest.slice(0, cut).trim());
      rest = rest.slice(cut).trim();
    }
    if (!rest) continue;
    if (current && current.length + rest.length + 1 > size) {
      result.push(current);
      current = rest;
    } else {
      current = current ? `${current} ${rest}` : rest;
    }
  }
  if (current) result.push(current);
  return result;
}

/** The last words of a passage, at most `chars` long, repeated at the start of the next. */
function tail(value: string, chars: number): string {
  if (chars <= 0 || value.length <= chars) return chars <= 0 ? '' : value;
  const cut = value.slice(-chars);
  const space = cut.search(/\s/);
  return space >= 0 ? cut.slice(space).trim() : cut;
}

export function chunkDocument(title: string, text: string, settings: ChunkSettings): Chunk[] {
  const { chunkChars, overlapChars } = settings;
  const chunks: Chunk[] = [];
  const seen = new Set<string>();
  const add = (heading: string, content: string) => {
    if (!content || seen.has(content) || chunks.length >= maxChunks) return;
    seen.add(content);
    chunks.push({ ordinal: chunks.length, heading, content });
  };
  for (const section of sections(text)) {
    const heading = [title, ...section.path.filter((part) => part !== title)]
      .join(' › ')
      .slice(0, 200);
    let current = '';
    let fresh = 0;
    for (const paragraph of section.paragraphs) {
      for (const piece of pieces(paragraph, chunkChars - overlapChars)) {
        if (fresh && current.length + piece.length + 2 > chunkChars) {
          add(heading, current);
          current = tail(current, overlapChars);
          fresh = 0;
        }
        current = current ? `${current}\n\n${piece}` : piece;
        fresh += piece.length;
      }
    }
    if (fresh) add(heading, current);
  }
  return chunks;
}
