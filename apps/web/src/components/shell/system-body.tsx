'use client';

import Image from 'next/image';
import { Icon, type IconName } from './icons';
import styles from './system-state.module.css';
import { Button, LinkButton } from './ui';

export type SystemKind = 'restricted' | 'maintenance' | 'offline' | 'missing';

const states: Record<SystemKind, { icon?: IconName; title: string; text: string }> = {
  restricted: {
    icon: 'shield',
    title: 'You don’t have access to this page',
    text: 'Your account doesn’t have the permission this page needs. If you think this is a mistake, ask the workspace owner or contact support.',
  },
  maintenance: {
    icon: 'refresh',
    title: 'Back in a few minutes',
    text: 'Meduzellar is being updated. Your drafts and messages are safe. We’ll be back shortly.',
  },
  offline: {
    icon: 'wifiOff',
    title: 'You’re offline',
    text: 'Check your connection. You can keep reading what is already loaded; new changes will be sent when you’re back online.',
  },
  missing: {
    title: 'This page drifted away',
    text: 'The link may be old, or the item was removed. Nothing in your account changed.',
  },
};

const support = '/settings#personal/help';

function Wave() {
  return (
    <div className={styles.waves} aria-hidden="true">
      <svg viewBox="0 0 1440 44" preserveAspectRatio="none">
        <path d="M0 30c50 0 116-26 176-26s124 37 184 37 119-34 179-34 119 29 179 29 120-35 180-35 122 37 182 37 119-29 179-29 121 19 181 19" />
      </svg>
      <svg viewBox="0 0 390 28" preserveAspectRatio="none">
        <path d="M0 20C32 20 64 2 97 2s64 23 96 23 65-20 98-20 66 13 99 13" />
      </svg>
    </div>
  );
}

/** The message itself, without a frame: the shell shows it in place of a page it cannot load. */
export function SystemBody({
  kind,
  onRetry,
}: {
  kind: SystemKind;
  onRetry?: (() => void) | undefined;
}) {
  const { icon, title, text } = states[kind];
  const retry = onRetry ?? (() => window.location.reload());
  return (
    <div className={styles.state} data-kind={kind}>
      {icon ? (
        <span className={styles.mark}>
          <Icon name={icon} size={34} />
        </span>
      ) : (
        <Image
          src="/brand/404/meduza.webp"
          alt=""
          width={1000}
          height={961}
          priority
          unoptimized
          className={styles.art}
        />
      )}
      <h1>{title}</h1>
      <p>{text}</p>
      <div className={styles.actions}>
        {kind === 'maintenance' || kind === 'offline' ? (
          <Button kind="primary" size="lg" onClick={retry}>
            {kind === 'offline' ? 'Retry' : 'Try again'}
          </Button>
        ) : (
          <LinkButton kind="primary" size="lg" href="/home">
            Go to Home
          </LinkButton>
        )}
        {kind === 'missing' ? (
          <LinkButton size="lg" href="/search" icon="search" className={styles.search}>
            Search
          </LinkButton>
        ) : (
          <LinkButton size="lg" href={support}>
            Contact support
          </LinkButton>
        )}
      </div>
      {kind === 'missing' ? (
        <span className={styles.phoneWave}>
          <Wave />
        </span>
      ) : (
        <Wave />
      )}
    </div>
  );
}
