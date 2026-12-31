'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { Avatar } from '../../../../components/shell/ui';
import { cardBatch, initialsOf, people, profileHref, type NetworkCard } from './api';
import styles from './author.module.css';

/**
 * Names for the accounts on screen, asked for in batches. `null` means the server has no card
 * for that viewer; nothing is kept after the component goes, and returning to the tab asks again.
 */
export function useCards(ids: readonly string[]) {
  const [cards, setCards] = useState<ReadonlyMap<string, NetworkCard | null>>(new Map());
  const [round, setRound] = useState(0);
  const asked = useRef(new Set<string>());
  const key = [...new Set(ids)].sort().join(',');

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== 'visible') return;
      asked.current.clear();
      setRound((value) => value + 1);
    };
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, []);

  useEffect(() => {
    const wanted = key ? key.split(',').filter((id) => !asked.current.has(id)) : [];
    for (let start = 0; start < wanted.length; start += cardBatch) {
      const batch = wanted.slice(start, start + cardBatch);
      for (const id of batch) asked.current.add(id);
      void people.cards(batch).then((result) => {
        if (!result.ok) {
          // Asked again the next time the list changes.
          for (const id of batch) asked.current.delete(id);
          return;
        }
        const found = new Map(result.data.items.map((card) => [card.accountId, card]));
        setCards((current) => {
          const next = new Map(current);
          for (const id of batch) next.set(id, found.get(id) ?? null);
          return next;
        });
      });
    }
  }, [key, round]);

  return cards;
}

/** Who wrote it. Offices have no real profile yet, so they are named as such and not linked. */
export function AuthorByline({
  author,
  card,
}: {
  author: { kind: 'person' | 'office'; id: string };
  card: NetworkCard | null | undefined;
}) {
  if (author.kind === 'office') return <p className={styles.plain}>Office</p>;
  if (card === undefined) return <p className={styles.plain} aria-busy="true" />;
  if (card === null) return <p className={styles.plain}>Meduzellar member</p>;
  return (
    <Link className={styles.byline} href={profileHref(card.accountId)} data-testid="author-byline">
      <Avatar face={{ initials: initialsOf(card.displayName) }} size={32} />
      <span>
        <strong>{card.displayName}</strong>
        {card.title ? <span className={styles.title}>{card.title}</span> : null}
      </span>
    </Link>
  );
}
