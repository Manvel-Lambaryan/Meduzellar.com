import { appendPeoplePage } from './people-search';

const first = { kind: 'results' as const, items: [], q: 'abc', nextCursor: 'next' };
const page = { items: [{ accountId: 'b', username: 'abc', displayName: 'B' }], nextCursor: null };

it('ignores a late page from an earlier search even when the same query was entered again', () => {
  const repeated = { ...first };
  expect(appendPeoplePage(repeated, first, page)).toBe(repeated);
});

it('only appends one response for the requested page', () => {
  const current = appendPeoplePage(first, first, page);
  expect(current).toEqual({ ...first, ...page });
  expect(appendPeoplePage(current, first, page)).toBe(current);
});
