'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { AppShell } from '../../../components/shell/app-shell';
import { Icon } from '../../../components/shell/icons';
import { Button, Chips, Empty, IconButton, LinkButton, cx, ui } from '../../../components/shell/ui';
import {
  inbox,
  markAllRead,
  markRead,
  notices,
  type NotificationFilter,
} from '../../../demo/notifications';
import { NetworkNotices } from '../network/_people/notices';
import styles from './notifications.module.css';

const filters = [
  'All',
  'Unread',
  'Jobs',
  'Messages',
  'Marketplace',
  'Mentions',
  'System',
] as const satisfies readonly ('All' | 'Unread' | NotificationFilter)[];

export function NotificationsPage() {
  const router = useRouter();
  const { unread } = inbox.use();
  const [filter, setFilter] = useState<(typeof filters)[number]>('All');
  const rows = notices.filter((notice) =>
    filter === 'All'
      ? true
      : filter === 'Unread'
        ? unread.includes(notice.id)
        : notice.kind === filter,
  );
  const preferences = '/settings#personal/notifications';
  const count = `${unread.length} unread`;
  return (
    <AppShell
      bare
      title="Notifications"
      back="/home"
      backToLast
      phoneEnd={
        <IconButton
          icon="gear"
          label="Notification preferences"
          onClick={() => router.push(preferences)}
        />
      }
    >
      <div className={styles.page}>
        <header className={styles.head}>
          <div>
            <h1 className={ui.deskOnly}>Notifications</h1>
            <p aria-live="polite">{count}</p>
          </div>
          <Button icon="check" onClick={markAllRead} disabled={!unread.length}>
            Mark all as read
          </Button>
          <LinkButton href={preferences} icon="gear" className={ui.deskOnly}>
            Preferences
          </LinkButton>
        </header>
        <NetworkNotices />
        <Chips
          label="Notifications"
          options={filters}
          value={filter}
          onChange={setFilter}
          className={styles.filters}
        />
        <ul className={styles.list}>
          {rows.map((notice) => {
            const fresh = unread.includes(notice.id);
            return (
              <li key={notice.id} data-new={fresh || undefined}>
                <span className={styles.icon}>
                  <Icon name={notice.icon} size={16} />
                </span>
                <div>
                  <Link href={notice.href} onClick={() => markRead(notice.id)}>
                    {notice.title}
                  </Link>
                  <p>{notice.text}</p>
                  <small>{notice.when}</small>
                </div>
                {fresh ? (
                  <>
                    <span className={cx(styles.new, ui.deskOnly)}>New</span>
                    <IconButton
                      icon="check"
                      size={16}
                      label={`Mark as read: ${notice.title}`}
                      className={ui.deskOnly}
                      onClick={() => markRead(notice.id)}
                    />
                    <span className={cx(styles.dot, ui.phoneOnly)}>
                      <span>New</span>
                    </span>
                  </>
                ) : null}
              </li>
            );
          })}
        </ul>
        {rows.length ? null : <Empty title="Nothing here yet" />}
      </div>
    </AppShell>
  );
}
