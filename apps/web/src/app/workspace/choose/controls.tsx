'use client';

import Image from 'next/image';
import { flushSync } from 'react-dom';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { saveThemePreference, useThemePreference, type Theme } from '../../theme-preference';
import { copy, workspaceChoices } from './copy';
import styles from './selection.module.css';

type WorkspaceIntent = keyof typeof workspaceChoices;

const choiceArtwork = {
  personal: { src: '/brand/identity/user.webp', width: 400, height: 290 },
  organization: { src: '/brand/identity/office.webp', width: 400, height: 280 },
} as const;

const ThemeContext = createContext<{
  theme: Theme;
  selectTheme: (theme: Theme, button: HTMLButtonElement) => void;
}>({
  theme: 'light',
  selectTheme: () => {},
});

export function ThemeFrame({ children }: { children: ReactNode }) {
  const { savedTheme, systemDark } = useThemePreference();
  const [temporaryTheme, setTemporaryTheme] = useState<Theme | null>(null);
  const theme = temporaryTheme ?? savedTheme;
  const resolvedTheme = theme ?? (systemDark ? 'dark' : 'light');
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

    const alreadySelected = nextTheme === resolvedTheme;
    const canAnimate =
      !alreadySelected &&
      !matchMedia('(prefers-reduced-motion: reduce), (forced-colors: active)').matches &&
      !document.documentElement.dataset.meduzellarTransition &&
      typeof document.startViewTransition === 'function';

    if (previousTransition) clearReveal();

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
          saveThemePreference(nextTheme);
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
      saveThemePreference(nextTheme);
    }
  }

  return (
    <ThemeContext.Provider value={{ theme: resolvedTheme, selectTheme }}>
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
