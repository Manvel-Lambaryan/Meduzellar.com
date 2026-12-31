'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Avatar, Button, Dialog } from '../../../../components/shell/ui';
import { Icon } from '../../../../components/shell/icons';
import { initialsOf } from '../_people/api';
import { maxShareRecipients, sharing, type ShareResult } from './api';
import styles from './sharing.module.css';

type Person = { accountId: string; displayName: string; username: string };
type Found = { kind: 'loading' } | { kind: 'error' } | { kind: 'ready'; items: Person[] };

const reasons = {
  post_unavailable: 'This post can’t be shared any more.',
  unavailable: 'Can’t send to this person.',
  rate_limited: 'Too many messages just now. Try again shortly.',
  retry: 'Not sent. Try again.',
} as const;

/** Sends the post to chosen people as a private message. Nothing is sent until Send. */
export function ShareButton({ postId }: { postId: string }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={button}
        type="button"
        className={styles.shareButton}
        onClick={() => setOpen(true)}
        data-testid="share-post"
      >
        <Icon name="send" size={18} />
        Send in message
      </button>
      {open ? (
        // Escape closes this dialog only, not the post it was opened from.
        <div onKeyDown={(event) => event.stopPropagation()}>
          <ShareDialog
            postId={postId}
            onClose={() => {
              setOpen(false);
              button.current?.focus();
            }}
          />
        </div>
      ) : null}
    </>
  );
}

