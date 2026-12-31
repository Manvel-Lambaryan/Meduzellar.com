'use client';

import { useEffect, useState } from 'react';
import { api } from '../../../(auth)/api';
import { AuthorByline } from './author';
import type { NetworkCard } from './api';
import styles from './author.module.css';

type Page = { items: NetworkCard[]; nextCursor: string | null };
type State =
  | { q: string; kind: 'loading' }
  | { q: string; kind: 'error' }
  | { q: string; kind: 'off' }
  | ({ q: string; kind: 'ready'; more: boolean } & Page);

const ask = (q: string, cursor?: string) =>
  api<Page>(
    `/api/v1/network/people/search?${new URLSearchParams({ q, ...(cursor ? { cursor } : {}) }).toString()}`,
  );

/**
 * Real accounts matching what was typed, apart from the sample people below. Shows nothing
 * to a visitor or where Network is switched off.
 */
export function MemberSearch({ query }: { query: string }) {
  const q = query.trim().slice(0, 64);
  const [state, setState] = useState<State>({ q: '', kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!q) return;
    let current = true;
    const timer = window.setTimeout(() => {
      setState({ q, kind: 'loading' });
      void ask(q).then((result) => {
        // An answer to an earlier term is dropped.
        if (!current) return;
        if (result.ok) setState({ q, kind: 'ready', more: false, ...result.data });
        else
          setState({ q, kind: result.status === 401 || result.status === 404 ? 'off' : 'error' });
      });
    }, 250);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [q, attempt]);

  if (!q || state.q !== q || state.kind === 'off') return null;

  const loadMore = (from: Extract<State, { kind: 'ready' }>) => {
    setState({ ...from, more: true });
    void ask(from.q, from.nextCursor!).then((result) => {
      setState((now) => {
        if (now.kind !== 'ready' || now.q !== from.q) return now;
        if (!result.ok) return { ...now, more: false };
        const seen = new Set(now.items.map((item) => item.accountId));
        return {
          q: now.q,
          kind: 'ready',
          more: false,
          items: [...now.items, ...result.data.items.filter((item) => !seen.has(item.accountId))],
          nextCursor: result.data.nextCursor,
        };
      });
    });
  };

  return (
    <section className={styles.members} aria-label="Meduzellar members" aria-live="polite">
      <h2>Meduzellar members</h2>
      {state.kind === 'loading' ? (
        <p>Searching…</p>
      ) : state.kind === 'error' ? (
        <p>
          Couldn’t search members.{' '}
          <button type="button" onClick={() => setAttempt((value) => value + 1)}>
            Try again
          </button>
        </p>
      ) : !state.items.length ? (
        <p>No members found.</p>
      ) : (
        <>
          <ul>
            {state.items.map((card) => (
              <li key={card.accountId}>
                <AuthorByline author={{ kind: 'person', id: card.accountId }} card={card} />
              </li>
            ))}
          </ul>
          {state.nextCursor ? (
            <button type="button" disabled={state.more} onClick={() => loadMore(state)}>
              Show more members
            </button>
          ) : null}
        </>
      )}
    </section>
  );
}
