'use client';

/**
 * Personal settings saved by the API (MA-DEC-039). Each card reads and writes only the caller's
 * own data; the server checks every value again.
 *
 * - `PasswordForm`: `POST /api/v1/auth/account/password`.
 * - preferences (sign-in alerts, region, formats): `GET/PATCH /api/v1/auth/account/preferences`
 *   with an If-Match version.
 * - `contact`: who may start a chat or call, `PATCH /api/v1/messenger/settings`.
 * - `blocked`: `GET /api/v1/messenger/blocks`, `DELETE /api/v1/messenger/blocks/:accountId`.
 * - `storage`: `GET /api/v1/messenger/storage`.
 * - `invitations`: workspace invitations addressed to the caller,
 *   `GET /api/v1/organizations/invitations`, `POST .../:id/accept|decline`.
 */

import { useState } from 'react';
import { api, fieldMessages, generalMessage, type ApiError } from '../(auth)/api';
import type { PersonView, ProfileView } from '../chat/live/api';
import { Loading, NotSaved, Problem, Row, Saved, unavailable, useLoad, when } from './parts';
import s from './settings.module.css';

export type Preferences = {
  language: 'en';
  region: string | null;
  timeZone: string | null;
  dateFormat: 'AUTO' | 'DMY' | 'MDY' | 'YMD';
  timeFormat: 'AUTO' | 'H24' | 'H12';
  signInAlerts: boolean;
  version: number;
};

/** Saves a partial change with the version that was read; a stale version is refused (409). */
export async function savePreferences(current: Preferences, patch: Partial<Preferences>) {
  return api<Preferences>('account/preferences', {
    method: 'PATCH',
    ifMatch: current.version,
    body: patch,
  });
}

export const staleText = 'Changed on another device. The latest values are shown; try again.';

// ─── Password and sign-in alerts ────────────────────────────────────────────────────────

function passwordProblem(error: ApiError): string {
  const code = error.fields?.[0]?.code;
  if (code === 'INVALID_CREDENTIALS') return 'The current password is not correct.';
  if (code === 'PASSWORD_UNCHANGED') return 'Choose a password you are not using now.';
  if (code === 'NO_PASSWORD') return 'This account signs in with Google or GitHub only.';
  if (code && fieldMessages[code]) return fieldMessages[code]!;
  return generalMessage(error);
}

/** Changing the password; only accounts that have one see this form. */
export function PasswordForm() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function change(event: React.FormEvent) {
    event.preventDefault();
    setProblem(null);
    setDone(null);
    if (next !== repeat) return setProblem('The new passwords do not match.');
    setBusy(true);
    const result = await api<{ revokedSessions: number }>('account/password', {
      body: { currentPassword: current, newPassword: next },
    });
    setBusy(false);
    if (!result.ok) return setProblem(passwordProblem(result.error));
    setCurrent('');
    setNext('');
    setRepeat('');
    const others = result.data.revokedSessions;
    setDone(
      `Password changed. ${others} other ${others === 1 ? 'session was' : 'sessions were'} signed out.`,
    );
  }

  return (
    <form className={s.liveForm} onSubmit={(e) => void change(e)} aria-label="Change password">
      <label>
        Current password
        <input
          type="password"
          autoComplete="current-password"
          required
          maxLength={512}
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
        />
      </label>
      <label>
        New password
        <input
          type="password"
          autoComplete="new-password"
          required
          minLength={12}
          maxLength={512}
          value={next}
          onChange={(e) => setNext(e.target.value)}
        />
      </label>
      <label>
        Repeat new password
        <input
          type="password"
          autoComplete="new-password"
          required
          maxLength={512}
          value={repeat}
          onChange={(e) => setRepeat(e.target.value)}
        />
      </label>
      <p className={s.liveNote}>
        At least 12 characters. Every other device is signed out, and we email you a notice.
      </p>
      <button type="submit" disabled={busy}>
        {busy ? 'Changing…' : 'Change password'}
      </button>
      <NotSaved error={null} text={problem} />
      <Saved text={done} />
    </form>
  );
}

