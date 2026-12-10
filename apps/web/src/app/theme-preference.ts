'use client';

import { useSyncExternalStore } from 'react';

import { isTheme, type Theme } from '../components/theme/theme';

export type { Theme };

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
    if (isTheme(theme)) return theme;
  } catch {
    // Storage can be unavailable while system theme and local selection still work.
  }
  return window.matchMedia(systemQuery).matches ? 'system-dark' : 'system-light';
}

export function useThemePreference() {
  const preference = useSyncExternalStore(subscribe, readPreference, () => null);
  return {
    savedTheme: isTheme(preference) ? preference : null,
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
