import { eventSplitter } from './events';
import { parseInline, parseMarkdown, safeHref, type Inline } from './markdown';

const flat = (nodes: Inline[]): string =>
  nodes
    .map((node) =>
      node.type === 'text' || node.type === 'code'
        ? node.text
        : node.type === 'break'
          ? '\n'
          : flat(node.children),
    )
    .join('');

describe('the model’s Markdown (MA-DEC-043)', () => {
  test('headings, lists, code, quotes, tables and rules', () => {
    const blocks = parseMarkdown(
      [
        '## Plan',
        '1. First',
        '2. Second',
        '   - nested',
        '',
        '```ts',
        'const a = 1 < 2;',
        '```',
        '> quoted',
        '',
        '| Name | Count |',
        '| :--- | ----: |',
        '| one  | 1     |',
        '---',
        'Բարև **աշխարհ**',
      ].join('\n'),
    );
    expect(blocks.map((block) => block.type)).toEqual([
      'heading',
      'list',
      'code',
      'quote',
      'table',
      'rule',
      'paragraph',
    ]);
    const list = blocks[1] as Extract<(typeof blocks)[number], { type: 'list' }>;
    expect(list).toMatchObject({ ordered: true, start: 1 });
    expect(list.items).toHaveLength(2);
    expect(list.items[1]?.map((block) => block.type)).toEqual(['paragraph', 'list']);
    expect(blocks[2]).toEqual({ type: 'code', language: 'ts', text: 'const a = 1 < 2;' });
    const table = blocks[4] as Extract<(typeof blocks)[number], { type: 'table' }>;
    expect(table.header.map(flat)).toEqual(['Name', 'Count']);
    expect(table.rows.map((row) => row.map(flat))).toEqual([['one', '1']]);
  });

  test('inline code, emphasis and line breaks', () => {
    expect(parseInline('a `b*c` **d** _e_ snake_case_name\nf')).toEqual([
      { type: 'text', text: 'a ' },
      { type: 'code', text: 'b*c' },
      { type: 'text', text: ' ' },
      { type: 'strong', children: [{ type: 'text', text: 'd' }] },
      { type: 'text', text: ' ' },
      { type: 'em', children: [{ type: 'text', text: 'e' }] },
      { type: 'text', text: ' snake_case_name' },
      { type: 'break' },
      { type: 'text', text: 'f' },
    ]);
    expect(flat(parseInline('2 * 3 * 4 = 24'))).toBe('2 * 3 * 4 = 24');
  });

  test('HTML stays text, and only web links become links', () => {
    const [paragraph] = parseMarkdown('<img src=x onerror=alert(1)>');
    expect(paragraph).toMatchObject({ type: 'paragraph' });
    expect(flat((paragraph as { children: Inline[] }).children)).toContain('<img');
    expect(safeHref('javascript:alert(1)')).toBeNull();
    expect(safeHref('data:text/html,x')).toBeNull();
    expect(safeHref('/settings')).toBeNull();
    const links = parseInline('[ok](https://example.com) [bad](javascript:alert(1))');
    expect(links.filter((node) => node.type === 'link')).toHaveLength(1);
    expect(flat(links)).toContain('[bad](javascript:alert(1))');
    const image = parseInline('![pixel](https://example.com/p.webp)');
    expect(image).toEqual([
      {
        type: 'link',
        href: 'https://example.com/p.webp',
        children: [{ type: 'text', text: 'pixel' }],
      },
    ]);
  });

  test('a code fence still being written runs to the end', () => {
    expect(parseMarkdown('Text\n```js\nlet x')).toEqual([
      { type: 'paragraph', children: [{ type: 'text', text: 'Text' }] },
      { type: 'code', language: 'js', text: 'let x' },
    ]);
  });

  test('odd input ends quickly', () => {
    const started = Date.now();
    parseMarkdown(`${'*a '.repeat(3000)}\n${'[x]('.repeat(2000)}\n${'> '.repeat(3000)}x`);
    expect(Date.now() - started).toBeLessThan(2000);
  });
});

describe('server-sent events', () => {
  test('events split across chunks, comments skipped', () => {
    const split = eventSplitter();
    expect(split(': keep-alive\n\nevent: delta\ndata: {"te')).toEqual([]);
    expect(split('xt":"a"}\n\nevent: done\ndata: {}\n\n')).toEqual([
      { event: 'delta', data: '{"text":"a"}' },
      { event: 'done', data: '{}' },
    ]);
  });
});
