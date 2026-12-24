'use client';

import { useRouter } from 'next/navigation';
import { useId } from 'react';
import { Avatar, toneOf } from '../avatar';
import styles from '../chat.module.css';
import { Highlight } from './highlight';
import { useMessenger } from './messenger-state';
import { snippetOf } from './thread';
import { useMessageSearch } from './use-message-search';

const dateOf = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

/** The "Messages" part of the Chats search: text in the viewer's own private chats. */
export function MessageResults({ query }: { query: string }) {
  const { conversations, jumpTo } = useMessenger();
  const router = useRouter();
  const { term, state, loadMore } = useMessageSearch(query);
  const headingId = useId();
  if (state.status === 'idle') return null;

  const status =
    state.status === 'loading'
      ? 'Searching…'
      : state.status === 'error'
        ? state.problem
        : state.items.length
          ? ''
          : state.more
            ? 'Nothing in recent messages.'
            : 'No messages found.';

  return (
    <section aria-labelledby={headingId} className={styles.searchSection}>
      <h2 id={headingId} className={styles.searchHeading}>
        Messages
      </h2>
      {state.items.length ? (
        <ul className={styles.list}>
          {state.items.map((message) => {
            const conversation = conversations.find((item) => item.id === message.conversationId);
            const name = conversation?.peer.displayName ?? 'Chat';
            return (
              <li key={message.id}>
                <button
                  type="button"
                  className={`${styles.item} ${styles.personItem}`}
                  data-testid="message-result"
                  onClick={() => {
                    void jumpTo(message.conversationId, message.id, message.sequence);
                    router.push(`/chat/${message.conversationId}`);
                  }}
                >
                  <Avatar name={name} tone={toneOf(name)} />
                  <span className={styles.itemBody}>
                    <span className={styles.itemTop}>
                      <span className={styles.itemName}>{name}</span>
                      <time className={styles.itemTime} dateTime={message.createdAt}>
                        {dateOf(message.createdAt)}
                      </time>
                    </span>
                    <span className={styles.itemPreview}>
                      {message.mine ? 'You: ' : ''}
                      <Highlight text={snippetOf(message.text ?? '', term)} query={term} />
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
      <p role="status" className={styles.peopleState}>
        {status}
      </p>
      {state.more ? (
        <button type="button" className={styles.loadOlder} onClick={loadMore}>
          {state.items.length ? 'Show more' : 'Search older messages'}
        </button>
      ) : null}
    </section>
  );
}
