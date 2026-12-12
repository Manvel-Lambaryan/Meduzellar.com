import { useCallback, useEffect, useRef, useState } from 'react';
import type { MessageView } from './api';
import { useMessenger } from './messenger-state';

export type MessageSearch = {
  /** `idle`: fewer than two characters. */
  status: 'idle' | 'loading' | 'ready' | 'error';
  items: MessageView[];
  /** Older messages are still unsearched. */
  more: boolean;
  problem: string;
};

const idle: MessageSearch = { status: 'idle', items: [], more: false, problem: '' };
/** Requests one step may chain while nothing is found yet (2,000 messages each). */
const chain = 5;

/**
 * Message search 300 ms after typing pauses. The server reads a bounded number of messages
 * per request, so an empty answer may still have older messages to look through: a few
 * requests follow by themselves, then the person decides.
 */
export function useMessageSearch(query: string, conversationId?: string, enabled = true) {
  const { searchMessages } = useMessenger();
  const term = query.normalize('NFC').trim().replace(/\s+/g, ' ');
  const active = enabled && [...term].length >= 2;
  const [state, setState] = useState<MessageSearch>(idle);
  const cursor = useRef<string | null>(null);
  const controller = useRef<AbortController | null>(null);

  const run = useCallback(
    async (from: string | null, found: MessageView[]) => {
      controller.current?.abort();
      const current = new AbortController();
      controller.current = current;
      setState({ status: 'loading', items: found, more: false, problem: '' });
      let next = from;
      let items = found;
      for (let step = 0; step < chain; step++) {
        const result = await searchMessages(
          {
            q: term,
            ...(conversationId ? { conversationId } : {}),
            ...(next ? { cursor: next } : {}),
          },
          current.signal,
        );
        if (current.signal.aborted) return;
        if (!result.ok) {
          setState({
            status: 'error',
            items,
            more: false,
            problem:
              result.status === 429
                ? 'Too many searches. Wait a moment and try again.'
                : 'Message search isn’t available right now.',
          });
          return;
        }
        items = [...items, ...result.data.items];
        next = result.data.nextCursor;
        if (!next || items.length > found.length) break;
      }
      cursor.current = next;
      setState({ status: 'ready', items, more: next !== null, problem: '' });
    },
    [conversationId, searchMessages, term],
  );

  useEffect(() => {
    cursor.current = null;
    if (!active) {
      setState(idle);
      return;
    }
    setState((current) => ({ ...current, status: 'loading', items: [], more: false }));
    const timer = window.setTimeout(() => void run(null, []), 300);
    return () => {
      window.clearTimeout(timer);
      controller.current?.abort();
    };
  }, [active, run]);

  const loadMore = useCallback(() => {
    if (state.status === 'ready' && cursor.current) void run(cursor.current, state.items);
  }, [run, state]);

  return { term: active ? term : '', state, loadMore };
}
