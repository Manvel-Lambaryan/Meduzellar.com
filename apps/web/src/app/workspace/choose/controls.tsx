'use client';

import Image from 'next/image';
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
import { copy, workspaceChoices } from './copy';
import styles from './selection.module.css';

type Theme = 'light' | 'dark';
type WorkspaceIntent = keyof typeof workspaceChoices;

const choiceArtwork = {
  personal: { src: '/brand/identity/user.webp', width: 600, height: 435 },
  organization: { src: '/brand/identity/office.webp', width: 600, height: 420 },
} as const;

// Welcome reads and writes this same preference on the Platform origin.
const themeKey = 'welcome-theme';
const systemQuery = '(prefers-color-scheme: dark)';
const ThemeContext = createContext<{
  theme: Theme;
  selectTheme: (theme: Theme, button: HTMLButtonElement) => void;
}>({
  theme: 'light',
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

export function ThemeFrame({ children }: { children: ReactNode }) {
  const savedTheme = useSyncExternalStore(subscribeToTheme, readTheme, () => null);
  const [temporaryTheme, setTemporaryTheme] = useState<Theme | null>(null);
  const theme = temporaryTheme ?? savedTheme;
  const themeTransition = useRef<ViewTransition | null>(null);

  function clearReveal() {
    const root = document.documentElement;
    delete root.dataset.welcomeThemeReveal;
    root.style.removeProperty('--welcome-reveal-x');
    root.style.removeProperty('--welcome-reveal-y');
    root.style.removeProperty('--welcome-reveal-radius');
    themeTransition.current = null;
  }

  useEffect(
    () => () => {
      themeTransition.current?.skipTransition();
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

    if (previousTransition) clearReveal();

    function saveTheme() {
      try {
        window.localStorage.setItem(themeKey, nextTheme);
        window.dispatchEvent(new Event('storage'));
      } catch {
        // The selected theme remains available for this page session.
      }
    }

    if (canAnimate) {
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
        if (themeTransition.current === transition) clearReveal();
      };
      void transition.ready.catch(() => {});
      void transition.finished.then(cleanup, cleanup);
    } else {
      setTemporaryTheme(nextTheme);
      saveTheme();
    }
  }

  return (
    <ThemeContext.Provider value={{ theme: theme ?? 'light', selectTheme }}>
      <div className={styles.page} data-theme={theme ?? 'system'}>
        <div className={styles.frame}>{children}</div>
      </div>
    </ThemeContext.Provider>
  );
}

export function ThemeSwitcher() {
  const { theme, selectTheme } = useContext(ThemeContext);
  return (
    <div className={styles.theme} role="group" aria-label={copy.theme}>
      <button
        type="button"
        aria-label={copy.light}
        aria-pressed={theme === 'light'}
        onClick={(event) => selectTheme('light', event.currentTarget)}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M19 5l-1.5 1.5m-11 11L5 19" />
        </svg>
      </button>
      <button
        type="button"
        aria-label={copy.dark}
        aria-pressed={theme === 'dark'}
        onClick={(event) => selectTheme('dark', event.currentTarget)}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M20.5 14A8.7 8.7 0 0 1 10 3.5 8.7 8.7 0 1 0 20.5 14Z" />
        </svg>
      </button>
    </div>
  );
}

function WorkspaceCard({
  intent,
  onChoose,
}: {
  intent: WorkspaceIntent;
  onChoose: (intent: WorkspaceIntent) => void;
}) {
  const choice = workspaceChoices[intent];
  return (
    <article className={styles.card} data-transition-card={intent}>
      <Image {...choiceArtwork[intent]} className={styles.choiceArtwork} alt="" unoptimized />
      <div className={styles.cardCopy}>
        <h2>
          <span>{choice.lead}</span>
          {choice.name}
        </h2>
        <p id={`${intent}-description`}>{choice.description}</p>
      </div>
      <button
        type="button"
        className={styles.action}
        aria-label={choice.action}
        aria-describedby={`${intent}-description`}
        onClick={() => onChoose(intent)}
      >
        <span>{choice.action}</span>
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M4 12h15m-6-6 6 6-6 6" />
        </svg>
      </button>
    </article>
  );
}

export function WorkspaceChoices() {
  const [intent, setIntent] = useState<WorkspaceIntent | null>(null);
  return (
    <>
      <div className={styles.choices}>
        <WorkspaceCard intent="personal" onChoose={setIntent} />
        <WorkspaceCard intent="organization" onChoose={setIntent} />
      </div>
      <p className={styles.status} role="status">
        {intent ? workspaceChoices[intent].unavailable : copy.unavailable}
      </p>
    </>
  );
}
