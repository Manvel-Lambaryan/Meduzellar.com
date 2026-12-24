'use client';

/** Published releases of the configuration: compare any two, or bring an earlier one back. */
import { useState } from 'react';
import { toast } from '../../../../components/shell/toast';
import { Button, Dialog, PageHead, Select, Tag } from '../../../../components/shell/ui';
import {
  can,
  problem,
  studio,
  type Change,
  type ReleaseConfig,
  type ReleaseSummary,
  type StudioError,
} from '../api';
import { useDraft } from '../draft';
import { restored, shown } from '../format';
import { Confirm, date, Panel, Resource, short, Table } from '../parts';
import { useStudio } from '../shell';
import { useLoad } from '../use-load';
import styles from '../ai-studio.module.css';

function Comparison({ from, to }: { from: string; to: string }) {
  const result = useLoad<{ changes: Change[] }>(`releases/compare?from=${from}&to=${to}`);
  return (
    <Resource of={result}>
      {(data) => (
        <Table
          label="Differences"
          rows={data.changes}
          keyOf={(change) => change.path}
          empty="No differences."
          columns={[
            {
              name: 'Setting',
              cell: (change) => (
                <>
                  {change.label}
                  <span className={styles.path}>{change.path.split('.')[0]}</span>
                </>
              ),
            },
            {
              name: 'Before',
              wide: true,
              cell: (change) => <span className={styles.value}>{shown(change.before)}</span>,
            },
            {
              name: 'After',
              wide: true,
              cell: (change) => <span className={styles.value}>{shown(change.after)}</span>,
            },
          ]}
        />
      )}
    </Resource>
  );
}

function ReleaseView({ number, onClose }: { number: number; onClose: () => void }) {
  const release = useLoad<{ number: number; config: ReleaseConfig }>(`releases/${number}`);
  return (
    <Dialog open onClose={onClose} title={number ? `Release ${number}` : 'Built-in settings'} wide>
      <Resource of={release}>
        {(data) => <pre className={styles.code}>{JSON.stringify(data.config, null, 2)}</pre>}
      </Resource>
    </Dialog>
  );
}

export function Versions() {
  const { role, accountId } = useStudio();
  const draft = useDraft();
  const releases = useLoad<{ live: number; releases: ReleaseSummary[] }>('releases');
  const [from, setFrom] = useState<string | null>(null);
  const [to, setTo] = useState('draft');
  const [viewing, setViewing] = useState<number | null>(null);
  const [restoring, setRestoring] = useState<number | null>(null);

  const rollback = async (number: number, note: string) => {
    const result = await studio<{ release: number }>(`releases/${number}/rollback`, {
      body: { note },
    });
    if (!result.ok) return toast(problem(result.error as StudioError));
    toast(`Published as release ${result.data.release}.`);
    await Promise.all([releases.reload(), draft.state.reload()]);
  };

  return (
    <>
      <PageHead
        title="Version History"
        text="Every publication of identity, instructions, behavior and model settings. Knowledge articles and approved answers keep their own versions on their pages."
      />
      <Resource of={releases}>
        {(data) => {
          const all = [
            ...data.releases,
            {
              number: 0,
              note: 'Built-in settings',
              restoredFrom: null,
              createdBy: '',
              createdAt: '',
            },
          ];
          const options = [
            { id: 'draft', label: 'Draft' },
            ...all.map((r) => ({
              id: String(r.number),
              label: r.number
                ? `Release ${r.number}${r.number === data.live ? ' (live)' : ''}`
                : `Built-in settings${data.live === 0 ? ' (live)' : ''}`,
            })),
          ];
          const compared = from ?? String(data.live);
          return (
            <>
              <Panel title="Releases">
                <Table
                  label="Releases"
                  rows={all}
                  keyOf={(r) => String(r.number)}
                  empty="Nothing published yet."
                  columns={[
                    {
                      name: 'Release',
                      cell: (r) => (
                        <>
                          {r.number || '—'}{' '}
                          {r.number === data.live ? <Tag tone="ok">live</Tag> : null}
                        </>
                      ),
                    },
                    {
                      name: 'Note',
                      wide: true,
                      cell: (r) =>
                        [r.note, restored(r.restoredFrom)].filter(Boolean).join(' · ') || '—',
                    },
                    {
                      name: 'Published',
                      cell: (r) =>
                        r.number
                          ? `${date(r.createdAt)} by ${r.createdBy === accountId ? 'you' : short(r.createdBy)}`
                          : '—',
                    },
                    {
                      name: 'Actions',
                      cell: (r) => (
                        <span className={styles.actions}>
                          <Button onClick={() => setViewing(r.number)}>View</Button>
                          {can(role, 'admin') && r.number !== data.live ? (
                            <Button onClick={() => setRestoring(r.number)}>Roll back</Button>
                          ) : null}
                        </span>
                      ),
                    },
                  ]}
                />
              </Panel>
              <Panel title="Compare">
                <div className={styles.filters}>
                  <Select label="From" value={compared} options={options} onChange={setFrom} />
                  <Select label="To" value={to} options={options} onChange={setTo} />
                </div>
                <Comparison key={`${compared}-${to}-${data.live}`} from={compared} to={to} />
              </Panel>
            </>
          );
        }}
      </Resource>
      {viewing !== null ? <ReleaseView number={viewing} onClose={() => setViewing(null)} /> : null}
      <Confirm
        open={restoring !== null}
        title={
          restoring ? `Roll back to release ${restoring}?` : 'Roll back to the built-in settings?'
        }
        action="Roll back"
        note
        onClose={() => setRestoring(null)}
        onConfirm={(note) => {
          if (restoring !== null) void rollback(restoring, note);
        }}
      >
        <p>
          Its settings are published again as a new release and everyone gets them from the next
          message. Nothing is deleted.
        </p>
      </Confirm>
    </>
  );
}
