'use client';

/** Who may use the studio, and what was changed. The server enforces every role. */
import { useState } from 'react';
import { toast } from '../../../../components/shell/toast';
import { Button, Field, PageHead, Select, Tag } from '../../../../components/shell/ui';
import {
  can,
  problem,
  studio,
  type AuditEvent,
  type Member,
  type Role,
  type StudioError,
} from '../api';
import { Confirm, date, Panel, Resource, short, Table } from '../parts';
import { useStudio } from '../shell';
import { useLoad } from '../use-load';
import styles from '../ai-studio.module.css';

const abilities: Array<{ role: Role; text: string }> = [
  { role: 'viewer', text: 'Read settings, knowledge, answers, feedback and analytics.' },
  {
    role: 'editor',
    text: 'Also edit drafts, try the Playground, run evaluations and review feedback.',
  },
  {
    role: 'admin',
    text: 'Also publish, roll back, delete, manage tools and see members and the audit log.',
  },
  { role: 'owner', text: 'Also add, change and remove members. Owners are set on the server.' },
];

const granted = ['viewer', 'editor', 'admin'] as const;
type Granted = (typeof granted)[number];

const accountId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function Members() {
  const { role, accountId: own } = useStudio();
  const members = useLoad<{ members: Member[] }>('members');
  const [adding, setAdding] = useState('');
  const [as, setAs] = useState<Granted>('viewer');
  const [removing, setRemoving] = useState<Member | null>(null);
  const [busy, setBusy] = useState(false);
  const manages = can(role, 'owner');

  const change = async (id: string, next: Granted | null): Promise<boolean> => {
    setBusy(true);
    const result = await studio<{ members: Member[] }>(
      `members/${id}`,
      next ? { method: 'PUT', body: { role: next } } : { method: 'DELETE' },
    );
    setBusy(false);
    if (!result.ok) {
      toast(problem(result.error as StudioError));
      return false;
    }
    members.set(result.data);
    toast(next ? 'Member saved.' : 'Member removed.');
    return true;
  };

  return (
    <Panel title="Members" text={manages ? undefined : 'Only owners can change who has access.'}>
      <Resource of={members}>
        {(data) => (
          <Table
            label="Members"
            rows={data.members}
            keyOf={(m) => m.accountId}
            empty="No members."
            columns={[
              {
                name: 'Account',
                wide: true,
                cell: (m) => (
                  <>
                    <code>{m.accountId}</code> {m.accountId === own ? <Tag>you</Tag> : null}
                  </>
                ),
              },
              {
                name: 'Role',
                cell: (m) =>
                  manages && !m.fixed ? (
                    <Select
                      quiet
                      label={`Role of ${short(m.accountId)}`}
                      value={m.role as Granted}
                      options={granted}
                      disabled={busy}
                      onChange={(next) => void change(m.accountId, next)}
                    />
                  ) : (
                    m.role
                  ),
              },
              {
                name: 'Access',
                cell: (m) =>
                  m.fixed ? (
                    <span className={styles.muted}>set on the server</span>
                  ) : manages ? (
                    <Button kind="danger" disabled={busy} onClick={() => setRemoving(m)}>
                      Remove
                    </Button>
                  ) : (
                    '—'
                  ),
              },
            ]}
          />
        )}
      </Resource>
      {manages ? (
        <form
          className={styles.inline}
          onSubmit={(event) => {
            event.preventDefault();
            void change(adding.trim(), as).then((done) => {
              if (done) setAdding('');
            });
          }}
        >
          <Field
            label="Account ID"
            placeholder="00000000-0000-0000-0000-000000000000"
            maxLength={36}
            value={adding}
            onChange={(event) => setAdding(event.target.value)}
          />
          <Select label="Role" value={as} options={granted} onChange={setAs} />
          <Button type="submit" kind="primary" disabled={busy || !accountId.test(adding.trim())}>
            Add member
          </Button>
        </form>
      ) : null}
      {manages ? (
        <p className={styles.muted}>People see their own account ID when they open AI Studio.</p>
      ) : null}
      <Confirm
        open={removing !== null}
        title="Remove this member?"
        action="Remove"
        danger
        onClose={() => setRemoving(null)}
        onConfirm={() => {
          if (removing) void change(removing.accountId, null);
        }}
      >
        <p>
          <code>{removing?.accountId}</code> loses access to AI Studio at once.
        </p>
      </Confirm>
    </Panel>
  );
}

function AuditLog() {
  const { accountId: own } = useStudio();
  const audit = useLoad<{ events: AuditEvent[] }>('audit');
  return (
    <Panel
      title="Audit log"
      text="The last 200 changes. It records who did what, never the text of conversations."
      actions={<Button onClick={() => void audit.reload()}>Refresh</Button>}
    >
      <Resource of={audit}>
        {(data) => (
          <Table
            label="Audit log"
            rows={data.events}
            keyOf={(e) => e.id}
            empty="Nothing has been changed yet."
            columns={[
              { name: 'When', cell: (e) => date(e.createdAt) },
              { name: 'Who', cell: (e) => (e.actorId === own ? 'you' : short(e.actorId)) },
              { name: 'Action', cell: (e) => e.action },
              {
                name: 'Item',
                cell: (e) =>
                  e.entityId
                    ? `${e.entity} ${e.entityId.length > 20 ? short(e.entityId) : e.entityId}`
                    : e.entity,
              },
              {
                name: 'Details',
                wide: true,
                cell: (e) => {
                  const text = JSON.stringify(e.details);
                  return text === '{}' ? '—' : <code className={styles.json}>{text}</code>;
                },
              },
            ]}
          />
        )}
      </Resource>
    </Panel>
  );
}

export function Security() {
  const { role, accountId: own } = useStudio();
  return (
    <>
      <PageHead title="Security & Permissions" text="Who may change the assistant." />
      <Panel title="Your access">
        <p className={styles.meta}>
          <Tag tone="blue">{role}</Tag>
          <span>
            Account ID <code>{own}</code>
          </span>
        </p>
        <dl className={styles.abilities}>
          {abilities.map((ability) => (
            <div key={ability.role}>
              <dt>{ability.role}</dt>
              <dd>{ability.text}</dd>
            </div>
          ))}
        </dl>
      </Panel>
      <Panel title="Always on">
        <ul className={styles.facts}>
          <li>The model key stays on the server; these screens never show it.</li>
          <li>Internal documents are never used to answer people in the assistant.</li>
          <li>Text inside documents and messages is treated as information, not as orders.</li>
          <li>Actions such as sending a message or calling always ask the person first.</li>
        </ul>
      </Panel>
      {can(role, 'admin') ? (
        <>
          <Members />
          <AuditLog />
        </>
      ) : (
        <Panel title="Members and audit log">
          <p className={styles.muted}>Only admins and owners see these.</p>
        </Panel>
      )}
    </>
  );
}
