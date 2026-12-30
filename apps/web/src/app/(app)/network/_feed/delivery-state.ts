export const pageLimit = 100;
export const idleLimit = 30 * 60_000;
export const suggestionDelay = 300;
export function mergePosts<T extends { id: string }>(existing: T[], page: T[]) {
  const rows = new Map(existing.map((item) => [item.id, item]));
  for (const item of page) if (!rows.has(item.id) && rows.size < pageLimit) rows.set(item.id, item);
  return [...rows.values()];
}

export type PageMarker = { via: string | null; after: string | null };
export type ResidentPage<T> = PageMarker & { items: T[] };
export type Delivery<T> = { pages: ResidentPage<T>[]; earlier: PageMarker[]; truncated?: boolean };
export const emptyDelivery = <T>(): Delivery<T> => ({ pages: [], earlier: [] });

export function retainPage<T extends { id: string }>(
  current: Delivery<T>,
  page: ResidentPage<T>,
  direction: 'first' | 'next' | 'previous',
): Delivery<T> {
  if (direction === 'first') return { pages: [page], earlier: [] };
  const ids = new Set(current.pages.flatMap((resident) => resident.items.map((item) => item.id)));
  const entry = { ...page, items: page.items.filter((item) => !ids.has(item.id)) };
  const pages = direction === 'next' ? [...current.pages, entry] : [entry, ...current.pages];
  const earlier = direction === 'previous' ? current.earlier.slice(0, -1) : [...current.earlier];
  let count = pages.reduce((sum, resident) => sum + resident.items.length, 0);
  while (pages.length > 1 && (count > pageLimit || pages.length > 25)) {
    const removed = (direction === 'next' ? pages.shift() : pages.pop())!;
    count -= removed.items.length;
    if (direction === 'next') earlier.push({ via: removed.via, after: removed.after });
  }
  return {
    pages,
    earlier: earlier.slice(-200),
    truncated: !!current.truncated || earlier.length > 200,
  };
}

export function feedIsIdle(lastInteraction: number, now: number) {
  return now - lastInteraction >= idleLimit;
}
