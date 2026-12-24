'use client';

/** A connected standard call. */
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { call, endCall, minimizeCall, type CallSession } from '../../../demo/calls';
import { contactById } from '../../../demo/call-data';
import { me } from '../../../demo/people';
import { usePhone } from '../../shell/account-menu';
import { Icon } from '../../shell/icons';
import { Avatar, Button } from '../../shell/ui';
import { AddPeople, Consent, Devices } from './dialogs';
import { CallTime, Control, Wave } from './parts';
import styles from './stage.module.css';

const titleOf = (session: CallSession) =>
  session.title || `Call with ${contactById(session.personId).name}`;

export function Active({ session }: { session: CallSession }) {
  const phone = usePhone();
  const router = useRouter();
  const [panel, setPanel] = useState(true);
  const [dialog, setDialog] = useState<'devices' | 'people' | 'translate' | null>(null);
  const person = contactById(session.personId);
  const mute = () => call.set({ muted: !session.muted });
  const dialogs = (
    <>
      <Devices open={dialog === 'devices'} onClose={() => setDialog(null)} />
      <AddPeople session={session} open={dialog === 'people'} onClose={() => setDialog(null)} />
      <Consent name={person.first} open={dialog === 'translate'} onClose={() => setDialog(null)} />
    </>
  );

  if (phone)
    return (
      <div className={styles.phoneCall} data-screen="active">
        <header className={styles.phoneCallBar}>
          <button type="button" aria-label="Minimize" onClick={minimizeCall}>
            <Icon name="chevronDown" size={22} />
          </button>
          <span>Simulated call</span>
        </header>
        <span className={styles.rings} data-pulse>
          <Avatar face={person} size={112} className={styles.face} />
        </span>
        <h1>{session.title || person.name}</h1>
        <p role="status">
          Connected, <CallTime since={session.connectedAt} />
        </p>
        <Wave />
        <div className={styles.grid}>
          <Control
            icon={session.muted ? 'micOff' : 'mic'}
            label="Mute"
            pressed={session.muted}
            onClick={mute}
          />
          <Control
            icon="speaker"
            label="Speaker"
            pressed={session.speaker}
            onClick={() => call.set({ speaker: !session.speaker })}
          />
          <Control
            icon="video"
            label="Camera"
            pressed={session.camera}
            onClick={() => call.set({ camera: !session.camera })}
          />
          <Control icon="translate" label="Translate" onClick={() => setDialog('translate')} />
          <Control icon="phoneDown" label="End" tone="end" onClick={endCall} />
          <Control
            icon="chats"
            label="Message"
            onClick={() => {
              minimizeCall();
              router.push('/chat');
            }}
          />
        </div>
        {dialogs}
      </div>
    );

  return (
    <div className={styles.active} data-screen="active" data-panel={panel || undefined}>
      <section className={styles.room} aria-label={titleOf(session)}>
        <header className={styles.roomHead}>
          <h1>{titleOf(session)}</h1>
          <span className={styles.connected}>Connected</span>
          <strong className={styles.time}>
            <CallTime since={session.connectedAt} />
          </strong>
          <span className={styles.quality} data-weak={session.weak || undefined} role="status">
            <Icon name="signal" size={16} />
            {session.weak ? 'Weak connection' : 'Good connection'}
          </span>
          <span className={styles.notice}>Simulated call. No camera or microphone is used.</span>
          <Button icon="chevronDown" onClick={minimizeCall}>
            Minimize
          </Button>
        </header>
        <ul className={styles.tiles} data-count={session.people.length + 1}>
          {session.people.map((id, index) => {
            const other = contactById(id);
            return (
              <li key={id} className={styles.tile}>
                <span>
                  <Avatar face={other} size={120} />
                  {index === 0 ? <Wave /> : null}
                </span>
                <span className={styles.name}>{other.name}</span>
              </li>
            );
          })}
          <li className={styles.tile} data-camera={session.camera || undefined}>
            <span>
              <Avatar face={me} size={120} />
            </span>
            <span className={styles.name}>You</span>
            {session.camera || session.sharing ? (
              <span className={styles.state}>
                {[session.camera && 'Camera on', session.sharing && 'Sharing screen']
                  .filter(Boolean)
                  .join(', ')}
              </span>
            ) : null}
          </li>
        </ul>
        <div className={styles.controls}>
          <Control
            icon={session.muted ? 'micOff' : 'mic'}
            label="Mute"
            pressed={session.muted}
            onClick={mute}
          />
          <Control
            icon="video"
            label="Camera"
            pressed={session.camera}
            onClick={() => call.set({ camera: !session.camera })}
          />
          <Control
            icon="screen"
            label="Share screen"
            pressed={session.sharing}
            onClick={() => call.set({ sharing: !session.sharing })}
          />
          <Control icon="translate" label="Translate" onClick={() => setDialog('translate')} />
          <Control icon="sun" label="Devices" onClick={() => setDialog('devices')} />
          <Control
            icon="people"
            label="People"
            pressed={panel}
            onClick={() => setPanel((shown) => !shown)}
          />
          <Control icon="phoneDown" label="End" tone="end" wide onClick={endCall} />
        </div>
      </section>
      {panel ? (
        <aside className={styles.participants} aria-label="Participants">
          <h2>Participants, {session.people.length + 1}</h2>
          <ul>
            {session.people.map((id) => {
              const other = contactById(id);
              return (
                <li key={id}>
                  <Avatar face={other} size={32} />
                  <span>
                    <strong>{other.name}</strong>
                    <span>{other.role}</span>
                  </span>
                </li>
              );
            })}
            <li>
              <Avatar face={me} size={32} />
              <span>
                <strong>You</strong>
              </span>
            </li>
          </ul>
          <Button icon="personAdd" onClick={() => setDialog('people')}>
            Add people
          </Button>
          <button
            type="button"
            className={styles.textAction}
            onClick={() => call.set({ weak: !session.weak })}
          >
            {session.weak ? 'Preview: good connection' : 'Preview: weak connection'}
          </button>
        </aside>
      ) : null}
      {dialogs}
    </div>
  );
}
