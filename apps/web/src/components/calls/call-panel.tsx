'use client';

import { useEffect, useId, useState } from 'react';
import { initials } from '../../app/chat/model';
import type { CallView, Devices, Phase } from './call-provider';
import { clock } from './media';
import styles from './call.module.css';

type Calls = {
  devices: Devices;
  accept: () => void;
  leave: () => void;
  toggleMute: () => void;
  setMinimized: (minimized: boolean) => void;
  chooseInput: (deviceId: string) => void;
  chooseOutput: (deviceId: string) => void;
  dismiss: () => void;
};

const paths = {
  phone:
    'M6.6 3.5h2.6l1.4 4-2 1.5a11.6 11.6 0 0 0 6.4 6.4l1.5-2 4 1.4v2.6a2 2 0 0 1-2.1 2A15.9 15.9 0 0 1 4.6 5.6a2 2 0 0 1 2-2.1Z',
  mic: 'M12 3.5a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0v-5a3 3 0 0 0-3-3ZM6 11a6 6 0 0 0 12 0M12 17v3.5',
  micOff:
    'M15 10V6.5a3 3 0 0 0-5.8-1M9 9v2.5a3 3 0 0 0 4.6 2.5M6 11a6 6 0 0 0 9.5 4.9M18 11a6 6 0 0 1-.6 2.6M12 17v3.5M4 4l16 16',
  minimize: 'M5 14h5v5M19 10h-5V5M10 14l-6 6M14 10l6-6',
  restore: 'M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7',
  settings:
    'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM19.4 13.5l1.6 1.2-2 3.4-1.9-.7a7.4 7.4 0 0 1-2 1.2l-.3 2h-4l-.3-2a7.4 7.4 0 0 1-2-1.2l-1.9.7-2-3.4 1.6-1.2a7.6 7.6 0 0 1 0-3L2.6 9.3l2-3.4 1.9.7a7.4 7.4 0 0 1 2-1.2l.3-2h4l.3 2a7.4 7.4 0 0 1 2 1.2l1.9-.7 2 3.4-1.6 1.2a7.6 7.6 0 0 1 0 3Z',
  close: 'M6 6l12 12M18 6 6 18',
} as const;

function Glyph({ name, flip = false }: { name: keyof typeof paths; flip?: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={flip ? styles.hangUpGlyph : undefined}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}

function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <time data-testid="call-timer" dateTime={`PT${Math.floor((now - since) / 1000)}S`}>
      {clock(now - since)}
    </time>
  );
}

const statusText: Record<Phase, string> = {
  starting: 'Calling…',
  ringing: 'Ringing…',
  incoming: 'Incoming Voice Call',
  accepting: 'Connecting…',
  connecting: 'Connecting…',
  connected: 'Connected',
  reconnecting: 'Reconnecting…',
  ended: '',
};

function Status({ view }: { view: CallView }) {
  if (view.phase === 'ended') return <>{view.endReason}</>;
  if (view.phase === 'connected' && view.connectedAt)
    return view.peerAway ? <>Reconnecting…</> : <Elapsed since={view.connectedAt} />;
  return <>{statusText[view.phase]}</>;
}

function DeviceSettings({ calls }: { calls: Calls }) {
  const id = useId();
  const { devices } = calls;
  const label = (device: MediaDeviceInfo, index: number, kind: string) =>
    device.label || `${kind} ${index + 1}`;
  return (
    <div className={styles.devices}>
      <label htmlFor={`${id}-in`}>Microphone</label>
      <select
        id={`${id}-in`}
        value={devices.input}
        onChange={(event) => calls.chooseInput(event.target.value)}
      >
        {devices.inputs.length === 0 ? <option value="">Default</option> : null}
        {devices.inputs.map((device, index) => (
          <option key={device.deviceId} value={device.deviceId}>
            {label(device, index, 'Microphone')}
          </option>
        ))}
      </select>
      {devices.canChooseOutput && devices.outputs.length > 0 ? (
        <>
          <label htmlFor={`${id}-out`}>Speaker</label>
          <select
            id={`${id}-out`}
            value={devices.output}
            onChange={(event) => calls.chooseOutput(event.target.value)}
          >
            {devices.output === '' ? <option value="">Default</option> : null}
            {devices.outputs.map((device, index) => (
              <option key={device.deviceId} value={device.deviceId}>
                {label(device, index, 'Speaker')}
              </option>
            ))}
          </select>
        </>
      ) : (
        <p className={styles.hint}>This browser plays calls on the system’s speaker.</p>
      )}
    </div>
  );
}

/**
 * The call window (MA-DEC-036): a card that floats over every signed-in page without blocking
 * it, so the person can keep chatting and moving around during a call. It can be minimized
 * to a small bar.
 */
