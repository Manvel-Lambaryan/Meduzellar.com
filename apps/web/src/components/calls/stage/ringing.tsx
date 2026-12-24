'use client';

/** The incoming call and the outgoing call while it rings. */
import { useRouter } from 'next/navigation';
import {
  acceptCall,
  call,
  endCall,
  previewRing,
  receiveCall,
  startCall,
  type CallSession,
  type RingState,
} from '../../../demo/calls';
import { contactById } from '../../../demo/call-data';
import { Avatar } from '../../shell/ui';
import { Control, PreviewStates } from './parts';
import styles from './stage.module.css';

function Face({ personId, pulse, size }: { personId: string; pulse: boolean; size: number }) {
  const person = contactById(personId);
  return (
    <span className={styles.rings} data-pulse={pulse || undefined}>
      <Avatar face={person} size={size} className={styles.face} />
    </span>
  );
}

export function Incoming({ session }: { session: CallSession }) {
  const router = useRouter();
  const person = contactById(session.personId);
  return (
    <div className={styles.ringing} data-screen="incoming">
      <PreviewStates
        options={[
          { id: 'voice', label: 'Incoming voice call' },
          { id: 'ai', label: 'Incoming AI call' },
        ]}
        value={session.kind}
        onChange={(kind) => receiveCall(session.personId, kind)}
      />
      <div className={styles.card}>
        <Face personId={session.personId} pulse size={96} />
        <h1>{person.name}</h1>
        <p role="status">{session.kind === 'ai' ? 'Incoming AI call' : 'Incoming voice call'}</p>
        <div className={styles.answer}>
          <Control icon="phoneDown" label="Decline" tone="end" onClick={endCall} />
          <Control icon="phone" label="Accept" tone="accept" onClick={acceptCall} />
        </div>
        <button
          type="button"
          className={styles.textAction}
          onClick={() => {
            endCall();
            router.push('/chat');
          }}
        >
          Decline with a message
        </button>
      </div>
    </div>
  );
}

const states: { id: RingState; label: string; text: string }[] = [
  { id: 'calling', label: 'Calling', text: 'Calling…' },
  { id: 'ringing', label: 'Ringing', text: 'Ringing…' },
  { id: 'connecting', label: 'Connecting', text: 'Connecting…' },
  { id: 'no-answer', label: 'No answer', text: 'No answer' },
  { id: 'declined', label: 'Declined', text: 'Call declined' },
  { id: 'failed', label: 'Failed', text: 'Call failed' },
];

export function Outgoing({ session }: { session: CallSession }) {
  const person = contactById(session.personId);
  const state = states.find((entry) => entry.id === session.ring) ?? states[0]!;
  const over = ['no-answer', 'declined', 'failed'].includes(session.ring);
  return (
    <div className={styles.ringing} data-screen="outgoing">
      <PreviewStates options={states} value={session.ring} onChange={(ring) => previewRing(ring)} />
      <div className={styles.calling}>
        <Face personId={session.personId} pulse={!over} size={112} />
        <h1>{person.name}</h1>
        <p role="status">{state.text}</p>
        <div className={styles.answer} data-row="outgoing">
          {over ? (
            <Control
              icon="phone"
              label="Call again"
              tone="accept"
              onClick={() => startCall(session.personId, session.kind)}
            />
          ) : (
            <Control
              icon={session.muted ? 'micOff' : 'mic'}
              label="Mute"
              pressed={session.muted}
              onClick={() => call.set({ muted: !session.muted })}
            />
          )}
          <Control
            icon={over ? 'close' : 'phoneDown'}
            label={over ? 'Close' : 'Cancel call'}
            tone="end"
            wide
            onClick={endCall}
          />
        </div>
      </div>
    </div>
  );
}
