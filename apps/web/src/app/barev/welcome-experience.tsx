'use client';

import Image from 'next/image';
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type MouseEvent,
  type RefObject,
} from 'react';
import { flushSync } from 'react-dom';
import { DomainIcon, EcosystemSection } from './ecosystem-section';
import { meduzaArtwork, WelcomeIntro } from './welcome-intro';
import { TransitionLink } from '../transition-coordinator';
import styles from './welcome.module.css';

const brandAssets = '/brand/welcome';
const themeStorageKey = 'welcome-theme';
const systemThemeQuery = '(prefers-color-scheme: dark)';
type Theme = 'light' | 'dark';

function subscribeToSystemTheme(onChange: () => void) {
  const preference = window.matchMedia(systemThemeQuery);
  preference.addEventListener('change', onChange);
  return () => preference.removeEventListener('change', onChange);
}

function subscribeToStoredTheme(onChange: () => void) {
  window.addEventListener('storage', onChange);
  return () => window.removeEventListener('storage', onChange);
}

function readStoredTheme(): Theme | null {
  try {
    const theme = window.localStorage.getItem(themeStorageKey);
    return theme === 'light' || theme === 'dark' ? theme : null;
  } catch {
    return null;
  }
}
const capabilities = [
  { domain: 'marketplace', title: 'Marketplace', detail: 'Digital projects' },
  { domain: 'network', title: 'Network', detail: 'Professional connections' },
  { domain: 'messenger', title: 'Messenger', detail: 'Text translation' },
] as const;