function ShareDialog({ postId, onClose }: { postId: string; onClose: () => void }) {
  const [term, setTerm] = useState('');
  const [recent, setRecent] = useState<Found>({ kind: 'loading' });
  const [search, setSearch] = useState<Found>({ kind: 'loading' });
  const [chosen, setChosen] = useState<Person[]>([]);
  const [text, setText] = useState('');
  const [results, setResults] = useState<ReadonlyMap<string, ShareResult>>(new Map());
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState('');
  /** One id for this choice of people and words; a retry repeats it, so nothing doubles. */
  const shareId = useRef<string | null>(null);
  const busy = useRef(false);
  const router = useRouter();
  const field = useRef<HTMLInputElement>(null);
  const q = term.trim();

  // After the dialog opens: it would otherwise focus its close button.
  useEffect(() => {
    const timer = window.setTimeout(() => field.current?.focus());
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    let current = true;
    void sharing.conversations().then((result) => {
      if (!current) return;
      setRecent(
        result.ok
          ? {
              kind: 'ready',
              items: result.data.items
                .filter((conversation) => conversation.canSend)
                .slice(0, 8)
                .map((conversation) => conversation.peer),
            }
          : { kind: 'error' },
      );
    });
    return () => {
      current = false;
    };
  }, []);

  useEffect(() => {
    if (!q) return;
    let current = true;
    const timer = window.setTimeout(() => {
      setSearch({ kind: 'loading' });
      void sharing.recipients(q).then((result) => {
        // An answer to an earlier term is dropped.
        if (!current) return;
        setSearch(result.ok ? { kind: 'ready', items: result.data.items } : { kind: 'error' });
      });
    }, 250);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [q]);

  const changed = () => {
    shareId.current = null;
    setResults(new Map());
    setProblem('');
  };
  const toggle = (person: Person) => {
    changed();
    setChosen((list) =>
      list.some((item) => item.accountId === person.accountId)
        ? list.filter((item) => item.accountId !== person.accountId)
        : list.length < maxShareRecipients
          ? [...list, person]
          : list,
    );
  };

  const sent = (accountId: string) => results.get(accountId)?.status === 'sent';
  const waiting = chosen.filter((person) => !sent(person.accountId));
  const retrying = results.size > 0;

  async function send() {
    if (busy.current || !waiting.length) return;
    busy.current = true;
    setSending(true);
    setProblem('');
    shareId.current ??= crypto.randomUUID();
    const answer = await sharing.send({
      shareId: shareId.current,
      postId,
      recipients: waiting.map((person) => person.accountId),
      text: text.trim() ? text : '',
    });
    busy.current = false;
    setSending(false);
    // As everywhere else: a session that ended asks to sign in, nothing is retried.
    if (!answer.ok && answer.status === 401) return router.replace('/login');
    if (!answer.ok) {
      setProblem(
        answer.error.code === 'RATE_LIMITED'
          ? reasons.rate_limited
          : 'Couldn’t send. Check your connection and try again.',
      );
      return;
    }
    setResults((current) => {
      const next = new Map(current);
      for (const result of answer.data.results) next.set(result.accountId, result);
      return next;
    });
  }

  const listed = q ? search : recent;
  return (
    <Dialog
      open
      onClose={onClose}
      title="Send post"
      footer={
        <>
          <Button kind="quiet" onClick={onClose}>
            {retrying && !waiting.length ? 'Done' : 'Cancel'}
          </Button>
          <Button disabled={sending || !waiting.length} onClick={() => void send()}>
            {sending ? 'Sending…' : retrying && waiting.length ? 'Retry failed' : 'Send'}
          </Button>
        </>
      }
    >
      <div className={styles.dialog}>
        {chosen.length ? (
          <ul className={styles.chips} aria-label="Chosen people">
            {chosen.map((person) => {
              const result = results.get(person.accountId);
              return (
                <li key={person.accountId} className={styles.chip} data-status={result?.status}>
                  <span>{person.displayName}</span>
                  {result?.status === 'sent' ? (
                    <span role="status">Sent</span>
                  ) : (
                    <button
                      type="button"
                      aria-label={`Remove ${person.displayName}`}
                      disabled={sending}
                      onClick={() => toggle(person)}
                    >
                      <Icon name="close" size={14} />
                    </button>
                  )}
                  {result?.status === 'failed' ? (
                    <span role="alert" className={styles.failure}>
                      {reasons[result.reason]}
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : null}
        <input
          ref={field}
          type="search"
          className={styles.input}
          value={term}
          maxLength={64}
          placeholder="Search people"
          aria-label="Search people"
          onChange={(event) => setTerm(event.target.value)}
        />
        <p className={styles.note}>{q ? 'People' : 'Recent conversations'}</p>
        <div className={styles.list} aria-live="polite">
          {listed.kind === 'loading' ? (
            <p className={styles.note}>Loading…</p>
          ) : listed.kind === 'error' ? (
            <p className={styles.note} role="alert">
              Couldn’t load people.
            </p>
          ) : !listed.items.length ? (
            <p className={styles.note}>{q ? 'Nobody found.' : 'Search to find someone.'}</p>
          ) : (
            listed.items.map((person) => {
              const selected = chosen.some((item) => item.accountId === person.accountId);
              return (
                <button
                  key={person.accountId}
                  type="button"
                  className={styles.person}
                  aria-pressed={selected}
                  disabled={
                    sending ||
                    sent(person.accountId) ||
                    (!selected && chosen.length >= maxShareRecipients)
                  }
                  onClick={() => toggle(person)}
                >
                  <Avatar face={{ initials: initialsOf(person.displayName) }} size={32} />
                  <span>
                    <strong>{person.displayName}</strong>
                    <span className={styles.note}>@{person.username}</span>
                  </span>
                  {selected ? <Icon name="check" size={18} /> : null}
                </button>
              );
            })
          )}
        </div>
        {chosen.length >= maxShareRecipients ? (
          <p className={styles.note}>You can send to up to {maxShareRecipients} people at once.</p>
        ) : null}
        <textarea
          className={styles.input}
          value={text}
          rows={2}
          maxLength={4000}
          placeholder="Add a message (optional)"
          aria-label="Message (optional)"
          disabled={sending}
          onChange={(event) => {
            changed();
            setText(event.target.value);
          }}
        />
        {problem ? (
          <p role="alert" className={styles.failure}>
            {problem}
          </p>
        ) : null}
      </div>
    </Dialog>
  );
}
