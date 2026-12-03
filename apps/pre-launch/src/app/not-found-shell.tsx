import Image from 'next/image';
import Link from 'next/link';
import type { ReactNode } from 'react';
import styles from './not-found.module.css';

export function NotFoundShell({ children }: { children: ReactNode }) {
  return (
    <div className={styles.page}>
      <div className={styles.frame}>
        <header className={styles.header}>
          <Link href="/barev" className={styles.brand} prefetch={false}>
            <Image
              src="/brand/welcome/wordmark.webp"
              alt="Meduzellar"
              width={720}
              height={100}
              unoptimized
            />
          </Link>
        </header>
        {children}
      </div>
    </div>
  );
}
