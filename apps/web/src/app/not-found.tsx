import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { NotFoundShell } from './not-found-shell';
import styles from './not-found.module.css';

export const metadata: Metadata = {
  title: '404: Page Not Found | Meduzellar',
};

export default function NotFound() {
  return (
    <NotFoundShell>
      <main className={styles.hero} aria-labelledby="not-found-title">
        <div className={styles.scene} aria-hidden="true">
          <Image
            src="/brand/404/lab-foreground.webp"
            className={styles.foreground}
            width={696}
            height={413}
            alt=""
            unoptimized
          />
          <picture className={styles.stage}>
            <source
              type="image/avif"
              srcSet="/brand/404/meduza-stage-480.avif 480w, /brand/404/meduza-stage-823.avif 823w"
              sizes="(max-width: 56rem) min(100vw, 39rem), 59vw"
            />
            <Image
              src="/brand/404/meduza-stage.webp"
              alt=""
              width={823}
              height={734}
              fetchPriority="high"
              loading="eager"
              unoptimized
            />
          </picture>
        </div>
        <div className={styles.laboratory} aria-hidden="true">
          <span className={styles.code}>{'</>'}</span>
          <pre className={styles.terminal}>
            <span>$ meduzellar --status</span>
            <strong>&gt; 404 Not Found</strong>
            <span>$ _</span>
          </pre>
        </div>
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
            <Link href="/barev" className={styles.primary} prefetch={false}>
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
            <Link href="/barev#platform" prefetch={false}>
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
