import { chunkDocument, maxChunks } from './chunk.js';

const settings = { chunkChars: 200, overlapChars: 40 };

test('passages keep their heading path and stay within the size', () => {
  const text = [
    '# Selling',
    '## Fees',
    'Sellers pay no fees during the beta. '.repeat(12),
    '## Payouts',
    'Payouts are weekly.',
  ].join('\n\n');
  const chunks = chunkDocument('Marketplace', text, settings);
  expect(chunks.map((chunk) => chunk.ordinal)).toEqual(chunks.map((_, index) => index));
  expect(chunks[0]!.heading).toBe('Marketplace › Selling › Fees');
  expect(chunks.at(-1)).toMatchObject({
    heading: 'Marketplace › Selling › Payouts',
    content: 'Payouts are weekly.',
  });
  for (const chunk of chunks) expect(chunk.content.length).toBeLessThanOrEqual(240);
});

test('long text overlaps from one passage to the next', () => {
  const words = Array.from({ length: 120 }, (_, index) => `word${index}`).join(' ');
  const chunks = chunkDocument('T', words, settings);
  expect(chunks.length).toBeGreaterThan(2);
  const firstOfSecond = chunks[1]!.content.split(/\s+/)[0]!;
  expect(chunks[0]!.content).toContain(firstOfSecond);
});

test('repeated passages and code fences are handled, and a document has a passage limit', () => {
  const twice = chunkDocument('T', 'Same text.\n\nSame text.', settings);
  expect(twice).toHaveLength(1);
  const fenced = chunkDocument('T', '```\n# not a heading\n```', settings);
  expect(fenced[0]!.heading).toBe('T');
  const many = Array.from({ length: 700 }, (_, index) => `# H${index}\nText ${index}.`).join('\n');
  expect(chunkDocument('T', many, settings)).toHaveLength(maxChunks);
});
