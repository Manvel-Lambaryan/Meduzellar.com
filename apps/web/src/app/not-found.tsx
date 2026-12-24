import type { CSSProperties } from 'react';
import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { SystemState } from '../components/shell/system-state';
import { ThemeProvider } from '../components/theme/theme';
import { checkSession } from '../server/session';
import { NotFoundShell } from './not-found-shell';
import styles from './not-found.module.css';

export const metadata: Metadata = {
  title: '404: Page Not Found | Meduzellar',
};

/** Decorative drifting light motes: [left %, size rem, duration s, delay s]. */
const motes: ReadonlyArray<readonly [number, number, number, number]> = [
  [6, 0.35, 11, 0.4],
  [14, 0.22, 9, 3.1],
  [23, 0.3, 13, 1.6],
  [31, 0.18, 8, 5.2],
  [42, 0.4, 14, 2.4],
  [49, 0.2, 10, 6.8],
  [57, 0.28, 12, 0.9],
  [64, 0.16, 9, 4.3],
  [71, 0.34, 15, 2.9],
  [79, 0.24, 10, 7.4],
  [86, 0.3, 12, 1.2],
  [94, 0.2, 11, 5.8],
];

/**
 * Meduza with a neon layer traced from her sign's light bar: the bar breathes
 * while two comets of light chase around it, and the artwork stays put.
 */
function MeduzaFigure({ className, sizes }: { className: string | undefined; sizes: string }) {
  return (
    <div className={[styles.meduza, className].filter(Boolean).join(' ')} aria-hidden="true">
      <div className={styles.meduzaFloat}>
        <img
          className={styles.meduzaArt}
          src="/brand/404/meduza.webp"
          srcSet="/brand/404/meduza-560.webp 560w, /brand/404/meduza-820.webp 820w, /brand/404/meduza.webp 1000w"
          sizes={sizes}
          alt=""
          width={1000}
          height={961}
          loading="lazy"
          decoding="async"
        />
        <Image
          className={styles.signNeon}
          src="/brand/404/meduza-sign-neon.webp"
          alt=""
          width={433}
          height={445}
          loading="lazy"
          unoptimized
        />
        <span className={styles.signDim} />
        <span className={styles.signChase} />
      </div>
    </div>
  );
}

/**
 * An address that leads nowhere. Signed-in people get the in-app page with their navigation and
 * Search; a visitor keeps the public page.
 */
export default async function NotFound() {
  const session = await checkSession();
  if (session.kind === 'active')
    return (
      <ThemeProvider>
        <SystemState kind="missing" />
      </ThemeProvider>
    );
  return (
    <NotFoundShell>
      <main className={styles.hero} aria-labelledby="not-found-title">
        <div className={styles.motes} aria-hidden="true">
          {motes.map(([left, size, duration, delay]) => (
            <span
              key={left}
              style={
                {
                  '--mote-left': `${left}%`,
                  '--mote-size': `${size}rem`,
                  '--mote-duration': `${duration}s`,
                  '--mote-delay': `${delay}s`,
                } as CSSProperties
              }
            />
          ))}
        </div>
        {/* Desktop: a cover-fitted box keeps Meduza centred over the backdrop podium. */}
        <div className={styles.scene} aria-hidden="true">
          <div className={styles.sceneBox}>
            <Image
              className={styles.backdrop}
              src="/brand/404/lab-backdrop.webp"
              alt=""
              width={1591}
              height={863}
              loading="lazy"
              unoptimized
            />
            <div className={styles.termPatch} />
            <div className={styles.terminal}>
              <span className={styles.termLine}>$ cd ./lost-page</span>
              <span className={`${styles.termLine} ${styles.termErr}`}>404: page not found</span>
              <span className={styles.termLine}>$ meduza --go home</span>
              <span className={`${styles.termLine} ${styles.termOk}`}>ok: portal is ready</span>
            </div>
            <div className={styles.copyShade} />
            <div className={styles.podiumLight} />
            <MeduzaFigure className={styles.sceneMeduza} sizes="42vw" />
          </div>
        </div>
        {/* Narrow screens: Meduza sits above the copy. */}
        <MeduzaFigure className={styles.stage} sizes="min(calc(78vw - 0.75rem), 24rem)" />
        <div className={styles.copy}>
          <Image
            src="/brand/404/crystalline-404.webp"
            className={styles.crystal}
            width={430}
            height={184}
            alt=""
            unoptimized
          />
          <h1 id="not-found-title">
            <span className={styles.status}>404: </span>Page Not Found
          </h1>
          <p>The page you’re looking for doesn’t exist or may have been moved.</p>
          <div className={styles.actions}>
            <Link href="/" className={styles.primary} prefetch={false}>
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <path d="M21 12H3m0 0 7-7m-7 7 7 7" />
              </svg>
              Go to Home
            </Link>
            <Link href="/" prefetch={false}>
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <rect x="3" y="3" width="6" height="6" rx="1" />
                <rect x="15" y="3" width="6" height="6" rx="1" />
                <rect x="3" y="15" width="6" height="6" rx="1" />
                <rect x="15" y="15" width="6" height="6" rx="1" />
              </svg>
              Explore Platform
            </Link>
          </div>
        </div>
      </main>
    </NotFoundShell>
  );
}