function MeduzaStage({ artwork }: { artwork: RefObject<HTMLImageElement | null> }) {
  return (
    <div className={styles.art} aria-hidden="true">
      <Image
        {...meduzaArtwork}
        alt=""
        ref={artwork}
        className={styles.meduza}
        loading="eager"
        fetchPriority="high"
      />
      <div className={styles.podium} />
    </div>
  );
}
export function WelcomeExperience() {
  const stageArtwork = useRef<HTMLImageElement>(null);
  const themeTransition = useRef<ViewTransition | null>(null);
  const stopScroll = useRef<(() => void) | null>(null);
  const [selectedTheme, setTheme] = useState<Theme | null>(null);
  const storedTheme = useSyncExternalStore(subscribeToStoredTheme, readStoredTheme, () => null);
  const systemDark = useSyncExternalStore(
    subscribeToSystemTheme,
    () => window.matchMedia(systemThemeQuery).matches,
    () => false,
  );
  const theme = selectedTheme ?? storedTheme;
  const isDark = theme ? theme === 'dark' : systemDark;

  useEffect(() => () => stopScroll.current?.(), []);

  // Keep the early theme flag from the root layout in step with the applied theme.
  useEffect(() => {
    if (theme) document.documentElement.dataset.theme = theme;
  }, [theme]);

  function scrollToSection(event: MouseEvent<HTMLElement>) {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      !(event.target instanceof Element)
    ) {
      return;
    }

    const anchor = event.target.closest<HTMLAnchorElement>('a[href^="#"]');
    const hash = anchor?.hash;
    const destination = hash && document.getElementById(hash.slice(1));
    if (!hash || !destination || !event.currentTarget.contains(destination)) return;

    stopScroll.current?.();
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    event.preventDefault();
    if (window.location.hash !== hash) window.history.pushState(null, '', hash);

    const start = window.scrollY;
    const top = start + destination.getBoundingClientRect().top;
    const margin = Number.parseFloat(getComputedStyle(destination).scrollMarginTop) || 0;
    const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
    const end = Math.max(0, Math.min(top - margin, maxScroll));
    const duration = Math.min(1200, Math.max(700, Math.abs(end - start) * 0.65));
    const startedAt = performance.now();
    const listeners = new AbortController();
    let frame = 0;

    function cancel() {
      cancelAnimationFrame(frame);
      listeners.abort();
      stopScroll.current = null;
    }

    const animate = (now: number) => {
      const progress = Math.min((now - startedAt) / duration, 1);
      const eased = (1 - Math.cos(Math.PI * progress)) / 2;
      window.scrollTo({ top: start + (end - start) * eased, behavior: 'auto' });
      if (progress < 1) {
        frame = requestAnimationFrame(animate);
      } else {
        cancel();
        destination.focus({ preventScroll: true });
      }
    };

    for (const type of ['wheel', 'pointerdown', 'keydown', 'popstate']) {
      window.addEventListener(type, cancel, { passive: true, signal: listeners.signal });
    }
    stopScroll.current = cancel;
    frame = requestAnimationFrame(animate);
  }

  function selectTheme(nextTheme: Theme, button: HTMLButtonElement) {
    try {
      window.localStorage.setItem(themeStorageKey, nextTheme);
    } catch {
      // The current page can still switch themes when storage is unavailable.
    }

    const previousTransition = themeTransition.current;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const alreadySelected = (nextTheme === 'dark') === isDark;
    const root = document.documentElement;

    function clearReveal() {
      themeTransition.current = null;
      delete root.dataset.welcomeThemeReveal;
      root.style.removeProperty('--welcome-reveal-x');
      root.style.removeProperty('--welcome-reveal-y');
      root.style.removeProperty('--welcome-reveal-radius');
    }

    previousTransition?.skipTransition();

    if (
      !document.startViewTransition ||
      reducedMotion ||
      (alreadySelected && !previousTransition)
    ) {
      if (previousTransition) clearReveal();
      setTheme(nextTheme);
      return;
    }

    const { left, top, width, height } = button.getBoundingClientRect();
    const x = left + width / 2;
    const y = top + height / 2;
    const radius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y),
    );
    root.style.setProperty('--welcome-reveal-x', `${x}px`);
    root.style.setProperty('--welcome-reveal-y', `${y}px`);
    root.style.setProperty('--welcome-reveal-radius', `${Math.ceil(radius) + 1}px`);
    root.dataset.welcomeThemeReveal = '';

    const transition = document.startViewTransition(() => {
      if (themeTransition.current === transition) flushSync(() => setTheme(nextTheme));
    });
    themeTransition.current = transition;

    const cleanup = () => {
      if (themeTransition.current === transition) clearReveal();
    };

    void transition.ready.catch(() => {
      // A new selection can skip an in-progress reveal.
    });
    void transition.finished.then(cleanup, cleanup);
  }

  return (
    <main
      id="welcome"
      className={styles.page}
      data-theme={theme ?? 'system'}
      tabIndex={-1}
      onClick={scrollToSection}
    >
      <section className={styles.hero} aria-labelledby="welcome-title">
        <div className={styles.atmosphere} aria-hidden="true">
          <i />
          <i />
          <i />
        </div>
        <div className={styles.frameLights} aria-hidden="true">
          <span />
          <span />
        </div>
        <header className={styles.header}>
          <a className={styles.brand} href="#welcome">
            <Image
              src={brandAssets + '/wordmark.webp'}
              alt="Meduzellar"
              width={720}
              height={100}
              unoptimized
            />
          </a>
          <div className={styles.headerControls}>
            <div className={styles.themeToggle} role="group" aria-label="Color theme">
              <button
                type="button"
                onClick={(event) => selectTheme('light', event.currentTarget)}
                aria-label="Light mode"
                aria-pressed={!isDark}
              >
                <span className={styles.sunIcon} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={(event) => selectTheme('dark', event.currentTarget)}
                aria-label="Dark mode"
                aria-pressed={isDark}
              >
                <span className={styles.moonIcon} aria-hidden="true" />
              </button>
            </div>
          </div>
        </header>

        <div className={styles.heroInner}>
          <div className={styles.copy}>
            <p className={styles.platformBadge}>
              <span aria-hidden="true">✦</span> The Next-Gen Professional Platform
            </p>
            <h1 id="welcome-title">
              Welcome to <span>Meduzellar</span>
            </h1>
            <p className={styles.tagline}>Connect. Collaborate. Innovate.</p>
            <p className={styles.intro}>
              A platform in development where professionals, developers, and creators can come
              together to build a greater future.
            </p>
            <div className={styles.actions}>
              <TransitionLink className={styles.cta} href="/workspace/choose">
                Get Started <span aria-hidden="true">→</span>
              </TransitionLink>
              <button
                className={styles.featureAction}
                type="button"
                disabled
                aria-label="Watch Demo, unavailable"
              >
                <span className={styles.demoPlayIcon} aria-hidden="true">
                  <svg viewBox="0 0 16 16" focusable="false">
                    <path d="M6 4.2 12 8l-6 3.8z" />
                  </svg>
                </span>
                Watch Demo
              </button>
            </div>
            <ul className={styles.featureStrip} aria-label="Planned areas">
              {capabilities.map(({ domain, title, detail }) => (
                <li key={domain}>
                  <a href={`#${domain}`}>
                    <DomainIcon domain={domain} compact />
                    <span>
                      <strong>{title}</strong>
                      <small>{detail}</small>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          </div>
          <MeduzaStage artwork={stageArtwork} />
        </div>
      </section>

      <EcosystemSection />
      <WelcomeIntro destination={stageArtwork} />
    </main>
  );
}
