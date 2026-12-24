'use client';

/**
 * Administration (PDF 12.8). No account has an administrator role yet, so a signed-in account
 * sees the restricted page; the preview account sees the queue with sample data. Nothing links
 * here, and no decision reaches a real review.
 */
import { useState } from 'react';
import { AppShell } from '../../../components/shell/app-shell';
import { BarChart } from '../../../components/shell/bar-chart';
import { Icon } from '../../../components/shell/icons';
import { Stats } from '../../../components/shell/stats';
import { SystemState } from '../../../components/shell/system-state';
import { Button, Dialog, Tag, cx, ui } from '../../../components/shell/ui';
import { toast } from '../../../components/shell/toast';
import {
  admin,
  auditBaseline,
  decide,
  moderationActivity,
  type QueueItem,
} from '../../../demo/admin';
import { useSource } from '../../settings/source';
import styles from './admin.module.css';

function Administration() {
  const { queue, decisions } = admin.use();
  const [rejecting, setRejecting] = useState<QueueItem | null>(null);
  const reports = queue.filter((item) => item.type === 'Report').length;
  const verifications = queue.filter((item) => item.type === 'Seller verification').length;
  const audit =
    decisions === 0
      ? 'no decisions in this session.'
      : `${decisions} decision${decisions === 1 ? '' : 's'} in this session.`;
  const restricted = (
    <Tag tone="warn" className={styles.restricted}>
      <Icon name="shield" size={14} />
      Restricted
    </Tag>
  );
  return (
    <AppShell title="Administration" back="/home" backToLast bare>
      <div className={styles.page}>
        <header className={styles.head}>
          <div className={cx(styles.badgePhone, ui.phoneOnly)}>{restricted}</div>
          <div>
            <h1 className={ui.deskOnly}>Administration</h1>
            <p>
              Verification, moderation and audit. Every action here would require your role, a
              second factor and an audit entry.
            </p>
          </div>
          <div className={ui.deskOnly}>{restricted}</div>
        </header>
        <Stats
          label="Moderation in figures"
          items={[
            {
              name: 'Awaiting review',
              value: queue.length,
              note: 'in the queue',
              short: 'Awaiting review',
            },
            { name: 'Reports', value: reports, note: 'open', short: 'Reports open' },
            {
              name: 'Verifications',
              value: verifications,
              note: 'open',
              short: 'Verifications open',
            },
            {
              name: 'Audit entries today',
              value: auditBaseline + decisions,
              note: 'demo data',
              short: 'Audit entries today, demo',
            },
          ]}
        />
        <div className={styles.columns}>
          <section aria-labelledby="queue">
            <div className={styles.sectionHead}>
              <h2 id="queue">Queue</h2>
              <Tag className={styles.demo}>Demo data</Tag>
            </div>
            {queue.length ? (
              <table className={styles.queue}>
                <thead>
                  <tr>
                    <th scope="col">Type</th>
                    <th scope="col">Item</th>
                    <th scope="col">Waiting</th>
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {queue.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <Tag className={styles.type}>{item.type}</Tag>
                      </td>
                      <td>{item.title}</td>
                      <td>Waiting {item.waiting}</td>
                      <td>
                        <Button
                          aria-label={`Approve ${item.title}`}
                          onClick={() => {
                            decide(item.id);
                            toast('Approved in this preview. Nothing else changed.');
                          }}
                        >
                          Approve
                        </Button>
                        <Button
                          kind="danger"
                          aria-label={`Reject ${item.title}`}
                          onClick={() => setRejecting(item)}
                        >
                          Reject
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className={styles.empty}>Nothing is waiting for review.</p>
            )}
            <p className={styles.audit} role="status">
              Audit note: {audit}
            </p>
          </section>
          <section aria-labelledby="activity">
            <h2 id="activity">
              <span className={ui.deskOnly}>Activity</span>
              <span className={ui.phoneOnly}>Activity this week</span>
            </h2>
            <BarChart
              className={styles.chart}
              data={moderationActivity}
              max={15}
              step={5}
              title="Activity this week"
              unit="entries"
              desk={{ left: 28, right: 0, top: 8, height: 150, bottom: 24, bar: 24 }}
              phone={{ left: 35, right: 24, top: 29, height: 129, bottom: 29, bar: 20 }}
            />
          </section>
        </div>
      </div>
      <Dialog
        open={rejecting !== null}
        onClose={() => setRejecting(null)}
        title={`Reject ${rejecting?.title ?? 'item'}?`}
        footer={
          <>
            <Button size="md" onClick={() => setRejecting(null)}>
              Cancel
            </Button>
            <Button
              size="md"
              kind="danger"
              onClick={() => {
                if (rejecting) decide(rejecting.id);
                setRejecting(null);
                toast('Rejected in this preview. Nothing else changed.');
              }}
            >
              Reject
            </Button>
          </>
        }
      >
        <p>This preview records the decision only here.</p>
      </Dialog>
    </AppShell>
  );
}

export function AdministrationPage() {
  const { state } = useSource('/api/v1/auth/account');
  if (state.kind === 'loading') return null;
  if (state.kind === 'sample') return <Administration />;
  return <SystemState kind="restricted" />;
}
