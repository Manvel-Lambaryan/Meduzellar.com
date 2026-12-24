'use client';

import Image from 'next/image';
import { AppShell, ThemeTrio } from './app-shell';
import { fonts } from './fonts';
import shell from './shell.module.css';
import { SystemBody, type SystemKind } from './system-body';
import styles from './system-state.module.css';
import tokens from './tokens.module.css';

/** What a page shows instead of its content when it cannot be opened. */
export function SystemState({ kind }: { kind: SystemKind }) {
  if (kind !== 'maintenance')
    return (
      <AppShell title="Meduzellar" ownHeading tab="none">
        <SystemBody kind={kind} />
      </AppShell>
    );
  // Nothing behind the header works during maintenance, so only the brand and the theme stay.
  return (
    <div className={`${tokens.app} ${fonts} ${shell.page} ${styles.plain}`} data-bare="true">
      <header>
        <Image
          src="/brand/welcome/wordmark.webp"
          alt="Meduzellar"
          width={720}
          height={100}
          priority
          unoptimized
        />
        <Image src="/art/nr-logo.webp" alt="Meduzellar" width={96} height={48} unoptimized />
        <ThemeTrio />
      </header>
      <main id="content" className={shell.main}>
        <SystemBody kind={kind} />
      </main>
    </div>
  );
}
