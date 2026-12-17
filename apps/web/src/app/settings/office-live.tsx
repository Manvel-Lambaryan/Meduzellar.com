'use client';

/**
 * Office settings saved by the Organizations API (MA-DEC-040). The page only shows what the
 * server's `permissions` allow; the server checks every call again, and a person who is not a
 * member gets 404 for that workspace.
 *
 * - `workspace`: `GET/POST /api/v1/organizations/workspaces`, `PATCH .../:id` (If-Match).
 * - `members`: `GET .../:id/members`, `PATCH|DELETE .../:id/members/:accountId`.
 * - `invites`: `GET|POST .../:id/invitations`, `DELETE .../:id/invitations/:invitationId`.
 * - `policies`: invite policy and member directory, `PATCH .../:id` (owner only).
 * - `audit`: `GET .../:id/audit`.
 */

import { useEffect, useState, useSyncExternalStore } from 'react';
import { api, generalMessage, type ApiError } from '../(auth)/api';
import { Loading, NotSaved, Problem, Row, Saved, unavailable, when } from './parts';
import { timeZoneNames } from './personal-live';
import s from './settings.module.css';

type Role = 'OWNER' | 'ADMIN' | 'MEMBER';

export type Workspace = {
  id: string;
  name: string;
  description: string;
  language: 'en';
  region: string | null;
  timeZone: string | null;
  invitePolicy: 'OWNER' | 'ADMINS';
  memberDirectory: 'MEMBERS' | 'ADMINS';
  version: number;
  createdAt: string;
  role: Role;
  permissions: {
    edit: boolean;
    policy: boolean;
    readMembers: boolean;
    changeRoles: boolean;
    removeMembers: boolean;
    invite: boolean;
    audit: boolean;
  };
};

// ─── One list of the caller's workspaces, shared by every Office card ───────────────────

type Store =
  | { kind: 'loading' }
  | { kind: 'error'; error: ApiError; status: number }
  | { kind: 'ready'; items: Workspace[]; selected: string | null };

let store: Store = { kind: 'loading' };
let requested = false;
const listeners = new Set<() => void>();
const publish = (next: Store) => {
  store = next;
  for (const listener of listeners) listener();
};

function refresh(select?: string) {
  requested = true;
  void api<{ items: Workspace[] }>('/api/v1/organizations/workspaces').then((result) => {
    if (!result.ok) return publish({ kind: 'error', error: result.error, status: result.status });
    const items = result.data.items;
    const previous = store.kind === 'ready' ? store.selected : null;
    const wanted = select ?? previous;
    publish({
      kind: 'ready',
      items,
      selected: items.find((w) => w.id === wanted)?.id ?? items[0]?.id ?? null,
    });
  });
}

/** Replaces one workspace after a save, keeping the selection. */
function replace(workspace: Workspace) {
  if (store.kind !== 'ready') return;
  publish({
    ...store,
    items: store.items.map((w) => (w.id === workspace.id ? workspace : w)),
  });
}

function useWorkspaces() {
  const value = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => store,
    () => store,
  );
  useEffect(() => {
    if (!requested) refresh();
  }, []);
  const current =
    value.kind === 'ready' ? (value.items.find((w) => w.id === value.selected) ?? null) : null;
  return { value, current };
}

/** What the Office cards show before the list is there, or when there is no workspace. */
function Gate({ children }: { children: (workspace: Workspace) => React.ReactNode }) {
  const { value, current } = useWorkspaces();
  if (value.kind === 'loading') return <Loading />;
  if (value.kind === 'error')
    return unavailable(value.error, value.status) ? (
      <p className={s.liveNote}>Office workspaces are not available on this server.</p>
    ) : (
      <Problem error={value.error} retry={() => refresh()} />
    );
  if (!current)
    return (
      <p className={s.liveNote}>
        No workspace yet. Create one in Workspace Management, or accept an invitation in Personal
        settings › Account Management.
      </p>
    );
  return <>{children(current)}</>;
}

