'use client';

/**
 * Sessions. With the account service these are the caller's real sign-ins (`GET` and
 * `DELETE /api/v1/auth/sessions`); this one is never offered for sign-out.
 */
import { useState } from 'react';
import { api, generalMessage, type ApiError } from '../(auth)/api';
import { usePhone } from '../../components/shell/account-menu';
import { Icon, type IconName } from '../../components/shell/icons';
import { Button, Dialog, Tag } from '../../components/shell/ui';
import { toast } from '../../components/shell/toast';
import { sampleDevices, settingsStore } from '../../demo/settings';
import { PanelHead } from './panel';
import { Loading, Problem, when } from './parts';
import { useSource, type Account } from './source';
import s from './settings.module.css';

type Device = {
  id: string;
  title: string;
  detail: string;
  icon: IconName;
  current: boolean;
};

function DeviceList({
  items,
  busy,
  revoke,
}: {
  items: Device[];
  busy: boolean;
  revoke: (ids: string[]) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const others = items.filter((item) => !item.current);
  return (
    <>
      <ul className={s.rows} aria-label="Active sessions">
        {items.map((item) => (
          <li key={item.id} className={s.device}>
            <span className={s.deviceIcon}>
              <Icon name={item.icon} size={22} />
            </span>
            <div>
              <strong>{item.title}</strong>
              <p>{item.detail}</p>
            </div>
            {item.current ? (
              <Tag tone="ok" className={s.currentTag}>
                Current
              </Tag>
            ) : (
              <Button className={s.rowButton} disabled={busy} onClick={() => revoke([item.id])}>
                Sign out
              </Button>
            )}
          </li>
        ))}
      </ul>
      <Button
        size="lg"
        kind="danger"
        className={s.signOutAll}
        disabled={busy || !others.length}
        onClick={() => setConfirming(true)}
      >
        Sign out all other devices
      </Button>
      <Dialog
        open={confirming}
        onClose={() => setConfirming(false)}
        title="Sign out other devices?"
        footer={
          <>
            <Button size="md" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
            <Button
              size="md"
              kind="danger"
              onClick={() => {
                setConfirming(false);
                revoke(others.map((item) => item.id));
              }}
            >
              Sign out {others.length} {others.length === 1 ? 'device' : 'devices'}
            </Button>
          </>
        }
      >
        <p>You stay signed in on this device.</p>
      </Dialog>
    </>
  );
}

function SampleSessions() {
  const { signedOut } = settingsStore.use();
  const phone = usePhone();
  const items = sampleDevices[phone ? 'phone' : 'desk']
    .filter((device) => !signedOut.includes(device.id))
    .map((device): Device => ({
      id: device.id,
      title: device.title,
      detail: device.detail,
      icon: device.kind === 'computer' ? 'desktop' : 'mobile',
      current: device.id === 'here',
    }));
  return (
    <DeviceList
      items={items}
      busy={false}
      revoke={(ids) => {
        settingsStore.set({ signedOut: [...signedOut, ...ids] });
        toast(ids.length === 1 ? 'Signed out in this preview.' : 'Other devices signed out.');
      }}
    />
  );
}

type SessionItem = {
  sessionId: string;
  createdAt: string;
  lastUsedAt: string | null;
  device: string | null;
  current: boolean;
};

const handheld = /iPhone|iPad|Android|Mobile/i;

function LiveSessions() {
  const list = useSource<{ items: SessionItem[] }>('/api/v1/auth/sessions');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  if (list.state.kind === 'loading') return <Loading />;
  if (list.state.kind === 'error')
    return <Problem error={list.state.error} status={list.state.status} retry={list.reload} />;
  if (list.state.kind === 'sample')
    return <p className={s.partNote}>Sessions aren’t available on this server.</p>;
  const items = list.state.data.items.map((item): Device => {
    const device = item.device ?? 'Unknown device';
    return {
      id: item.sessionId,
      title: item.current ? 'This device' : device,
      detail: item.current
        ? `${device}. Active now.`
        : `Signed in ${when(item.createdAt)}.${
            item.lastUsedAt ? ` Last active ${when(item.lastUsedAt)}.` : ''
          }`,
      icon: handheld.test(device) ? 'mobile' : 'desktop',
      current: item.current,
    };
  });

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
    list.reload();
  }

  return (
    <>
      <DeviceList items={items} busy={busy} revoke={(ids) => void revoke(ids)} />
      {error && (
        <p className={s.liveProblem} role="alert">
          <Icon name="info" />
          <span>{generalMessage(error)}</span>
        </p>
      )}
    </>
  );
}

export function Sessions({ account }: { account: Account }) {
  return (
    <>
      <PanelHead title="Sessions" text="Devices signed in to your account." />
      {account.kind === 'live' ? <LiveSessions /> : <SampleSessions />}
    </>
  );
}
