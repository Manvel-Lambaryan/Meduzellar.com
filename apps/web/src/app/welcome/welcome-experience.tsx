'use client';

import Image from 'next/image';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { DomainIcon, EcosystemSection } from './ecosystem-section';
import { meduzaArtwork, WelcomeIntro } from './welcome-intro';
import styles from './welcome.module.css';

const brandAssets = '/brand/welcome';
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
  const [theme, setTheme] = useState<'light' | 'dark' | null>(null);
  const [systemDark, setSystemDark] = useState(false);

  useEffect(() => {
    const preference = window.matchMedia('(prefers-color-scheme: dark)');
    const updateSystemTheme = () => setSystemDark(preference.matches);
    const savedTheme = window.localStorage.getItem('welcome-theme');

    updateSystemTheme();
    if (savedTheme === 'light' || savedTheme === 'dark') setTheme(savedTheme);
    preference.addEventListener('change', updateSystemTheme);

    return () => preference.removeEventListener('change', updateSystemTheme);
  }, []);

  const isDark = theme ? theme === 'dark' : systemDark;

  function selectTheme(nextTheme: 'light' | 'dark', button: HTMLButtonElement) {
    window.localStorage.setItem('welcome-theme', nextTheme);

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
    <main id="welcome" className={styles.page} data-theme={theme ?? 'system'}>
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
              <a className={styles.cta} href="#platform">
                Get Started <span aria-hidden="true">→</span>
              </a>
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
