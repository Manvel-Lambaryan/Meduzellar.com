'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Icon } from '../icons';
import styles from '../chat.module.css';
import { useMessenger } from './messenger-state';
import { useMessageSearch } from './use-message-search';

/** Search inside the open chat: newest match first, Up for older and Down for newer ones. */
export function ConversationSearch({
  conversationId,
  onHighlight,
  onClose,
}: {
  conversationId: string;
  onHighlight: (query: string) => void;
  onClose: () => void;
}) {
  const { jumpTo } = useMessenger();
  const [query, setQuery] = useState('');
  const { term, state, loadMore } = useMessageSearch(query, conversationId);
  const [index, setIndex] = useState(0);
  const field = useRef<HTMLInputElement>(null);
  const fieldId = useId();
  const shown = useRef<string | null>(null);

  useEffect(() => field.current?.focus(), []);
  useEffect(() => {
    onHighlight(term);
    setIndex(0);
    shown.current = null;
  }, [onHighlight, term]);

  const current = state.items[index];
  useEffect(() => {
    if (!current || shown.current === current.id) return;
    shown.current = current.id;
    const typing = document.activeElement === field.current;
    void jumpTo(conversationId, current.id, current.sequence).then(() => {
      // Jumping moves the focus to the message; someone typing keeps typing.
      if (typing) window.setTimeout(() => field.current?.focus({ preventScroll: true }), 60);
    });
  }, [conversationId, current, jumpTo]);

  const found = state.items.length;
  function older() {
    if (index < found - 1) setIndex(index + 1);
    else if (state.more) {
      loadMore();
      // The first new result, once it is here.
      setIndex(found);
    }
  }

  const status =
    state.status === 'idle'
      ? query.trim()
        ? 'Type at least 2 characters.'
        : ''
      : state.status === 'error'
        ? state.problem
        : state.status === 'loading' && !found
          ? 'Searching…'
          : found
            ? `${Math.min(index + 1, found)} of ${found}${state.more ? '+' : ''}`
            : state.more
              ? 'Nothing in recent messages.'
              : 'No messages found.';

  return (
    <div className={styles.searchBar} role="search" aria-label="Messages in this chat">
      <label htmlFor={fieldId} className={styles.visuallyHidden}>
        Search in this chat
      </label>
      <div className={styles.sidebarSearch}>
        <Icon name="search" />
        <input
          ref={field}
          id={fieldId}
          type="search"
          placeholder="Search in this chat"
          autoComplete="off"
          enterKeyHint="search"
          maxLength={100}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              onClose();
            } else if (event.key === 'Enter') {
              event.preventDefault();
              if (event.shiftKey) setIndex(Math.max(0, index - 1));
              else older();
            }
          }}
        />
      </div>
      <p role="status" className={styles.searchStatus} data-testid="search-status">
        {status}
      </p>
      <button
        type="button"
        className={styles.composerTool}
        aria-label="Older match"
        disabled={state.status === 'loading' || (index >= found - 1 && !state.more)}
        onClick={older}
      >
        <Icon name="chevronUp" />
      </button>
      <button
        type="button"
        className={styles.composerTool}
        aria-label="Newer match"
        disabled={!found || index === 0}
        onClick={() => setIndex(index - 1)}
      >
        <Icon name="chevronDown" />
      </button>
      <button
        type="button"
        className={styles.composerTool}
        aria-label="Close search"
        onClick={onClose}
      >
        <Icon name="close" />
      </button>
    </div>
  );
}
