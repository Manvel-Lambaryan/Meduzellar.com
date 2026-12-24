'use client';

/**
 * Display choices of the signed-in screens, kept in this browser: "follow my device theme" and
 * "reduce motion". The theme itself stays in the preference every page already reads.
 */
import { useEffect, useSyncExternalStore } from 'react';

const themeKey = 'welcome-theme';
/** While following, the theme this feature last applied; a different one was picked by hand. */
const followKey = 'mdz-follow-device';
const motionKey = 'mdz-reduce-motion';

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Blocked storage keeps the choice for this page only.
  }
}

const deviceTheme = () =>
  window.matchMedia('(prefers-color-scheme: dark)').matches ? 'midnight' : 'light';

export function followDevice(on: boolean) {
  if (!on) {
    write(followKey, null);
    return emit();
  }
  const theme = deviceTheme();
  write(followKey, theme);
  write(themeKey, theme);
  document.documentElement.dataset.theme = theme;
  // ThemeProvider reads the saved theme again.
  window.dispatchEvent(new Event('storage'));
  emit();
}

export function reduceMotion(on: boolean) {
  write(motionKey, on ? '1' : null);
  applyMotion(on);
  emit();
}

function applyMotion(on: boolean) {
  if (on) document.documentElement.dataset.reduceMotion = '';
  else delete document.documentElement.dataset.reduceMotion;
}

export const useFollowsDevice = () =>
  useSyncExternalStore(
    subscribe,
    () => read(followKey) !== null,
    () => false,
  );

export const useReducesMotion = () =>
  useSyncExternalStore(
    subscribe,
    () => read(motionKey) !== null,
    () => false,
  );

/** Applies the two choices on every signed-in screen. */
export function useDisplayPreferences() {
  useEffect(() => {
    const query = window.matchMedia('(prefers-color-scheme: dark)');
    const sync = () => {
      applyMotion(read(motionKey) !== null);
      const applied = read(followKey);
      if (applied === null) return;
      // A theme chosen by hand, here or on another page, ends following.
      if (read(themeKey) !== applied) return followDevice(false);
      if (deviceTheme() !== applied) followDevice(true);
    };
    sync();
    query.addEventListener('change', sync);
    window.addEventListener('storage', sync);
    return () => {
      query.removeEventListener('change', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
}