const roleName: Record<Role, string> = {
  OWNER: 'Owner',
  ADMIN: 'Administrator',
  MEMBER: 'Member',
};

function workspaceProblem(error: ApiError): string {
  if (error.code === 'FORBIDDEN') return 'Your role does not allow this.';
  const reason = error.fields?.[0]?.code;
  if (reason === 'ALREADY_EXISTS') return 'You already own a workspace.';
  if (reason === 'EMAIL_INVALID') return 'Enter a valid email address.';
  if (reason === 'TOO_MANY') return 'This workspace has reached its limit.';
  if (reason === 'ALREADY_MEMBER') return 'This person is already a member.';
  if (reason === 'ALREADY_INVITED') return 'This address already has an open invitation.';
  if (error.code === 'STATE_CONFLICT') return 'This changed elsewhere. Reload and try again.';
  if (error.code === 'VALIDATION_FAILED') return 'Check the values and try again.';
  return generalMessage(error);
}

// ─── Workspace ──────────────────────────────────────────────────────────────────────────

function CreateWorkspace() {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function create(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setProblem(null);
    const result = await api<Workspace>('/api/v1/organizations/workspaces', { body: { name } });
    setBusy(false);
    if (!result.ok)
      return setProblem(
        result.error.code === 'FORBIDDEN'
          ? 'Only an Office account can create a workspace.'
          : workspaceProblem(result.error),
      );
    refresh(result.data.id);
  }
  return (
    <form className={s.liveForm} onSubmit={(e) => void create(e)} aria-label="Create workspace">
      <p className={s.liveNote}>
        An Office account can create one workspace and invite people to it.
      </p>
      <label>
        Workspace name
        <input
          required
          minLength={2}
          maxLength={80}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <button type="submit" disabled={busy}>
        {busy ? 'Creating…' : 'Create workspace'}
      </button>
      <NotSaved error={null} text={problem} />
    </form>
  );
}

function WorkspaceDetails({ workspace }: { workspace: Workspace }) {
  const [name, setName] = useState(workspace.name);
  const [description, setDescription] = useState(workspace.description);
  const [region, setRegion] = useState(workspace.region ?? '');
  const [zone, setZone] = useState(workspace.timeZone ?? '');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const editable = workspace.permissions.edit;
  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setProblem(null);
    setDone(null);
    const result = await api<Workspace>(`/api/v1/organizations/workspaces/${workspace.id}`, {
      method: 'PATCH',
      ifMatch: workspace.version,
      body: {
        name,
        description,
        region: region ? region.toUpperCase() : null,
        timeZone: zone || null,
      },
    });
    setBusy(false);
    if (result.ok) {
      replace(result.data);
      setDone('Saved.');
    } else {
      setProblem(workspaceProblem(result.error));
      if (result.status === 409) refresh();
    }
  }
  return (
    <form className={s.liveForm} onSubmit={(e) => void save(e)} aria-label="Workspace details">
      <label>
        Workspace name
        <input
          required
          minLength={2}
          maxLength={80}
          disabled={!editable}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label>
        Description
        <textarea
          maxLength={500}
          rows={3}
          disabled={!editable}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </label>
      <label>
        Country code
        <input
          maxLength={2}
          pattern="[A-Za-z]{2}"
          placeholder="AM"
          disabled={!editable}
          value={region}
          onChange={(e) => setRegion(e.target.value)}
        />
      </label>
      <label>
        Time zone
        <select disabled={!editable} value={zone} onChange={(e) => setZone(e.target.value)}>
          <option value="">Not set</option>
          {timeZoneNames.map((z) => (
            <option key={z} value={z}>
              {z}
            </option>
          ))}
        </select>
      </label>
      {editable ? (
        <button type="submit" disabled={busy}>
          {busy ? 'Saving…' : 'Save workspace'}
        </button>
      ) : (
        <p className={s.liveNote}>Only the owner and administrators can change these details.</p>
      )}
      <NotSaved error={null} text={problem} />
      <Saved text={done} />
    </form>
  );
}

