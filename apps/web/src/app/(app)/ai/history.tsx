'use client';

/** The conversations kept in this browser: search, rename, delete and the monthly use. */
import Link from 'next/link';
import { useState } from 'react';
import { Icon } from '../../../components/shell/icons';
import { Button, Dialog, Field } from '../../../components/shell/ui';
import {
  newConversation,
  openConversation,
  removeConversation,
  renameConversation,
  useAssistant,
  type Conversation,
} from './conversations';
import styles from './assistant.module.css';

const groups = ['Today', 'Yesterday', 'Earlier'] as const;

/** The group a conversation falls in, by the day of its last message in this browser's time. */
function when(updatedAt: number): (typeof groups)[number] {
  const today = new Date().setHours(0, 0, 0, 0);
  if (updatedAt >= today) return 'Today';
  return updatedAt >= new Date(today - 1).setHours(0, 0, 0, 0) ? 'Yesterday' : 'Earlier';
}

export function History({ onPick }: { onPick?: (() => void) | undefined }) {
  const state = useAssistant();
  const service = typeof state.status === 'object' && state.status.configured ? state.status : null;
  const [query, setQuery] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Conversation | null>(null);
  const wanted = query.trim().toLowerCase();
  // An untouched new conversation is not history yet.
  const listed = state.conversations.filter(
    (entry) => entry.turns.length && entry.title.toLowerCase().includes(wanted),
  );

  return (
    <>
      <Button
        icon="plus"
        wide
        className={styles.newChat}
        onClick={() => {
          newConversation();
          onPick?.();
        }}
      >
        New conversation
      </Button>
      <Field
        label="Search history"
        quiet
        icon="search"
        type="search"
        placeholder="Search history"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        className={styles.search}
      />
      <div className={styles.groups}>
        {groups.map((group) => {
          const entries = listed.filter((entry) => when(entry.updatedAt) === group);
          if (!entries.length) return null;
          return (
            <section key={group} aria-label={group}>
              <h2>{group}</h2>
              <ul>
                {entries.map((entry) => (
                  <li key={entry.id} data-current={state.current === entry.id || undefined}>
                    {renaming === entry.id ? (
                      <input
                        autoFocus
                        aria-label="Conversation name"
                        defaultValue={entry.title}
                        maxLength={80}
                        onBlur={(event) => {
                          renameConversation(entry.id, event.target.value);
                          setRenaming(null);
                        }}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') event.currentTarget.blur();
                          if (event.key === 'Escape') {
                            event.preventDefault();
                            event.stopPropagation();
                            setRenaming(null);
                          }
                        }}
                      />
                    ) : (
                      <button
                        type="button"
                        className={styles.entry}
                        aria-current={state.current === entry.id ? 'true' : undefined}
                        onClick={() => {
                          openConversation(entry.id);
                          onPick?.();
                        }}
                      >
                        {entry.title}
                      </button>
                    )}
                    <button
                      type="button"
                      className={styles.entryTool}
                      aria-label={`Rename ${entry.title}`}
                      title="Rename"
                      onClick={() => setRenaming(entry.id)}
                    >
                      <Icon name="edit" size={14} />
                    </button>
                    <button
                      type="button"
                      className={styles.entryTool}
                      aria-label={`Delete ${entry.title}`}
                      title="Delete"
                      onClick={() => setRemoving(entry)}
                    >
                      <Icon name="trash" size={14} />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
        {listed.length ? null : <p className={styles.noMatch}>No conversations found</p>}
      </div>
      <div className={styles.usage}>
        {service ? (
          <>
            <p>
              {service.allowance.remaining} of {service.allowance.limit} messages left this month
            </p>
            <span className={styles.meter} aria-hidden="true">
              <span
                style={{
                  inlineSize: `${(service.allowance.used / service.allowance.limit) * 100}%`,
                }}
              />
            </span>
          </>
        ) : (
          <p>{state.status === 'loading' ? 'Checking your allowance…' : 'No allowance to show'}</p>
        )}
        <Link href="/settings#personal/plan">Plan &amp; usage</Link>
      </div>
      <Dialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        title="Delete conversation?"
        footer={
          <>
            <Button onClick={() => setRemoving(null)}>Cancel</Button>
            <Button
              kind="danger"
              onClick={() => {
                if (removing) removeConversation(removing.id);
                setRemoving(null);
              }}
            >
              Delete
            </Button>
          </>
        }
      >
        <p>“{removing?.title}” will be removed from this browser.</p>
      </Dialog>
    </>
  );
}
