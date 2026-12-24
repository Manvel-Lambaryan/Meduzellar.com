'use client';

/**
 * The Organization screen of Personal settings. With the Organizations service, its real member
 * list (and the invitation form on the Office screen); otherwise the sample organization.
 */
import { useState, type FormEvent } from 'react';
import { Avatar, BottomBar, Button, Dialog, Field, Select, Tag } from '../../components/shell/ui';
import { toast } from '../../components/shell/toast';
import { initialsFor, invite, organization, type Role } from '../../demo/organization';
import { MembersCard, type Workspace } from './office-live';
import { PanelHead } from './panel';
import { Loading, Problem } from './parts';
import { useSource, type Account } from './source';
import s from './settings.module.css';

const inviteRoles: Role[] = ['Member', 'Recruiter', 'Admin'];

export function InviteDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('Member');
  const [problem, setProblem] = useState<string | null>(null);
  const close = () => {
    setEmail('');
    setRole('Member');
    setProblem(null);
    onClose();
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setProblem('Enter a valid email address.');
    invite(email.trim(), role);
    close();
    toast('Invitation added to this preview. Nothing was sent.');
  };
  return (
    <Dialog open={open} onClose={close} title="Invite member">
      <form className={s.dialogForm} onSubmit={submit} noValidate>
        <Field
          label="Email"
          type="email"
          autoComplete="off"
          error={problem}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <Select label="Role" value={role} options={inviteRoles} onChange={setRole} />
        <Button type="submit" kind="primary" size="lg">
          Send invitation
        </Button>
      </form>
    </Dialog>
  );
}

function Head({ name, onInvite }: { name: string; onInvite: () => void }) {
  return (
    <PanelHead title="Organization" text={`${name} members and their roles.`}>
      <div className={s.headActions}>
        <a href="#office/profile">All organization settings</a>
        <Button size="lg" icon="plus" onClick={onInvite}>
          Invite member
        </Button>
      </div>
    </PanelHead>
  );
}

const phoneExtras = (onInvite: () => void) => (
  <>
    <p className={s.phoneLink}>
      <a href="#office/profile">All organization settings</a>
    </p>
    <BottomBar>
      <Button size="lg" icon="plus" onClick={onInvite}>
        Invite member
      </Button>
    </BottomBar>
  </>
);

function SampleOrganization() {
  const org = organization.use();
  const [inviting, setInviting] = useState(false);
  const open = () => setInviting(true);
  return (
    <>
      <Head name={org.name} onInvite={open} />
      <table className={s.members}>
        <thead>
          <tr>
            <th scope="col">Member</th>
            <th scope="col">Role</th>
            <th scope="col">Status</th>
            <th scope="col">Last active</th>
          </tr>
        </thead>
        <tbody>
          {org.members.map((member) => (
            <tr key={member.id}>
              <td>
                <div className={s.person}>
                  <Avatar
                    face={{ initials: initialsFor(member.name), tone: member.tone }}
                    size={32}
                  />
                  <span>
                    <strong>{member.name}</strong>
                    <span>{member.email}</span>
                    <span className={s.phoneOnly}>{member.role}</span>
                  </span>
                </div>
              </td>
              <td>{member.role}</td>
              <td>
                <Tag tone={member.status === 'Active' ? 'ok' : 'warn'} className={s.memberState}>
                  {member.status}
                </Tag>
              </td>
              <td data-empty={member.lastActive ? undefined : ''}>{member.lastActive || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className={s.footNote}>Roles and invitations are illustrative in this concept.</p>
      {phoneExtras(open)}
      <InviteDialog open={inviting} onClose={() => setInviting(false)} />
    </>
  );
}

function LiveOrganization() {
  const list = useSource<{ items: Workspace[] }>('/api/v1/organizations/workspaces');
  if (list.state.kind === 'loading') return <Loading />;
  const workspace = list.state.kind === 'live' ? list.state.data.items[0] : undefined;
  const invitePage = () => {
    window.location.hash = 'office/members';
  };
  return (
    <>
      {workspace ? (
        <>
          <Head name={workspace.name} onInvite={invitePage} />
          <div className={s.cards}>
            <MembersCard />
          </div>
          {phoneExtras(invitePage)}
        </>
      ) : (
        <>
          <PanelHead title="Organization" text="Members and their roles." />
          {list.state.kind === 'error' ? (
            <Problem error={list.state.error} status={list.state.status} retry={list.reload} />
          ) : list.state.kind === 'sample' ? (
            <p className={s.partNote}>Office workspaces are not available on this server.</p>
          ) : (
            <p className={s.partNote}>
              No workspace yet. <a href="#office/workspace">Create one</a>, or accept an invitation
              under Account.
            </p>
          )}
        </>
      )}
    </>
  );
}

export function Organization({ account }: { account: Account }) {
  return account.kind === 'live' ? <LiveOrganization /> : <SampleOrganization />;
}