// ─── Who can reach me ───────────────────────────────────────────────────────────────────

const chatChoices = [
  ['EVERYONE', 'Everyone'],
  ['NOBODY', 'Nobody new'],
] as const;
const callChoices = [
  ['EVERYONE', 'Everyone'],
  ['CONTACTS', 'People who wrote to me'],
  ['NOBODY', 'Nobody'],
] as const;

export function ContactCard() {
  const profile = useLoad(() => api<{ profile: ProfileView | null }>('/api/v1/messenger/profile'));
  const [error, setError] = useState<ApiError | null>(null);
  const [saving, setSaving] = useState(false);
  if (profile.state.kind === 'loading') return <Loading />;
  if (profile.state.kind === 'error')
    return (
      <Problem error={profile.state.error} status={profile.state.status} retry={profile.reload} />
    );
  const own = profile.state.data.profile;
  if (!own)
    return (
      <p className={s.liveNote}>
        You have no Messenger profile yet. Open Messages to choose a username first.
      </p>
    );
  async function save(patch: Partial<Pick<ProfileView, 'allowNewChats' | 'allowCalls'>>) {
    setSaving(true);
    setError(null);
    const result = await api<{ profile: ProfileView }>('/api/v1/messenger/settings', {
      method: 'PATCH',
      body: patch,
    });
    setSaving(false);
    if (result.ok) profile.set({ profile: result.data.profile });
    else setError(result.error);
  }
  return (
    <>
      <Row
        kind="select"
        label="Who can start a chat with me"
        detail="Chats you already have, and chats you start, keep working."
      >
        <select
          aria-label="Who can start a chat with me"
          value={own.allowNewChats ?? 'EVERYONE'}
          disabled={saving}
          onChange={(e) => void save({ allowNewChats: e.target.value as 'EVERYONE' | 'NOBODY' })}
        >
          {chatChoices.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </Row>
      <Row
        kind="select"
        label="Who can call me"
        detail="“People who wrote to me” means they sent you a message in that chat."
      >
        <select
          aria-label="Who can call me"
          value={own.allowCalls ?? 'EVERYONE'}
          disabled={saving}
          onChange={(e) =>
            void save({ allowCalls: e.target.value as 'EVERYONE' | 'CONTACTS' | 'NOBODY' })
          }
        >
          {callChoices.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </Row>
      <NotSaved error={error} />
    </>
  );
}

// ─── Blocked people ─────────────────────────────────────────────────────────────────────

type Blocked = PersonView & { blockedAt: string };

export function BlockedCard() {
  const list = useLoad(() => api<{ items: Blocked[] }>('/api/v1/messenger/blocks'));
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  if (list.state.kind === 'loading') return <Loading />;
  if (list.state.kind === 'error')
    return <Problem error={list.state.error} status={list.state.status} retry={list.reload} />;
  const items = list.state.data.items;
  async function unblock(person: Blocked) {
    setBusy(person.accountId);
    setError(null);
    const result = await api(`/api/v1/messenger/blocks/${person.accountId}`, {
      method: 'DELETE',
    });
    setBusy(null);
    if (result.ok) list.set({ items: items.filter((p) => p.accountId !== person.accountId) });
    else setError(result.error);
  }
  if (!items.length)
    return (
      <p className={s.liveNote}>
        You haven’t blocked anyone. You can block someone from their profile.
      </p>
    );
  return (
    <>
      <ul className={s.liveList} aria-label="Blocked people">
        {items.map((person) => (
          <li key={person.accountId}>
            <span>
              <strong>{person.displayName}</strong> @{person.username}
              <small>Blocked {when(person.blockedAt)}</small>
            </span>
            <button
              type="button"
              disabled={busy !== null}
              aria-label={`Unblock ${person.displayName}`}
              onClick={() => void unblock(person)}
            >
              Unblock
            </button>
          </li>
        ))}
      </ul>
      <NotSaved error={error} />
    </>
  );
}

// ─── Region and formatting ──────────────────────────────────────────────────────────────

const regions: Array<[string, string]> = [
  ['AM', 'Armenia'],
  ['CA', 'Canada'],
  ['FR', 'France'],
  ['DE', 'Germany'],
  ['IN', 'India'],
  ['JP', 'Japan'],
  ['GB', 'United Kingdom'],
  ['US', 'United States'],
];

export const timeZoneNames = (() => {
  try {
    return [...Intl.supportedValuesOf('timeZone'), 'UTC'].sort();
  } catch {
    return ['UTC'];
  }
})();

/** A date and time written the way the saved preferences say. */
export function formatted(prefs: Preferences, date: Date): string {
  const zone = prefs.timeZone ?? undefined;
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: 'numeric',
    minute: '2-digit',
    hour12: prefs.timeFormat === 'AUTO' ? undefined : prefs.timeFormat === 'H12',
  }).formatToParts(date);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const time = `${part('hour')}:${part('minute')}${part('dayPeriod') ? ' ' + part('dayPeriod') : ''}`;
  const [d, m, y] = [part('day'), part('month'), part('year')];
  const day =
    prefs.dateFormat === 'DMY'
      ? `${d}/${m}/${y}`
      : prefs.dateFormat === 'MDY'
        ? `${m}/${d}/${y}`
        : prefs.dateFormat === 'YMD'
          ? `${y}-${m}-${d}`
          : new Intl.DateTimeFormat(undefined, { timeZone: zone, dateStyle: 'medium' }).format(
              date,
            );
  return `${day} ${time}`;
}