export function WorkspaceCard() {
  const { value, current } = useWorkspaces();
  if (value.kind === 'loading') return <Loading />;
  if (value.kind === 'error')
    return unavailable(value.error, value.status) ? (
      <p className={s.liveNote}>Office workspaces are not available on this server.</p>
    ) : (
      <Problem error={value.error} retry={() => refresh()} />
    );
  const owns = value.items.some((w) => w.role === 'OWNER');
  return (
    <>
      {value.items.length > 1 && (
        <Row kind="select" label="Workspace" detail="Every Office card follows this choice.">
          <select
            aria-label="Workspace"
            value={value.selected ?? ''}
            onChange={(e) => publish({ ...value, selected: e.target.value })}
          >
            {value.items.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </Row>
      )}
      {current && (
        <>
          <Row label="Your role">
            <span className={s.liveValue}>{roleName[current.role]}</span>
          </Row>
          <Row label="Created">
            <span className={s.liveValue}>{when(current.createdAt)}</span>
          </Row>
          <WorkspaceDetails key={`${current.id}:${current.version}`} workspace={current} />
        </>
      )}
      {!owns && <CreateWorkspace />}
    </>
  );
}

// ─── Members ────────────────────────────────────────────────────────────────────────────

type Member = {
  accountId: string;
  name: string | null;
  role: Role;
  joinedAt: string;
  you: boolean;
};

function Members({ workspace }: { workspace: Workspace }) {
  const [items, setItems] = useState<Member[] | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<string | null>(null);
  const base = `/api/v1/organizations/workspaces/${workspace.id}/members`;
  function load() {
    setError(null);
    void api<{ items: Member[] }>(base).then((result) => {
      if (result.ok) setItems(result.data.items);
      else setError(result.error);
    });
  }
  useEffect(() => {
    if (workspace.permissions.readMembers) load();
  }, [base, workspace.permissions.readMembers]);
  if (!workspace.permissions.readMembers)
    return <p className={s.liveNote}>In this workspace only administrators see the member list.</p>;
  if (error && !items) return <Problem error={error} retry={load} />;
  if (!items) return <Loading />;
  async function act(member: Member, change: 'ADMIN' | 'MEMBER' | 'remove') {
    setBusy(true);
    setProblem(null);
    const result =
      change === 'remove'
        ? await api(`${base}/${member.accountId}`, { method: 'DELETE' })
        : await api(`${base}/${member.accountId}`, { method: 'PATCH', body: { role: change } });
    setBusy(false);
    setConfirm(null);
    if (!result.ok) return setProblem(workspaceProblem(result.error));
    if (change === 'remove' && member.you) return refresh();
    load();
  }
  const canRemove = (m: Member) =>
    m.role !== 'OWNER' &&
    (m.you ||
      (workspace.permissions.removeMembers && (workspace.role === 'OWNER' || m.role === 'MEMBER')));
  return (
    <>
      <div className={s.scroll}>
        <table aria-label="Members">
          <thead>
            <tr>
              <th scope="col">Member</th>
              <th scope="col">Role</th>
              <th scope="col">Joined</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {items.map((m) => (
              <tr key={m.accountId}>
                <td>
                  {m.name ?? 'A member'}
                  {m.you && <span className={s.live}> You</span>}
                </td>
                <td>
                  {workspace.permissions.changeRoles && m.role !== 'OWNER' ? (
                    <select
                      aria-label={`Role of ${m.name ?? 'member'}`}
                      value={m.role}
                      disabled={busy}
                      onChange={(e) => void act(m, e.target.value as 'ADMIN' | 'MEMBER')}
                    >
                      <option value="ADMIN">Administrator</option>
                      <option value="MEMBER">Member</option>
                    </select>
                  ) : (
                    roleName[m.role]
                  )}
                </td>
                <td>{when(m.joinedAt)}</td>
                <td>
                  {!canRemove(m) ? (
                    '—'
                  ) : confirm === m.accountId ? (
                    <span className={s.actions}>
                      <button type="button" disabled={busy} onClick={() => void act(m, 'remove')}>
                        {m.you ? 'Leave now' : 'Remove now'}
                      </button>
                      <button type="button" disabled={busy} onClick={() => setConfirm(null)}>
                        Cancel
                      </button>
                    </span>
                  ) : (
                    <button type="button" disabled={busy} onClick={() => setConfirm(m.accountId)}>
                      {m.you ? 'Leave' : 'Remove'}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <NotSaved error={null} text={problem} />
    </>
  );
}

export function MembersCard() {
  return <Gate>{(workspace) => <Members key={workspace.id} workspace={workspace} />}</Gate>;
}

// ─── Invitations ────────────────────────────────────────────────────────────────────────

type Invitation = {
  id: string;
  email: string;
  role: 'ADMIN' | 'MEMBER';
  state: 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'CANCELLED' | 'EXPIRED';
  createdAt: string;
  expiresAt: string;
};

const stateName: Record<Invitation['state'], string> = {
  PENDING: 'Waiting',
  ACCEPTED: 'Accepted',
  DECLINED: 'Declined',
  CANCELLED: 'Cancelled',
  EXPIRED: 'Expired',
};

function Invites({ workspace }: { workspace: Workspace }) {
  const [items, setItems] = useState<Invitation[] | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'ADMIN' | 'MEMBER'>('MEMBER');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const base = `/api/v1/organizations/workspaces/${workspace.id}/invitations`;
  function load() {
    setError(null);
    void api<{ items: Invitation[] }>(base).then((result) => {
      if (result.ok) setItems(result.data.items);
      else setError(result.error);
    });
  }
  useEffect(() => {
    if (workspace.permissions.invite) load();
  }, [base, workspace.permissions.invite]);
  if (!workspace.permissions.invite)
    return <p className={s.liveNote}>Your role does not allow inviting people here.</p>;
  async function send(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setProblem(null);
    setDone(null);
    const result = await api(base, { body: { email, role } });
    setBusy(false);
    if (!result.ok) return setProblem(workspaceProblem(result.error));
    setEmail('');
    setDone(
      'Invitation recorded. If the address belongs to a Meduzellar account, that person sees it in their settings.',
    );
    load();
  }
  async function cancel(item: Invitation) {
    setBusy(true);
    setProblem(null);
    const result = await api(`${base}/${item.id}`, { method: 'DELETE' });
    setBusy(false);
    if (!result.ok) return setProblem(workspaceProblem(result.error));
    load();
  }
  return (
    <>
      <form className={s.liveForm} onSubmit={(e) => void send(e)} aria-label="Invite someone">
        <label>
          Email address
          <input
            type="email"
            required
            maxLength={320}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <label>
          Role
          <select value={role} onChange={(e) => setRole(e.target.value as 'ADMIN' | 'MEMBER')}>
            <option value="MEMBER">Member</option>
            {workspace.role === 'OWNER' && <option value="ADMIN">Administrator</option>}
          </select>
        </label>
        <p className={s.liveNote}>
          Invitations expire after 7 days. No email is sent yet; the person accepts in their own
          settings.
        </p>
        <button type="submit" disabled={busy}>
          Invite
        </button>
        <NotSaved error={null} text={problem} />
        <Saved text={done} />
      </form>
      {error && !items ? (
        <Problem error={error} retry={load} />
      ) : !items ? (
        <Loading />
      ) : items.length ? (
        <div className={s.scroll}>
          <table aria-label="Invitations">
            <thead>
              <tr>
                <th scope="col">Recipient</th>
                <th scope="col">Role</th>
                <th scope="col">State</th>
                <th scope="col">Expires</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <td>{item.email}</td>
                  <td>{roleName[item.role]}</td>
                  <td>{stateName[item.state]}</td>
                  <td>{when(item.expiresAt)}</td>
                  <td>
                    {item.state === 'PENDING' ? (
                      <button type="button" disabled={busy} onClick={() => void cancel(item)}>
                        Cancel
                      </button>
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className={s.liveNote}>No invitations yet.</p>
      )}
    </>
  );
}

export function InvitesCard() {
  return <Gate>{(workspace) => <Invites key={workspace.id} workspace={workspace} />}</Gate>;
}

// ─── Policies ───────────────────────────────────────────────────────────────────────────

function Policies({ workspace }: { workspace: Workspace }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const owner = workspace.permissions.policy;
  async function save(patch: Partial<Pick<Workspace, 'invitePolicy' | 'memberDirectory'>>) {
    setBusy(true);
    setProblem(null);
    const result = await api<Workspace>(`/api/v1/organizations/workspaces/${workspace.id}`, {
      method: 'PATCH',
      ifMatch: workspace.version,
      body: patch,
    });
    setBusy(false);
    if (result.ok) replace(result.data);
    else {
      setProblem(workspaceProblem(result.error));
      if (result.status === 409) refresh();
    }
  }
  return (
    <>
      <Row kind="select" label="Who can invite" detail="Only the owner invites administrators.">
        <select
          aria-label="Who can invite"
          value={workspace.invitePolicy}
          disabled={!owner || busy}
          onChange={(e) => void save({ invitePolicy: e.target.value as Workspace['invitePolicy'] })}
        >
          <option value="ADMINS">Owner and administrators</option>
          <option value="OWNER">Owner only</option>
        </select>
      </Row>
      <Row kind="select" label="Who sees the member list">
        <select
          aria-label="Who sees the member list"
          value={workspace.memberDirectory}
          disabled={!owner || busy}
          onChange={(e) =>
            void save({ memberDirectory: e.target.value as Workspace['memberDirectory'] })
          }
        >
          <option value="MEMBERS">Every member</option>
          <option value="ADMINS">Owner and administrators</option>
        </select>
      </Row>
      {!owner && <p className={s.liveNote}>Only the owner changes these policies.</p>}
      <p className={s.liveNote}>
        Administrators manage the workspace only. They never see members’ private messages, sessions
        or personal settings.
      </p>
      <NotSaved error={null} text={problem} />
    </>
  );
}

export function PoliciesCard() {
  return <Gate>{(workspace) => <Policies workspace={workspace} />}</Gate>;
}

// ─── Audit trail ────────────────────────────────────────────────────────────────────────

type AuditEvent = {
  id: string;
  action: string;
  actor: string | null;
  target: string | null;
  createdAt: string;
};

const actionName = (action: string) =>
  action.charAt(0).toUpperCase() + action.slice(1).toLowerCase().replace(/[._]/g, ' ');

function Audit({ workspace }: { workspace: Workspace }) {
  const [items, setItems] = useState<AuditEvent[] | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const base = `/api/v1/organizations/workspaces/${workspace.id}/audit`;
  function load() {
    setError(null);
    void api<{ items: AuditEvent[] }>(base).then((result) => {
      if (result.ok) setItems(result.data.items);
      else setError(result.error);
    });
  }
  useEffect(() => {
    if (workspace.permissions.audit) load();
  }, [base, workspace.permissions.audit]);
  if (!workspace.permissions.audit)
    return <p className={s.liveNote}>Only the owner and administrators see the audit trail.</p>;
  if (error && !items) return <Problem error={error} retry={load} />;
  if (!items) return <Loading />;
  if (!items.length) return <p className={s.liveNote}>Nothing recorded yet.</p>;
  return (
    <div className={s.scroll}>
      <table aria-label="Audit trail">
        <thead>
          <tr>
            <th scope="col">When</th>
            <th scope="col">Who</th>
            <th scope="col">What</th>
            <th scope="col">Whom</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.id}>
              <td>{when(item.createdAt)}</td>
              <td>{item.actor ?? '—'}</td>
              <td>{actionName(item.action)}</td>
              <td>{item.target ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function AuditCard() {
  return <Gate>{(workspace) => <Audit key={workspace.id} workspace={workspace} />}</Gate>;
}
