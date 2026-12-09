import Image from 'next/image';
import Link from 'next/link';
import styles from './legal.module.css';

/** Set to the public address for privacy and account requests once the owner names one. */
const contactEmail = '';

export function LegalPage({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className={styles.page}>
      <main className={styles.main}>
        <Link href="/">
          <Image
            className={styles.wordmark}
            src="/brand/welcome/wordmark.webp"
            alt="Meduzellar"
            width={720}
            height={100}
            unoptimized
          />
        </Link>
        <h1>{title}</h1>
        <p className={styles.draft}>
          Draft, last updated 8 December 2026. This text has not yet had a legal review and may
          change.
        </p>
        {children}
        {contactEmail ? (
          <section>
            <h2>Contact</h2>
            <p>
              <a href={`mailto:${contactEmail}`}>{contactEmail}</a>
            </p>
          </section>
        ) : null}
        <nav className={styles.links} aria-label="Legal">
          <Link href="/privacy">Privacy Policy</Link>
          <Link href="/terms">Terms of Service</Link>
          <Link href="/register">Create account</Link>
        </nav>
      </main>
    </div>
  );
}
