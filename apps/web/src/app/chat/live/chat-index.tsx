'use client';

import { EmptyState } from '../empty-state';
import styles from '../chat.module.css';
import { useMessenger } from './messenger-state';
import { ProfileSetup } from './people';
import { ConnectionNote } from './live-conversation';

export function ChatIndex() {
  const { phase } = useMessenger();
  if (phase === 'needs-profile')
    return (
      <div className={styles.index}>
        <ProfileSetup />
      </div>
    );
  return (
    <div className={styles.index}>
      {phase === 'ready' ? <ConnectionNote /> : null}
      <EmptyState
        icon="chat"
        title="Select a conversation"
        text="Choose a chat from the list, or start a new one with +. Private chats are real; groups, channels and AI are samples and nothing you write there is sent."
      />
    </div>
  );
}
