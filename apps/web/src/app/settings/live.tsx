'use client';

/**
 * Settings cards backed by APIs that already exist. Everything else on /settings is a preview.
 *
 * - `account`: `GET /api/v1/auth/account` and `GET /api/v1/auth/account/profile` (read only).
 *   Email address and phone number are never sent to the browser here, only their states.
 * - `activity`: `GET /api/v1/messenger/profile` and `PATCH /api/v1/messenger/settings`
 *   (MA-DEC-037 privacy settings, the same ones the chat's own dialog changes).
 * - `sessions`: `GET /api/v1/auth/sessions` and `DELETE /api/v1/auth/sessions/:id`. The server
 *   only lists and revokes the caller's own sessions; this sign-in is never offered.
 *
 * The session stays in the HttpOnly cookie; nothing here is stored in the browser.
 * Personal cards added by MA-DEC-039 are in ./personal-live.tsx, Office cards (MA-DEC-040) in
 * ./office-live.tsx.
 */

import { useCallback, useEffect, useState } from 'react';
import { api, generalMessage, type AccountStatus, type ApiError } from '../(auth)/api';
import type { PrivacySettings, ProfileView } from '../chat/live/api';
import { Icon } from '../chat/icons';
import type { LiveKind } from './catalog';
import { AuditCard, InvitesCard, MembersCard, PoliciesCard, WorkspaceCard } from './office-live';
import { Loading, Problem, Row, when } from './parts';
import {
  BlockedCard,
  ContactCard,
  InvitationsCard,
  RegionCard,
  SecurityCard,
  StorageCard,
  SupportCard,
} from './personal-live';
import s from './settings.module.css';

type OwnProfile = {
  displayName: string | null;
  accountType: 'PERSONAL' | 'ORGANIZATION' | null;
};

type SessionItem = {
  sessionId: string;
  createdAt: string;
  lastUsedAt: string | null;
  device: string | null;
  current: boolean;
};

function AccountCard() {
  const [state, set] = useState<
    | { kind: 'loading' }
    | { kind: 'error'; error: ApiError }
    | { kind: 'ready'; status: AccountStatus; profile: OwnProfile | null }
  >({ kind: 'loading' });
  const load = useCallback(() => {
    set({ kind: 'loading' });
    void Promise.all([api<AccountStatus>('account'), api<OwnProfile>('account/profile')]).then(
      ([status, profile]) => {
        if (!status.ok) set({ kind: 'error', error: status.error });
        else set({ kind: 'ready', status: status.data, profile: profile.ok ? profile.data : null });
      },
    );
  }, []);
  useEffect(load, [load]);
  if (state.kind === 'loading') return <Loading />;
  if (state.kind === 'error') return <Problem error={state.error} retry={load} />;
  const { status, profile } = state;
  const type =
    profile?.accountType === 'ORGANIZATION'
      ? 'Office'
      : profile?.accountType === 'PERSONAL'
        ? 'Individual'
        : 'Not chosen yet';
  const methods = [
    status.hasPassword && 'Password',
    status.providers.includes('google') && 'Google',
    status.providers.includes('github') && 'GitHub',
  ].filter(Boolean);
  const state_ = status.state.charAt(0) + status.state.slice(1).toLowerCase();
  return (
    <>
      <Row label="Name">
        <span className={s.liveValue}>{profile?.displayName ?? 'Not set'}</span>
      </Row>
      <Row label="Account type">
        <span className={s.liveValue}>{type}</span>
      </Row>
      <Row label="Account status">
        <span className={s.liveValue}>{state_}</span>
      </Row>
      <Row label="Email verification">
        <span className={s.liveValue}>{status.emailVerified ? 'Verified' : 'Not verified'}</span>
      </Row>
      <Row
        label="Phone verification"
        detail="Phone codes return when SMS is turned on; sensitive operations will require them."
      >
        <span className={s.liveValue}>{status.phoneVerified ? 'Verified' : 'Not verified'}</span>
      </Row>
      <Row label="Sign-in methods" detail="Apple sign-in is not available.">
        <span className={s.liveValue}>{methods.length ? methods.join(', ') : '—'}</span>
      </Row>
    </>
  );
}

const switches: Array<{ key: keyof PrivacySettings; label: string; detail: string }> = [
  {
    key: 'discoverable',
    label: 'Findable by username',
    detail: 'People can find you in Messenger search by your username.',
  },
  { key: 'showOnline', label: 'Online status', detail: 'Contacts see when you are online.' },
  { key: 'showLastSeen', label: 'Last seen', detail: 'Contacts see when you were last online.' },
  { key: 'showTyping', label: 'Typing indicator', detail: 'Contacts see when you are typing.' },
  {
    key: 'readReceipts',
    label: 'Read receipts',
    detail: 'Contacts see when you have read their messages.',
  },
];

