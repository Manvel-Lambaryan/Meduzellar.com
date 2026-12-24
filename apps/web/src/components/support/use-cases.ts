'use client';

/**
 * Support cases. The support service keeps the caller's own requests; where it is not installed
 * (404) the approved sample cases show instead. Outages are reported, never filled with samples.
 */
import { useCallback, useEffect, useState } from 'react';
import { api, generalMessage } from '../../app/(auth)/api';
import { addSampleTicket, supportStore, type Ticket } from '../../demo/support';

type Stored = {
  id: string;
  category: string;
  subject: string;
  state: 'OPEN' | 'CLOSED';
  createdAt: string;
};

export const topics = [
  ['ACCOUNT', 'Account'],
  ['MARKETPLACE', 'Seller'],
  ['MARKETPLACE', 'Purchases'],
  ['MESSENGER', 'Messages and calls'],
  ['WORKSPACE', 'Office workspace'],
  ['BUG', 'Something is broken'],
  ['FEEDBACK', 'Feedback'],
  ['OTHER', 'Something else'],
] as const;

const topicName = (code: string) =>
  code === 'MARKETPLACE' ? 'Marketplace' : (topics.find(([id]) => id === code)?.[1] ?? code);

const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });

const present = (item: Stored): Ticket => ({
  id: item.id.slice(0, 8).toUpperCase(),
  subject: item.subject,
  category: topicName(item.category),
  state: item.state === 'OPEN' ? 'Open' : 'Closed',
  when: day.format(new Date(item.createdAt)),
  body: '',
});

type Source =
  | { state: 'loading' }
  | { state: 'sample' }
  | { state: 'live'; items: Ticket[] }
  | { state: 'error'; message: string };

export function useCases() {
  const [source, setSource] = useState<Source>({ state: 'loading' });
  const sample = supportStore.use();

  const load = useCallback(async () => {
    setSource({ state: 'loading' });
    const result = await api<{ items: Stored[] }>('/api/v1/support/requests');
    if (result.ok) return setSource({ state: 'live', items: result.data.items.map(present) });
    if (result.status === 404) return setSource({ state: 'sample' });
    setSource({ state: 'error', message: generalMessage(result.error) });
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  /** Returns what went wrong, or null when the case was recorded. */
  async function send(topic: number, subject: string, body: string): Promise<string | null> {
    const [code, name] = topics[topic] ?? topics[0];
    if (source.state === 'sample') {
      addSampleTicket(name, subject, body);
      return null;
    }
    const result = await api<Stored>('/api/v1/support/requests', {
      body: { category: code, subject, body },
    });
    if (!result.ok) return generalMessage(result.error);
    setSource((current) =>
      current.state === 'live'
        ? { state: 'live', items: [present(result.data), ...current.items] }
        : current,
    );
    return null;
  }

  return {
    state: source.state,
    live: source.state === 'live',
    message: source.state === 'error' ? source.message : '',
    tickets:
      source.state === 'live' ? source.items : source.state === 'sample' ? sample.tickets : [],
    retry: load,
    send,
  };
}
