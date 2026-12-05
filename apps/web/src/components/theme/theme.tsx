'use client';

import { flushSync } from 'react-dom';
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';

export type Theme = 'light' | 'dark';

// Welcome, workspace choice and authentication share this preference on the Platform origin.
const themeKey = 'welcome-theme';
const systemQuery = '(prefers-color-scheme: dark)';

const ThemeContext = createContext<{
  /** The resolved theme, or null before the client has read the saved preference. */
  theme: Theme | null;
  selectTheme: (theme: Theme, button: HTMLButtonElement) => void;
}>({
  theme: null,
  selectTheme: () => {},
});

function subscribeToTheme(onChange: () => void) {
  const systemTheme = window.matchMedia(systemQuery);
  systemTheme.addEventListener('change', onChange);
  window.addEventListener('storage', onChange);
  return () => {
    systemTheme.removeEventListener('change', onChange);
    window.removeEventListener('storage', onChange);
  };
}

function readTheme(): Theme | null {
  try {
    const value = window.localStorage.getItem(themeKey);
    if (value === 'light' || value === 'dark') return value;
  } catch {
    // A blocked storage setting still allows session-local theme changes.
  }
  return window.matchMedia(systemQuery).matches ? 'dark' : 'light';
}

function clearReveal() {
  const root = document.documentElement;
  delete root.dataset.welcomeThemeReveal;
  root.style.removeProperty('--welcome-reveal-x');
  root.style.removeProperty('--welcome-reveal-y');
  root.style.removeProperty('--welcome-reveal-radius');
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const savedTheme = useSyncExternalStore(subscribeToTheme, readTheme, () => null);
  const [temporaryTheme, setTemporaryTheme] = useState<Theme | null>(null);
  const theme = temporaryTheme ?? savedTheme;
  const themeTransition = useRef<ViewTransition | null>(null);

  useEffect(
    () => () => {
      themeTransition.current?.skipTransition();
      themeTransition.current = null;
      clearReveal();
    },
    [],
  );

  function selectTheme(nextTheme: Theme, button: HTMLButtonElement) {
    const previousTransition = themeTransition.current;
    previousTransition?.skipTransition();

    const alreadySelected = nextTheme === (theme ?? readTheme());
    const canAnimate =
      !alreadySelected &&
      !matchMedia('(prefers-reduced-motion: reduce), (forced-colors: active)').matches &&
      !document.documentElement.dataset.meduzellarTransition &&
      typeof document.startViewTransition === 'function';

    if (previousTransition) {
      themeTransition.current = null;
      clearReveal();
    }

    function saveTheme() {
      document.documentElement.dataset.theme = nextTheme;
      try {
        window.localStorage.setItem(themeKey, nextTheme);
        window.dispatchEvent(new Event('storage'));
      } catch {
        // The selected theme remains available for this page session.
      }
    }

    if (!canAnimate) {
      setTemporaryTheme(nextTheme);
      saveTheme();
      return;
    }

    const { left, top, width, height } = button.getBoundingClientRect();
    const x = left + width / 2;
    const y = top + height / 2;
    const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    const root = document.documentElement;
    root.style.setProperty('--welcome-reveal-x', `${x}px`);
    root.style.setProperty('--welcome-reveal-y', `${y}px`);
    root.style.setProperty('--welcome-reveal-radius', `${Math.ceil(radius) + 1}px`);
    root.dataset.welcomeThemeReveal = '';

    const transition = document.startViewTransition(() => {
      if (themeTransition.current === transition) {
        flushSync(() => setTemporaryTheme(nextTheme));
        saveTheme();
      }
    });
    themeTransition.current = transition;
    const cleanup = () => {
      if (themeTransition.current !== transition) return;
      themeTransition.current = null;
      clearReveal();
    };
    void transition.ready.catch(() => {});
    void transition.finished.then(cleanup, cleanup);
  }

  return <ThemeContext.Provider value={{ theme, selectTheme }}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  return useContext(ThemeContext);
}

export function ThemeSwitcher({ className }: { className?: string | undefined }) {
  const { theme, selectTheme } = useTheme();
  const current = theme ?? 'light';
  return (
    <div className={className} role="group" aria-label="Color theme">
      <button
        type="button"
        aria-label="Light mode"
        aria-pressed={current === 'light'}
        onClick={(event) => selectTheme('light', event.currentTarget)}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M19 5l-1.5 1.5m-11 11L5 19" />
        </svg>
      </button>
      <button
        type="button"
        aria-label="Dark mode"
        aria-pressed={current === 'dark'}
        onClick={(event) => selectTheme('dark', event.currentTarget)}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M20.5 14A8.7 8.7 0 0 1 10 3.5 8.7 8.7 0 1 0 20.5 14Z" />
        </svg>
      </button>
    </div>
  );
}
