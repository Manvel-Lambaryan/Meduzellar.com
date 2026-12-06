'use client';

import { useSyncExternalStore } from 'react';

export type Theme = 'light' | 'dark';

const storageKey = 'welcome-theme';
const systemQuery = '(prefers-color-scheme: dark)';

function subscribe(onChange: () => void) {
  const systemTheme = window.matchMedia(systemQuery);
  systemTheme.addEventListener('change', onChange);
  window.addEventListener('storage', onChange);
  return () => {
    systemTheme.removeEventListener('change', onChange);
    window.removeEventListener('storage', onChange);
  };
}

function readPreference(): Theme | 'system-dark' | 'system-light' {
  try {
    const theme = window.localStorage.getItem(storageKey);
    if (theme === 'light' || theme === 'dark') return theme;
  } catch {
    // Storage can be unavailable while system theme and local selection still work.
  }
  return window.matchMedia(systemQuery).matches ? 'system-dark' : 'system-light';
}

export function useThemePreference() {
  const preference = useSyncExternalStore(subscribe, readPreference, () => null);
  return {
    savedTheme: preference === 'light' || preference === 'dark' ? preference : null,
    systemDark: preference === 'system-dark',
  };
}

export function saveThemePreference(theme: Theme) {
  try {
    window.localStorage.setItem(storageKey, theme);
  } catch {
    // The page still applies the selection through its local state.
  }
}
