'use client';

/** The minimized call: bottom left on desktop, a green strip over the tabs on phones. */
import { call, endCall, restoreCall, type CallSession } from '../../../demo/calls';
import { contactById } from '../../../demo/call-data';
import { fonts } from '../../shell/fonts';
import { Icon } from '../../shell/icons';
import tokens from '../../shell/tokens.module.css';
import { Avatar } from '../../shell/ui';
import { CallTime, Wave } from './parts';
import styles from './stage.module.css';

const ringText: Record<string, string> = {
  calling: 'Calling…',
  ringing: 'Ringing…',
  connecting: 'Connecting…',
  'no-answer': 'No answer',
  declined: 'Call declined',
  failed: 'Call failed',
};

export function CallBar({ session }: { session: CallSession }) {
  const person = contactById(session.personId);
  const label = session.title || `Call with ${person.name}`;
  const live = session.phase === 'active';
  const waiting = session.phase === 'incoming' ? 'Incoming call' : ringText[session.ring];
  return (
    <section className={`${tokens.app} ${fonts}`} aria-label={label} data-call-bar>
      <div className={styles.bar}>
        <Avatar face={person} size={40} />
        <span className={styles.barText}>
          <strong>{label}</strong>
          <span>
            {live ? (
              <>
                <Wave bars={4} />
                <CallTime since={session.connectedAt} />
              </>
            ) : (
              waiting
            )}
          </span>
        </span>
        {live ? (
          <button
            type="button"
            className={styles.barButton}
            aria-label="Mute"
            aria-pressed={session.muted}
            onClick={() => call.set({ muted: !session.muted })}
          >
            <Icon name={session.muted ? 'micOff' : 'mic'} size={16} />
          </button>
        ) : null}
        <button
          type="button"
          className={styles.barButton}
          aria-label="Restore call"
          title="Restore"
          onClick={restoreCall}
        >
          <Icon name="external" size={16} />
        </button>
        <button type="button" className={styles.barEnd} onClick={endCall}>
          End
        </button>
      </div>
      <div className={styles.phoneReturn}>
        <Wave bars={3} />
        <strong>
          {label}
          {live ? (
            <>
              , <CallTime since={session.connectedAt} />
            </>
          ) : null}
        </strong>
        <button type="button" onClick={restoreCall}>
          Return
        </button>
      </div>
    </section>
  );
}
