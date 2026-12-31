'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../../(auth)/api';
import { Avatar } from '../../../../components/shell/ui';
import { initialsOf, profileHref, type NetworkCard } from './api';
import styles from './author.module.css';

type Notice = {
  id: string;
  kind: 'FOLLOW' | 'CONNECTION_REQUEST' | 'CONNECTION_ACCEPTED';
  createdAt: string;
  read: boolean;
  actor: NetworkCard;
};

const words = {
  FOLLOW: 'started following you',
  CONNECTION_REQUEST: 'sent you a connection request',
  CONNECTION_ACCEPTED: 'accepted your connection request',
} as const;

const refreshEvery = 30_000;

/** Real notices about the signed-in person's network. Renders nothing when there are none. */
export function NetworkNotices() {
  const [data, setData] = useState<{ items: Notice[]; unread: number } | null>(null);

  const load = useCallback(async () => {
    const result = await api<{ items: Notice[]; unread: number }>('/api/v1/network/people/notices');
    // What could not be checked is not kept on screen.
    setData(result.ok ? result.data : null);
  }, []);

  useEffect(() => {
    const check = () => {
      if (document.visibilityState === 'visible') void load();
    };
    const first = window.setTimeout(check);
    const timer = window.setInterval(check, refreshEvery);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [load]);

  if (!data?.items.length) return null;
  const newest = data.items[0]!.createdAt;
  return (
    <section className={styles.members} aria-label="Your network" data-testid="network-notices">
      <h2>
        Your network
        {data.unread ? <span> · {data.unread} new</span> : null}
      </h2>
      {data.unread ? (
        <button
          type="button"
          onClick={() =>
            void api('/api/v1/network/people/notices/read', {
              method: 'POST',
              body: { through: newest },
            }).then(load)
          }
        >
          Mark these as read
        </button>
      ) : null}
      <ul>
        {data.items.map((notice) => (
          <li key={notice.id} data-new={!notice.read || undefined}>
            <Link className={styles.byline} href={profileHref(notice.actor.accountId)}>
              <Avatar face={{ initials: initialsOf(notice.actor.displayName) }} size={32} />
              <span>
                <strong>{notice.actor.displayName}</strong> {words[notice.kind]}
                <span className={styles.title}>
                  {new Date(notice.createdAt).toLocaleString('en-GB', {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
