import type { PersonView } from './api';

export type PeopleSearchState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'error'; text: string }
  | { kind: 'results'; items: PersonView[]; nextCursor: string | null; q: string };

/** A repeated term can have a different cursor and results after a new search. */
export function appendPeoplePage(
  current: PeopleSearchState,
  requested: Extract<PeopleSearchState, { kind: 'results' }>,
  page: { items: PersonView[]; nextCursor: string | null },
): PeopleSearchState {
  if (current !== requested) return current;
  return { ...requested, items: [...requested.items, ...page.items], nextCursor: page.nextCursor };
}