export function CallPanel({ calls, view }: { calls: Calls; view: CallView }) {
  const titleId = useId();
  const [settings, setSettings] = useState(false);
  const { peer, phase } = view;
  const live = phase === 'connecting' || phase === 'connected' || phase === 'reconnecting';
  const ringingHere = phase === 'incoming';
  const announcement =
    phase === 'incoming'
      ? `Incoming voice call from ${peer.displayName}`
      : phase === 'ended'
        ? (view.endReason ?? 'Call ended')
        : phase === 'connected'
          ? `Connected with ${peer.displayName}`
          : statusText[phase];

  const muteButton = (
    <button
      type="button"
      className={styles.round}
      data-active={view.muted || undefined}
      aria-pressed={view.muted}
      aria-label={view.muted ? 'Unmute' : 'Mute'}
      title={view.muted ? 'Unmute' : 'Mute'}
      onClick={calls.toggleMute}
    >
      <Glyph name={view.muted ? 'micOff' : 'mic'} />
    </button>
  );
  const endButton = (label: string) => (
    <button
      type="button"
      className={styles.round}
      data-tone="danger"
      aria-label={label}
      title={label}
      onClick={calls.leave}
    >
      <Glyph name="phone" flip />
    </button>
  );

  if (view.minimized && phase !== 'ended' && !ringingHere)
    return (
      <section className={styles.bar} aria-label={`Voice call with ${peer.displayName}`}>
        <span className={styles.avatar} data-size="small" aria-hidden="true">
          {initials(peer.displayName)}
        </span>
        <span className={styles.barText}>
          <strong>{peer.displayName}</strong>
          <span className={styles.status} data-testid="call-status">
            <Status view={view} />
          </span>
        </span>
        {live ? muteButton : null}
        <button
          type="button"
          className={styles.round}
          aria-label="Restore call window"
          title="Restore"
          onClick={() => calls.setMinimized(false)}
        >
          <Glyph name="restore" />
        </button>
        {endButton(live ? 'End call' : 'Cancel call')}
      </section>
    );

  return (
    <section
      className={styles.panel}
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
      data-phase={phase}
      data-testid="call-panel"
    >
      <p className={styles.srOnly} role="status" aria-live={ringingHere ? 'assertive' : 'polite'}>
        {announcement}
      </p>
      {phase !== 'ended' && !ringingHere ? (
        <button
          type="button"
          className={styles.corner}
          aria-label="Minimize call window"
          title="Minimize"
          onClick={() => calls.setMinimized(true)}
        >
          <Glyph name="minimize" />
        </button>
      ) : null}
      {phase === 'ended' ? (
        <button
          type="button"
          className={styles.corner}
          aria-label="Close"
          title="Close"
          onClick={calls.dismiss}
        >
          <Glyph name="close" />
        </button>
      ) : null}
      <span
        className={styles.avatar}
        data-ringing={ringingHere || phase === 'ringing' || undefined}
        aria-hidden="true"
      >
        {initials(peer.displayName)}
      </span>
      <h2 id={titleId} className={styles.name}>
        {peer.displayName}
      </h2>
      <p className={styles.username}>@{peer.username}</p>
      <p className={styles.status} data-testid="call-status">
        <Status view={view} />
      </p>
      {phase === 'connected' && !view.peerAway ? (
        <p className={styles.quality} data-quality={view.quality ?? undefined}>
          Connected
          {view.quality
            ? ` · ${view.quality === 'good' ? 'Good' : view.quality === 'fair' ? 'Fair' : 'Poor'} connection`
            : ''}
        </p>
      ) : null}

      {settings && live ? <DeviceSettings calls={calls} /> : null}

      <div className={styles.controls}>
        {ringingHere ? (
          <>
            <span className={styles.control}>
              {endButton('Decline')}
              <span aria-hidden="true">Decline</span>
            </span>
            <span className={styles.control}>
              <button
                type="button"
                className={styles.round}
                data-tone="accept"
                aria-label="Accept"
                title="Accept"
                onClick={calls.accept}
              >
                <Glyph name="phone" />
              </button>
              <span aria-hidden="true">Accept</span>
            </span>
          </>
        ) : phase === 'ended' ? null : (
          <>
            {live ? (
              <>
                {muteButton}
                <button
                  type="button"
                  className={styles.round}
                  data-active={settings || undefined}
                  aria-expanded={settings}
                  aria-label="Audio settings"
                  title="Audio settings"
                  onClick={() => setSettings((open) => !open)}
                >
                  <Glyph name="settings" />
                </button>
              </>
            ) : null}
            {endButton(live || phase === 'accepting' ? 'End call' : 'Cancel call')}
          </>
        )}
      </div>
    </section>
  );
}