export function RegionCard() {
  const prefs = useLoad(() => api<Preferences>('account/preferences'));
  const [error, setError] = useState<ApiError | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  if (prefs.state.kind === 'loading') return <Loading />;
  if (prefs.state.kind === 'error')
    return <Problem error={prefs.state.error} status={prefs.state.status} retry={prefs.reload} />;
  const value = prefs.state.data;
  async function save(patch: Partial<Preferences>) {
    setSaving(true);
    setError(null);
    setText(null);
    const result = await savePreferences(value, patch);
    setSaving(false);
    if (result.ok) prefs.set(result.data);
    else if (result.status === 409) {
      setText(staleText);
      prefs.reload();
    } else setError(result.error);
  }
  return (
    <>
      <Row kind="select" label="Interface language" detail="Meduzellar is in English for now.">
        <select aria-label="Interface language" value="en" disabled>
          <option value="en">English</option>
        </select>
      </Row>
      <Row kind="select" label="Country or region">
        <select
          aria-label="Country or region"
          value={value.region ?? ''}
          disabled={saving}
          onChange={(e) => void save({ region: e.target.value || null })}
        >
          <option value="">Not set</option>
          {regions.map(([code, name]) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
        </select>
      </Row>
      <Row kind="select" label="Time zone" detail="Not set means this device’s time zone.">
        <select
          aria-label="Time zone"
          value={value.timeZone ?? ''}
          disabled={saving}
          onChange={(e) => void save({ timeZone: e.target.value || null })}
        >
          <option value="">This device’s time zone</option>
          {timeZoneNames.map((zone) => (
            <option key={zone} value={zone}>
              {zone}
            </option>
          ))}
        </select>
      </Row>
      <Row kind="select" label="Date format">
        <select
          aria-label="Date format"
          value={value.dateFormat}
          disabled={saving}
          onChange={(e) => void save({ dateFormat: e.target.value as Preferences['dateFormat'] })}
        >
          <option value="AUTO">Automatic</option>
          <option value="DMY">DD/MM/YYYY</option>
          <option value="MDY">MM/DD/YYYY</option>
          <option value="YMD">YYYY-MM-DD</option>
        </select>
      </Row>
      <Row kind="select" label="Clock">
        <select
          aria-label="Clock"
          value={value.timeFormat}
          disabled={saving}
          onChange={(e) => void save({ timeFormat: e.target.value as Preferences['timeFormat'] })}
        >
          <option value="AUTO">Automatic</option>
          <option value="H24">24-hour</option>
          <option value="H12">12-hour</option>
        </select>
      </Row>
      <Row label="Example">
        <span className={s.liveValue} data-testid="format-example">
          {formatted(value, new Date())}
        </span>
      </Row>
      <NotSaved error={error} text={text} />
    </>
  );
}

// ─── Storage ────────────────────────────────────────────────────────────────────────────

type Usage = { totalBytes: number; byKind: Array<{ kind: string; count: number; bytes: number }> };

const size = (bytes: number) =>
  bytes < 1024
    ? `${bytes} B`
    : bytes < 1024 ** 2
      ? `${(bytes / 1024).toFixed(1)} KB`
      : bytes < 1024 ** 3
        ? `${(bytes / 1024 ** 2).toFixed(1)} MB`
        : `${(bytes / 1024 ** 3).toFixed(2)} GB`;

const kindNames: Record<string, string> = {
  image: 'Pictures',
  video: 'Videos',
  audio: 'Audio files',
  file: 'Documents and files',
  voice: 'Voice messages',
};

export function StorageCard() {
  const usage = useLoad(() => api<Usage>('/api/v1/messenger/storage'));
  if (usage.state.kind === 'loading') return <Loading />;
  if (usage.state.kind === 'error')
    return <Problem error={usage.state.error} status={usage.state.status} retry={usage.reload} />;
  const { totalBytes, byKind } = usage.state.data;
  return (
    <>
      <Row
        label="Files you sent"
        detail="Stored encrypted; only the people in each chat can open them."
      >
        <span className={s.liveValue}>{size(totalBytes)}</span>
      </Row>
      {byKind.map((item) => (
        <Row key={item.kind} label={kindNames[item.kind] ?? item.kind}>
          <span className={s.liveValue}>
            {item.count} {item.kind === 'voice' ? '' : `· ${size(item.bytes)}`}
          </span>
        </Row>
      ))}
      {!byKind.some((item) => item.count) && (
        <p className={s.liveNote}>You have not sent any files yet.</p>
      )}
    </>
  );
}

// ─── Office invitations addressed to me ─────────────────────────────────────────────────

type MyInvitation = {
  id: string;
  workspaceId: string;
  workspaceName: string;
  role: 'ADMIN' | 'MEMBER';
  expiresAt: string;
};

export function InvitationsCard() {
  const list = useLoad(() => api<{ items: MyInvitation[] }>('/api/v1/organizations/invitations'));
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [done, setDone] = useState<string | null>(null);
  if (list.state.kind === 'loading') return <Loading />;
  if (list.state.kind === 'error')
    return unavailable(list.state.error, list.state.status) ? (
      <p className={s.liveNote}>Office workspaces are not available on this server.</p>
    ) : (
      <Problem error={list.state.error} retry={list.reload} />
    );
  const items = list.state.data.items;
  async function decide(item: MyInvitation, accept: boolean) {
    setBusy(item.id);
    setError(null);
    setDone(null);
    const result = await api(
      `/api/v1/organizations/invitations/${item.id}/${accept ? 'accept' : 'decline'}`,
      { body: {} },
    );
    setBusy(null);
    if (!result.ok) return setError(result.error);
    list.set({ items: items.filter((i) => i.id !== item.id) });
    setDone(accept ? `You joined ${item.workspaceName}.` : 'Invitation declined.');
  }
  return (
    <>
      {items.length ? (
        <ul className={s.liveList} aria-label="Workspace invitations">
          {items.map((item) => (
            <li key={item.id}>
              <span>
                <strong>{item.workspaceName}</strong>
                <small>
                  As {item.role === 'ADMIN' ? 'administrator' : 'member'} · expires{' '}
                  {when(item.expiresAt)}
                </small>
              </span>
              <span className={s.actions}>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void decide(item, true)}
                >
                  Accept
                </button>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void decide(item, false)}
                >
                  Decline
                </button>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className={s.liveNote}>No workspace has invited you.</p>
      )}
      <NotSaved error={error} />
      <Saved text={done} />
    </>
  );
}
