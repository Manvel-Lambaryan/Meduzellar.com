import { useSyncExternalStore } from 'react';

/**
 * Local sample state for the screens that have no service behind them yet. It lives above the
 * route tree, so navigation never resets it, and in this tab's session storage, so a reload
 * keeps it. Nothing here is sent anywhere.
 */
export type Store<T extends object> = {
  get: () => T;
  set: (change: Partial<T> | ((state: T) => Partial<T>)) => void;
  use: () => T;
  reset: () => void;
};

const prefix = 'mdz-sample:';

export function createStore<T extends object>(key: string, initial: T): Store<T> {
  let state = initial;
  let loaded = false;
  const listeners = new Set<() => void>();

  function load() {
    if (loaded || typeof window === 'undefined') return;
    loaded = true;
    try {
      const saved = window.sessionStorage.getItem(prefix + key);
      if (saved) state = { ...initial, ...(JSON.parse(saved) as Partial<T>) };
    } catch {
      // Storage can be blocked; the sample state then lasts until the page is closed.
    }
  }

  function emit(next: T) {
    state = next;
    try {
      window.sessionStorage.setItem(prefix + key, JSON.stringify(state));
    } catch {
      // See load().
    }
    listeners.forEach((listener) => listener());
  }

  const get = () => {
    load();
    return state;
  };
  return {
    get,
    set: (change) => emit({ ...get(), ...(typeof change === 'function' ? change(get()) : change) }),
    reset: () => emit(initial),
    // The server and the first client render show the untouched sample.
    use: () =>
      useSyncExternalStore(
        (listener) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
        get,
        () => initial,
      ),
  };
}

/** Adds or removes one item, keeping the order of the rest. */
export const toggled = (items: readonly string[], item: string) =>
  items.includes(item) ? items.filter((other) => other !== item) : [...items, item];