function ActivityCard() {
  const [profile, setProfile] = useState<ProfileView | null | 'loading'>('loading');
  const [error, setError] = useState<ApiError | null>(null);
  const [saving, setSaving] = useState<keyof PrivacySettings | null>(null);
  const load = useCallback(() => {
    setProfile('loading');
    setError(null);
    void api<{ profile: ProfileView | null }>('/api/v1/messenger/profile').then((result) => {
      if (result.ok) setProfile(result.data.profile);
      else {
        setProfile(null);
        setError(result.error);
      }
    });
  }, []);
  useEffect(load, [load]);
  if (profile === 'loading') return <Loading />;
  if (error && !profile) return <Problem error={error} retry={load} />;
  if (!profile)
    return (
      <p className={s.liveNote}>
        You have no Messenger profile yet. Open Messages to choose a username first.
      </p>
    );
  async function save(key: keyof PrivacySettings, value: boolean) {
    setSaving(key);
    setError(null);
    const result = await api<{ profile: ProfileView }>('/api/v1/messenger/settings', {
      method: 'PATCH',
      body: { [key]: value },
    });
    setSaving(null);
    if (result.ok) setProfile(result.data.profile);
    else setError(result.error);
  }
  return (
    <>
      {switches.map(({ key, label, detail }) => (
        <div key={key} className={s.row} data-kind="switch">
          <div className={s.copy}>
            <div>
              <strong>{label}</strong>
              <p>{detail}</p>
            </div>
          </div>
          <input
            type="checkbox"
            role="switch"
            aria-label={label}
            checked={profile[key]}
            disabled={saving !== null}
            onChange={(e) => void save(key, e.target.checked)}
          />
        </div>
      ))}
      {error && (
        <p className={s.liveProblem} role="alert">
          <Icon name="info" />
          <span>Not saved. {generalMessage(error)}</span>
        </p>
      )}
    </>
  );
}

function SessionsCard() {
  const [items, setItems] = useState<SessionItem[] | 'loading'>('loading');
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const load = useCallback(() => {
    setError(null);
    void api<{ items: SessionItem[] }>('sessions').then((result) => {
      if (result.ok) setItems(result.data.items);
      else {
        setItems([]);
        setError(result.error);
      }
    });
  }, []);
  useEffect(load, [load]);
  if (items === 'loading') return <Loading />;
  if (error && !items.length) return <Problem error={error} retry={load} />;
  const others = items.filter((item) => !item.current);
  async function revoke(ids: string[]) {
    setBusy(true);
    setError(null);
    for (const id of ids) {
      const result = await api(`sessions/${id}`, { method: 'DELETE' });
      if (!result.ok) {
        setError(result.error);
        break;
      }
    }
    setBusy(false);
    setConfirming(false);
    load();
  }
  return (
    <>
      <div className={s.scroll}>
        <table aria-label="Active sessions">
          <thead>
            <tr>
              <th scope="col">Device</th>
              <th scope="col">Signed in</th>
              <th scope="col">Last activity</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.sessionId}>
                <td>
                  {item.device ?? 'Unknown device'}
                  {item.current && <span className={s.live}> This device</span>}
                </td>
                <td>{when(item.createdAt)}</td>
                <td>{when(item.lastUsedAt)}</td>
                <td>
                  {item.current ? (
                    '—'
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void revoke([item.sessionId])}
                    >
                      Sign out
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className={s.row} data-kind="confirm">
        <div className={s.copy}>
          <div>
            <p>Sign out every device except this one.</p>
          </div>
        </div>
        {confirming ? (
          <div className={s.actions}>
            <button
              type="button"
              disabled={busy}
              onClick={() => void revoke(others.map((o) => o.sessionId))}
            >
              Sign out {others.length} {others.length === 1 ? 'session' : 'sessions'}
            </button>
            <button type="button" disabled={busy} onClick={() => setConfirming(false)}>
              Cancel
            </button>
          </div>
        ) : (
          <button
            type="button"
            disabled={busy || !others.length}
            onClick={() => setConfirming(true)}
          >
            End other sessions
          </button>
        )}
      </div>
      {error && (
        <p className={s.liveProblem} role="alert">
          <Icon name="info" />
          <span>{generalMessage(error)}</span>
        </p>
      )}
    </>
  );
}

export function LiveCard({ kind }: { kind: LiveKind }) {
  switch (kind) {
    case 'account':
      return <AccountCard />;
    case 'activity':
      return <ActivityCard />;
    case 'sessions':
      return <SessionsCard />;
    case 'security':
      return <SecurityCard />;
    case 'contact':
      return <ContactCard />;
    case 'blocked':
      return <BlockedCard />;
    case 'region':
      return <RegionCard />;
    case 'storage':
      return <StorageCard />;
    case 'support':
      return <SupportCard />;
    case 'invitations':
      return <InvitationsCard />;
    case 'workspace':
      return <WorkspaceCard />;
    case 'members':
      return <MembersCard />;
    case 'invites':
      return <InvitesCard />;
    case 'policies':
      return <PoliciesCard />;
    case 'audit':
      return <AuditCard />;
  }
}
