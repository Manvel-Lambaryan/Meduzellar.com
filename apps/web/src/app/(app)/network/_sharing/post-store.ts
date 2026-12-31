/**
 * The previews on screen. Asked for in batches, kept only while something shows them, and
 * asked for again when access may have changed. Nothing outlives the last card, so one
 * account never sees what was resolved for another.
 */
import { accessChanged, sharedPostBatch, sharing, type SharedPost } from './api';

export type PreviewState = SharedPost | { state: 'loading' } | { state: 'error' };

/** How often a card left on screen is checked again; Feed has no push events. */
export const refreshEvery = 30_000;

type Entry = { state: PreviewState; listeners: Set<() => void>; round: number };

const loading: PreviewState = { state: 'loading' };
const failed: PreviewState = { state: 'error' };

export function createPostStore(load: typeof sharing.posts) {
  const entries = new Map<string, Entry>();
  const queue = new Set<string>();
  let scheduled = false;

  function set(entry: Entry, state: PreviewState) {
    if (JSON.stringify(entry.state) === JSON.stringify(state)) return;
    entry.state = state;
    entry.listeners.forEach((listener) => listener());
  }

  async function fetchBatch(ids: string[]) {
    const rounds = new Map(ids.map((id) => [id, ++entries.get(id)!.round]));
    const result = await load(ids);
    const found = new Map(result.ok ? result.data.items.map((item) => [item.id, item]) : []);
    for (const id of ids) {
      const entry = entries.get(id);
      // A newer question is on its way, or nobody is looking any more.
      if (!entry || entry.round !== rounds.get(id)) continue;
      // Failing to check is not permission to keep showing the old content.
      set(entry, found.get(id) ?? failed);
    }
  }

  function request(id: string) {
    queue.add(id);
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      const ids = [...queue].filter((key) => entries.has(key));
      queue.clear();
      for (let start = 0; start < ids.length; start += sharedPostBatch)
        void fetchBatch(ids.slice(start, start + sharedPostBatch));
    });
  }

  return {
    get: (id: string): PreviewState => entries.get(id)?.state ?? loading,
    subscribe(id: string, listener: () => void) {
      let entry = entries.get(id);
      if (!entry) {
        entries.set(id, (entry = { state: loading, listeners: new Set(), round: 0 }));
        request(id);
      }
      entry.listeners.add(listener);
      return () => {
        entry.listeners.delete(listener);
        if (!entry.listeners.size) entries.delete(id);
      };
    },
    /** `hide`: something was revoked, so the old content goes before the answer arrives. */
    refresh(hide = false) {
      for (const [id, entry] of entries) {
        if (hide) {
          entry.round += 1;
          set(entry, loading);
        }
        request(id);
      }
    },
    retry(id: string) {
      const entry = entries.get(id);
      if (!entry) return;
      set(entry, loading);
      request(id);
    },
    size: () => entries.size,
  };
}

export const postStore = createPostStore(sharing.posts);

let stop: (() => void) | null = null;
let watchers = 0;

/** Window events that mean "check again", attached while any card is on screen. */
export function watchPosts(): () => void {
  if (++watchers === 1) {
    const check = () => {
      if (document.visibilityState === 'visible') postStore.refresh();
    };
    const revoked = () => postStore.refresh(true);
    window.addEventListener('focus', check);
    window.addEventListener('online', check);
    document.addEventListener('visibilitychange', check);
    window.addEventListener(accessChanged, revoked);
    const timer = window.setInterval(check, refreshEvery);
    stop = () => {
      window.removeEventListener('focus', check);
      window.removeEventListener('online', check);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener(accessChanged, revoked);
      window.clearInterval(timer);
    };
  }
  return () => {
    if (--watchers === 0) stop?.();
  };
}
