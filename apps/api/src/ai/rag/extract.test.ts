import { deflateRawSync } from 'node:zlib';
import { StudioError } from '../studio/errors.js';
import { extractText, uploadLimits } from './extract.js';

/** A ZIP archive with these members, stored or deflated. */
function zip(members: Record<string, string>, { deflate = true, flags = 0 } = {}): Buffer {
  const parts: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(members)) {
    const raw = Buffer.from(content);
    const data = deflate ? deflateRawSync(raw) : raw;
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(flags, 6);
    header.writeUInt16LE(deflate ? 8 : 0, 8);
    header.writeUInt32LE(data.length, 18);
    header.writeUInt32LE(raw.length, 22);
    header.writeUInt16LE(name.length, 26);
    parts.push(header, Buffer.from(name), data);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(flags, 8);
    entry.writeUInt16LE(deflate ? 8 : 0, 10);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(raw.length, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(offset, 42);
    directory.push(entry, Buffer.from(name));
    offset += 30 + name.length + data.length;
  }
  const central = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(members).length, 8);
  end.writeUInt16LE(Object.keys(members).length, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, central, end]);
}

const paragraph = (text: string, style?: string) =>
  `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;

const reason = async (name: string, data: Buffer) =>
  extractText(name, data).catch((error: StudioError) => [error.code, error.detail.reason]);

test('TXT and Markdown are read as UTF-8 or UTF-16', async () => {
  expect(await extractText('a.txt', Buffer.from('Բարև\r\n\r\n\r\nworld'))).toEqual({
    kind: 'txt',
    text: 'Բարև\n\nworld',
  });
  const utf16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('# Title', 'utf16le')]);
  expect(await extractText('a.MD', utf16)).toEqual({ kind: 'markdown', text: '# Title' });
});

test('a Word document gives its paragraphs with headings, never its markup', async () => {
  const document = `<w:document><w:body>${paragraph('Fees', 'Heading1')}${paragraph('No fees &amp; no &lt;script&gt;.')}</w:body></w:document>`;
  for (const deflate of [true, false]) {
    expect(
      await extractText('a.docx', zip({ 'word/document.xml': document }, { deflate })),
    ).toEqual({ kind: 'docx', text: '# Fees\n\nNo fees & no <script>.' });
  }
});

test('files that are not what they claim, or are unsafe, are refused', async () => {
  expect(await reason('a.exe', Buffer.from('MZ'))).toEqual(['UNSUPPORTED_FILE', 'EXTENSION']);
  expect(await reason('a.pdf', Buffer.from('hello'))).toEqual(['UNSUPPORTED_FILE', 'NOT_PDF']);
  expect(await reason('a.docx', Buffer.from('hello'))).toEqual(['UNSUPPORTED_FILE', 'NOT_DOCX']);
  expect(await reason('a.docx', zip({ 'other.xml': '<a/>' }))).toEqual([
    'UNSUPPORTED_FILE',
    'NOT_DOCX',
  ]);
  expect(await reason('a.docx', zip({ 'word/document.xml': 'x' }, { flags: 1 }))).toEqual([
    'EXTRACTION_FAILED',
    'ENCRYPTED',
  ]);
  const bomb = 'x'.repeat(uploadLimits.docxXmlBytes + 1);
  expect(await reason('a.docx', zip({ 'word/document.xml': bomb }))).toEqual([
    'EXTRACTION_FAILED',
    'BAD_ARCHIVE',
  ]);
  expect(await reason('a.txt', Buffer.from([0x50, 0x00, 0x51]))).toEqual([
    'UNSUPPORTED_FILE',
    'BINARY',
  ]);
  expect(await reason('a.txt', Buffer.from([0xc3, 0x28]))).toEqual([
    'EXTRACTION_FAILED',
    'NOT_UTF8',
  ]);
  expect(await reason('a.txt', Buffer.from('   \n\n'))).toEqual(['EXTRACTION_FAILED', 'NO_TEXT']);
  expect((await reason('a.txt', Buffer.alloc(uploadLimits.bytes + 1, 'a'))) as unknown).toEqual([
    'FILE_TOO_LARGE',
    undefined,
  ]);
});
