'use client';

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Icon } from '../icons';
import styles from '../chat.module.css';
import type { EmojiGroup } from './emoji-data';

/** The one-tap reactions. */
export const quickReactions = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

const columns = 8;

/**
 * Every emoji, by group or by name. The data loads when the picker first opens. The grid is
 * one tab stop; arrows move inside it.
 */
export function EmojiPicker({ onPick }: { onPick: (emoji: string) => void }) {
  const [groups, setGroups] = useState<EmojiGroup[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState<EmojiGroup['id']>('smileys');
  const [query, setQuery] = useState('');
  const [at, setAt] = useState(0);
  const grid = useRef<HTMLDivElement>(null);
  const searchId = useId();

  useEffect(() => {
    let cancelled = false;
    import('./emoji-data').then(
      (data) => !cancelled && setGroups(data.emojiGroups),
      () => !cancelled && setFailed(true),
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const term = query.trim().toLowerCase();
  const shown = useMemo(
    () =>
      !groups
        ? []
        : term
          ? groups
              .flatMap((group) => group.items)
              .filter((item) => item.name.toLowerCase().includes(term))
              .slice(0, 160)
          : (groups.find((group) => group.id === tab)?.items ?? []),
    [groups, tab, term],
  );

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns }[event.key];
    if (!step) return;
    event.preventDefault();
    const next = Math.max(0, Math.min(shown.length - 1, at + step));
    setAt(next);
    grid.current?.querySelectorAll('button')[next]?.focus();
  }

  return (
    <div className={styles.emojiPicker} data-testid="emoji-picker">
      <label htmlFor={searchId} className={styles.visuallyHidden}>
        Search emoji
      </label>
      <div className={styles.sidebarSearch}>
        <Icon name="search" />
        <input
          id={searchId}
          type="search"
          placeholder="Search emoji"
          autoComplete="off"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setAt(0);
          }}
        />
      </div>
      <div className={styles.emojiTabs} role="group" aria-label="Emoji groups">
        {(groups ?? []).map((group) => (
          <button
            key={group.id}
            type="button"
            aria-label={group.label}
            title={group.label}
            aria-pressed={!term && tab === group.id}
            onClick={() => {
              setTab(group.id);
              setQuery('');
              setAt(0);
              if (grid.current) grid.current.scrollTop = 0;
            }}
          >
            {group.items[0]?.emoji}
          </button>
        ))}
      </div>
      <div
        ref={grid}
        className={styles.emojiGrid}
        role="group"
        aria-label={term ? 'Found emoji' : 'Emoji'}
        onKeyDown={onKeyDown}
      >
        {shown.map((item, index) => (
          <button
            key={item.emoji}
            type="button"
            tabIndex={index === at ? 0 : -1}
            aria-label={item.name}
            title={item.name}
            onFocus={() => setAt(index)}
            onClick={() => onPick(item.emoji)}
          >
            {item.emoji}
          </button>
        ))}
      </div>
      <p role="status" className={styles.emojiState}>
        {failed
          ? 'Emoji didn’t load. Close this and try again.'
          : !groups
            ? 'Loading emoji…'
            : term && !shown.length
              ? 'No emoji found.'
              : ''}
      </p>
    </div>
  );
}
