'use client';

/** Account: the workspaces a person belongs to, their data, and closing the account. */
import { useState } from 'react';
import { useMe } from '../../components/shell/account';
import { Icon } from '../../components/shell/icons';
import { Avatar, Button, Dialog, Field } from '../../components/shell/ui';
import { toast } from '../../components/shell/toast';
import { memberships, organization, type Role } from '../../demo/organization';
import { settingsStore } from '../../demo/settings';
import { AccountCard } from './live';
import { PanelHead, Part } from './panel';
import { InvitationsCard, StorageCard } from './personal-live';
import { useSource, type Account } from './source';
import type { Workspace } from './office-live';
import s from './settings.module.css';

const roleLine: Record<Role, string> = {
  Owner: 'Organization, you are the owner',
  Admin: 'Organization, you are an admin',
  Recruiter: 'Organization, you recruit here',
  Member: 'Organization, you are a member',
};

type Row = {
  id: string;
  name: string;
  line: string;
  initials: string;
  tone: string;
  current: boolean;
};

function Workspaces({ rows, overview }: { rows: Row[]; overview: string | null }) {
  return (
    <section className={s.block} aria-labelledby="account-workspaces">
      <h2 id="account-workspaces">Workspace</h2>
      <ul className={s.list}>
        {rows.map((row) => (
          <li key={row.id} className={s.workspace}>
            <Avatar
              face={{ initials: row.initials, tone: row.tone }}
              size={36}
              square
              className={s.workspaceAvatar}
            />
            <div>
              <strong>{row.name}</strong>
              <p>{row.line}</p>
            </div>
            {row.current && (
              <span className={s.current}>
                <Icon name="check" size={16} />
                Current
              </span>
            )}
          </li>
        ))}
      </ul>
      <p className={s.links}>
        <a href="#office/workspaces">Manage workspaces</a>
        {overview && <a href="#office/overview">{overview} overview</a>}
      </p>
    </section>
  );
}

function SampleWorkspaces({ name, initials }: { name: string; initials: string }) {
  const org = organization.use();
  const rows: Row[] = [
    {
      id: 'personal',
      name,
      line: 'Personal',
      initials,
      tone: 'blue',
      current: org.current === 'personal',
    },
    ...[...memberships, ...org.created].map((item) => ({
      id: item.id,
      name: item.id === 'kestrel' ? org.name : item.name,
      line: roleLine[item.role],
      initials: item.initials,
      tone: item.tone,
      current: org.current === item.id,
    })),
  ];
  return <Workspaces rows={rows} overview={org.name} />;
}

function LiveWorkspaces({ name, initials }: { name: string; initials: string }) {
  const list = useSource<{ items: Workspace[] }>('/api/v1/organizations/workspaces');
  const items = list.state.kind === 'live' ? list.state.data.items : [];
  const rows: Row[] = [
    { id: 'personal', name, line: 'Personal', initials, tone: 'blue', current: true },
    ...items.map((item) => ({
      id: item.id,
      name: item.name,
      line: roleLine[item.role === 'OWNER' ? 'Owner' : item.role === 'ADMIN' ? 'Admin' : 'Member'],
      initials: item.name.slice(0, 2).toUpperCase(),
      tone: 'kestrel',
      current: false,
    })),
  ];
  return <Workspaces rows={rows} overview={items[0]?.name ?? null} />;
}

/** The last step before closing the account. Nothing is changed in this version. */
function CloseDialog({
  kind,
  live,
  onClose,
}: {
  kind: 'deactivate' | 'delete' | null;
  live: boolean;
  onClose: () => void;
}) {
  const [typed, setTyped] = useState('');
  const close = () => {
    setTyped('');
    onClose();
  };
  const remove = kind === 'delete';
  const confirm = () => {
    close();
    if (live)
      return toast(
        remove ? 'Account deletion isn’t available yet.' : 'Deactivation isn’t available yet.',
      );
    if (!remove) settingsStore.set({ deactivated: true });
    toast(
      remove
        ? 'This preview does not delete anything.'
        : 'Deactivated in this preview. Nothing changed.',
    );
  };
  return (
    <Dialog
      open={kind !== null}
      onClose={close}
      title={remove ? 'Delete account' : 'Deactivate account'}
      footer={
        <>
          <Button size="md" onClick={close}>
            Cancel
          </Button>
          <Button size="md" kind="danger" disabled={remove && typed !== 'DELETE'} onClick={confirm}>
            {remove ? 'Delete my account' : 'Deactivate'}
          </Button>
        </>
      }
    >
      <p>
        {remove
          ? 'This removes your account for good and cannot be undone.'
          : 'Your profile and shop are hidden until you sign in again.'}
      </p>
      {remove && (
        <Field
          label="Type DELETE to confirm"
          autoComplete="off"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
        />
      )}
    </Dialog>
  );
}

export function AccountPanel({ account }: { account: Account }) {
  const me = useMe();
  const settings = settingsStore.use();
  const [closing, setClosing] = useState<'deactivate' | 'delete' | null>(null);
  const live = account.kind === 'live';
  const name = me === 'loading' ? '' : (me.name ?? 'Your account');
  const initials = me === 'loading' ? '' : me.initials;
  const requested = !live && settings.exportRequested;

  const exportData = () => {
    if (live) return toast('Data export isn’t available yet.');
    settingsStore.set({ exportRequested: true });
    toast('Export requested in this preview. No file will be sent.');
  };

  return (
    <>
      <PanelHead title="Account" text="Your workspaces, your data and account closure." />
      {live ? (
        <LiveWorkspaces name={name} initials={initials} />
      ) : (
        <SampleWorkspaces name={name} initials={initials} />
      )}
      <section className={s.data} aria-labelledby="account-data">
        <div>
          <h2 id="account-data">Your data</h2>
          <p>A copy of your profile, posts, messages and orders.</p>
        </div>
        <Button size="lg" icon="download" disabled={requested} onClick={exportData}>
          {requested ? 'Export requested' : 'Request export'}
        </Button>
      </section>
      <div className={s.closure}>
        <div>
          <div>
            <h2>Deactivate account</h2>
            <p>Hides your profile and shop until you sign in again.</p>
          </div>
          <Button size="lg" kind="danger" onClick={() => setClosing('deactivate')}>
            Deactivate
          </Button>
        </div>
        <div>
          <div>
            <h2>Delete account</h2>
            <p>Removes your account for good. This cannot be undone.</p>
          </div>
          <Button size="lg" kind="danger" onClick={() => setClosing('delete')}>
            Delete account…
          </Button>
        </div>
      </div>
      <CloseDialog kind={closing} live={live} onClose={() => setClosing(null)} />
      {live && (
        <>
          <Part title="Account overview" className={s.cards}>
            <AccountCard />
          </Part>
          <Part title="Workspace invitations" className={s.cards}>
            <InvitationsCard />
          </Part>
          <Part title="Storage" className={s.cards}>
            <StorageCard />
          </Part>
        </>
      )}
    </>
  );
}
