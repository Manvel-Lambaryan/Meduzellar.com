'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Icon, type IconName } from '../../../components/shell/icons';
import { Chips, Empty, cx, ui } from '../../../components/shell/ui';
import { jobById } from '../../../demo/jobs';
import { network, savable, toggleSaved, type SavedKind } from '../../../demo/network';
import { NetworkFrame } from './frame';
import styles from './network.module.css';

const kinds = ['All', 'Posts', 'Jobs', 'People', 'Projects'] as const;
const icons: Record<SavedKind, IconName> = {
  Posts: 'comment',
  Jobs: 'briefcase',
  People: 'person',
  Projects: 'branch',
};

function describe(id: string) {
  if (!id.startsWith('job:')) return savable[id];
  const job = jobById(id.slice(4));
  return job
    ? {
        kind: 'Jobs' as const,
        title: job.title,
        text: `${job.company.name}, ${job.place}, ${job.mode.toLowerCase()}`,
        href: `/jobs/${job.id}`,
      }
    : undefined;
}

export function Saved() {
  const { saved } = network.use();
  const [kind, setKind] = useState<(typeof kinds)[number]>('All');
  const rows = saved.flatMap(({ id, date }) => {
    const item = describe(id);
    return item && (kind === 'All' || item.kind === kind) ? [{ id, date, ...item }] : [];
  });
  return (
    <NetworkFrame tab="saved" title="Saved" back="/network">
      <div className={styles.narrow}>
        <header className={cx(styles.title, ui.deskOnly)}>
          <h1>Saved</h1>
          <p>Only you can see what you save.</p>
        </header>
        <Chips
          label="Saved items"
          options={kinds}
          value={kind}
          onChange={setKind}
          className={styles.savedChips}
        />
        <p className={cx(styles.phoneNote, styles.savedNote, ui.phoneOnly)}>
          Only you can see what you save.
        </p>
        <ul className={styles.savedList}>
          {rows.map((row) => (
            <li key={row.id}>
              <span className={styles.savedTile}>
                <Icon name={icons[row.kind]} size={16} />
              </span>
              <div>
                <Link href={row.href}>{row.title}</Link>
                <p>{row.text}</p>
                <small className={ui.phoneOnly}>Saved {row.date}</small>
              </div>
              <small className={ui.deskOnly}>Saved {row.date}</small>
              <button
                type="button"
                className={styles.unsave}
                aria-label={`Remove ${row.title} from Saved`}
                aria-pressed="true"
                onClick={() => toggleSaved(row.id)}
              >
                <Icon name="bookmark" size={16} />
              </button>
            </li>
          ))}
        </ul>
        {rows.length ? null : (
          <Empty title="Nothing saved here" text="Use Save on a post, job, person or project." />
        )}
        <p className={styles.wishlist}>
          <Icon name="heart" size={16} className={ui.deskOnly} />
          Products you saved are in your <Link href="/marketplace">Wishlist</Link>
          <span>.</span>
        </p>
      </div>
    </NetworkFrame>
  );
}
