'use client';

import Image from 'next/image';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
  type Ref,
} from 'react';
import { ThemeProvider, ThemeSwitcher, useTheme } from '../../components/theme/theme';
import styles from './auth.module.css';

export type AuthRoute = '/login' | '/register';
type AuthMode = 'sign-in' | 'sign-up';

/**
 * Glowing jellyfish Meduza, owner-supplied transparent artwork of 2026-12-06 (see docs/design/brand/README.md).
 * One element is rendered and kept mounted, so it stays visible while it travels.
 */
const meduzaArtwork = { src: '/brand/auth/meduza-jellyfish.webp', width: 970, height: 1205 };

// Keep in step with the durations in auth.module.css.
const formFadeMs = 250;
const transitionMs = 900;
const reducedMotionQuery = '(prefers-reduced-motion: reduce), (forced-colors: active)';

// DSG-28 keeps the artwork on the registration side; recovery keeps the sign-in side (DSG-19).
function modeFor(pathname: string): AuthMode {
  return pathname === '/register' || pathname === '/account/complete' ? 'sign-up' : 'sign-in';
}

const AuthNavigation = createContext<(destination: AuthRoute) => void>(() => {});
const AuthProgressContext = createContext<(detail: string | null) => void>(() => {});

/**
 * Lets a form hand the panel to the branded progress state while the browser leaves for a
 * provider (detail shown under "Signing you in…"); null gives the form back.
 */
export function useAuthProgress() {
  return useContext(AuthProgressContext);
}

/**
 * Branded progress state for sign-in hand-offs (provider redirects, account check after the
 * callback). The Meduza already on the page floats while it is shown (auth.module.css, `:has`),
 * so it needs no extra artwork; it appears in the first server render, so nothing blank flashes.
 */
export function AuthProgress({
  detail,
  title = 'Signing you in…',
  headingRef,
}: {
  detail: string;
  title?: string;
  headingRef?: Ref<HTMLHeadingElement>;
}) {
  return (
    <div className={styles.progress} data-auth-progress="">
      <header className={styles.heading}>
        <h1 tabIndex={-1} ref={headingRef}>
          {title}
        </h1>
        <p role="status">{detail}</p>
      </header>
      <span className={styles.progressBar} aria-hidden="true" />
    </div>
  );
}

/** In-page link between sign-in and registration that runs the shared transition. */
export function AuthSwitchLink({ href, children }: { href: AuthRoute; children: ReactNode }) {
  const switchTo = useContext(AuthNavigation);
  return (
    <Link
      href={href}
      className={styles.inlineLink}
      onClick={(event: MouseEvent<HTMLAnchorElement>) => {
        if (
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey ||
          event.button !== 0
        ) {
          return;
        }
        event.preventDefault();
        switchTo(href);
      }}
    >
      {children}
    </Link>
  );
}

function AuthFrame({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { theme } = useTheme();
  const [mode, setMode] = useState<AuthMode>(() => modeFor(pathname));
  const [leaving, setLeaving] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const busy = useRef(false);
  const pending = useRef<AuthRoute | null>(null);
  const timers = useRef<number[]>([]);
  const previousPathname = useRef(pathname);
  const formRegion = useRef<HTMLDivElement>(null);

  useEffect(
    () => () => {
      timers.current.forEach((timer) => window.clearTimeout(timer));
    },
    [],
  );

  // Back from a provider page restores this page from the back-forward cache: give the form back.
  useEffect(() => {
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) setProgress(null);
    };
    window.addEventListener('pageshow', restore);
    return () => window.removeEventListener('pageshow', restore);
  }, []);

  // The button that started the hand-off is now hidden: keep focus on the progress heading.
  useEffect(() => {
    if (progress)
      formRegion.current
        ?.querySelector<HTMLElement>('[data-auth-progress] h1')
        ?.focus({ preventScroll: true });
  }, [progress]);

  // Follow every route change, including browser Back and Forward.
  useEffect(() => {
    if (previousPathname.current === pathname) return;
    previousPathname.current = pathname;
    setMode(modeFor(pathname));
    setLeaving(false);
    formRegion.current?.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
  }, [pathname]);

  const switchTo = useCallback(
    function switchTo(destination: AuthRoute) {
      // A click during a running switch is kept and replayed when it ends; the latest wins.
      if (busy.current) {
        pending.current = destination;
        return;
      }
      if (window.location.pathname === destination) return;

      if (matchMedia(reducedMotionQuery).matches) {
        router.push(destination, { scroll: false });
        return;
      }

      busy.current = true;
      pending.current = null;
      setLeaving(true);
      setMode(modeFor(destination));
      timers.current.push(
        window.setTimeout(() => router.push(destination, { scroll: false }), formFadeMs),
        window.setTimeout(() => {
          busy.current = false;
          const next = pending.current;
          pending.current = null;
          if (next) switchTo(next);
        }, transitionMs),
      );
    },
    [router],
  );

  return (
    <AuthNavigation.Provider value={switchTo}>
      <AuthProgressContext.Provider value={setProgress}>
        <div className={styles.page} data-theme={theme ?? 'system'}>
          <ThemeSwitcher className={styles.theme} />
          <div className={styles.stage}>
            <section className={styles.card} data-mode={mode}>
              <div className={styles.art} aria-hidden="true">
                <div className={styles.meduza}>
                  <Image
                    {...meduzaArtwork}
                    alt=""
                    loading="eager"
                    fetchPriority="high"
                    unoptimized
                  />
                </div>
              </div>
              <div
                ref={formRegion}
                className={styles.panel}
                data-leaving={leaving || undefined}
                aria-busy={leaving || undefined}
              >
                <Link
                  href="/workspace/choose"
                  className={styles.brand}
                  aria-label="Meduzellar workspace choice"
                >
                  <Image
                    src="/brand/welcome/wordmark.webp"
                    alt="Meduzellar"
                    width={720}
                    height={100}
                    unoptimized
                  />
                </Link>
                {progress ? <AuthProgress detail={progress} /> : null}
                {/* Hidden, not unmounted: what was typed is still there if the hand-off fails. */}
                <div key={pathname} className={styles.formEnter} hidden={Boolean(progress)}>
                  {children}
                </div>
              </div>
            </section>
          </div>
        </div>
      </AuthProgressContext.Provider>
    </AuthNavigation.Provider>
  );
}

export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider>
      <AuthFrame>{children}</AuthFrame>
    </ThemeProvider>
  );
}
