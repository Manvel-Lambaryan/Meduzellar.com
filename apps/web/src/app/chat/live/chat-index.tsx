'use client';

import { useState } from 'react';
import { EmptyState } from '../empty-state';
import styles from '../chat.module.css';
import { useMessenger } from './messenger-state';
import { NewChatDialog, ProfileSetup } from './people';
import { ConnectionNote } from './live-conversation';

export function ChatIndex() {
  const { phase, profile } = useMessenger();
  const [open, setOpen] = useState(false);
  if (phase === 'needs-profile')
    return (
      <div className={styles.index}>
        <ProfileSetup />
      </div>
    );
  if (phase === 'loading')
    return (
      <div className={styles.index} aria-busy="true">
        Loading chats…
      </div>
    );
  if (phase !== 'ready' || !profile?.accountId)
    return (
      <div className={styles.index}>
        <EmptyState icon="chat" title="Chats unavailable" text="Try again in a moment." />
      </div>
    );
  return (
    <div className={styles.index}>
      <ConnectionNote />
      <EmptyState
        icon="chat"
        title="Your conversations start here"
        text="Find people and start meaningful conversations."
      >
        <button
          type="button"
          className={styles.emptyAction}
          style={{
            justifySelf: 'center',
            background: 'var(--accent-fill)',
            color: 'var(--on-accent)',
            padding: '0.65rem 1.4rem',
          }}
          aria-haspopup="dialog"
          onClick={() => setOpen(true)}
        >
          New Chat
        </button>
      </EmptyState>
      <NewChatDialog open={open} onClose={() => setOpen(false)} />
    </div>
  );
}
