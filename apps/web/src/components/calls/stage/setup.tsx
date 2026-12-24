'use client';

/** "Call Leo Kim": a standard call, or the planned translated one. */
import { usePathname, useRouter } from 'next/navigation';
import { useId, useState } from 'react';
import {
  call,
  endCall,
  startCall,
  startTranslatedCall,
  type CallSession,
  type Captions,
} from '../../../demo/calls';
import { contactById, languages } from '../../../demo/call-data';
import { Icon } from '../../shell/icons';
import { Avatar, Button, Select, Switch } from '../../shell/ui';
import styles from './stage.module.css';

export const consentText = (name: string) =>
  `I agree that speech in this call is processed to produce translation. ${name} is asked before translation starts.`;

export const plannedNote =
  'Planned capability, shown with a prepared conversation. Accuracy and privacy claims are not verified.';

export function Setup({ session }: { session: CallSession }) {
  const person = contactById(session.personId);
  const [kind, setKind] = useState<'voice' | 'ai'>('ai');
  const [agreed, setAgreed] = useState(false);
  const consentId = useId();
  const router = useRouter();
  const pathname = usePathname();
  const backToChat = () => {
    endCall();
    if (!pathname.startsWith('/chat')) router.push('/chat');
  };
  const start = () =>
    kind === 'ai' ? startTranslatedCall() : startCall(session.personId, 'voice');
  return (
    <div className={styles.setup} data-screen="setup">
      <header className={styles.innerBar}>
        <button type="button" aria-label="Back" onClick={endCall}>
          <Icon name="back" size={20} />
        </button>
        <p>Call {person.name}</p>
      </header>
      <div className={styles.setupBody}>
        <button type="button" className={styles.backToChat} onClick={backToChat}>
          <Icon name="back" size={16} />
          Back to chat
        </button>
        <div className={styles.setupHead}>
          <Avatar face={person} size={56} />
          <div>
            <h1>Call {person.name}</h1>
            <p>Choose how you want to talk.</p>
          </div>
        </div>
        <div className={styles.options} role="radiogroup" aria-label="Kind of call">
          {(
            [
              [
                'voice',
                'phone',
                'Standard call',
                'Voice or video, in the languages you each speak.',
              ],
              [
                'ai',
                'translate',
                'AI translation call (planned)',
                `Live captions and optional translated voice. ${person.first} must allow translation too.`,
              ],
            ] as const
          ).map(([id, icon, title, text]) => (
            <label key={id} className={styles.option} data-checked={kind === id || undefined}>
              <input
                type="radio"
                name="call-kind"
                value={id}
                checked={kind === id}
                onChange={() => setKind(id)}
              />
              <Icon name={icon} size={20} />
              <span>
                <strong>{title}</strong>
                <span>{text}</span>
              </span>
            </label>
          ))}
        </div>
        {kind === 'ai' ? (
          <div className={styles.translation}>
            <div className={styles.fields}>
              <Select
                label="You speak"
                value={session.yours}
                options={languages}
                onChange={(yours) => call.set({ yours })}
              />
              <Select
                label={`${person.first} speaks`}
                value={session.theirs}
                options={languages}
                onChange={(theirs) => call.set({ theirs })}
              />
              <Select<Captions>
                label="Captions"
                value={session.captions}
                options={['Both', 'Original', 'Translated']}
                onChange={(captions) => call.set({ captions })}
                className={styles.captionsField}
              />
            </div>
            <div className={styles.voiceRow}>
              <Switch
                label="Play translated voice"
                checked={session.voice}
                onChange={(voice) => call.set({ voice })}
              />
              <span aria-hidden="true">Play translated voice</span>
            </div>
            <label className={styles.consent} htmlFor={consentId}>
              <input
                id={consentId}
                type="checkbox"
                checked={agreed}
                onChange={(event) => setAgreed(event.target.checked)}
              />
              <span>{consentText(person.first)}</span>
            </label>
            <p className={styles.note}>{plannedNote}</p>
          </div>
        ) : null}
        <div className={styles.setupActions}>
          <Button kind="link" size="lg" className={styles.cancel} onClick={endCall}>
            Cancel
          </Button>
          <Button
            kind="primary"
            size="lg"
            icon={kind === 'ai' ? 'translate' : 'phone'}
            className={styles.startCall}
            disabled={kind === 'ai' && !agreed}
            onClick={start}
          >
            {kind === 'ai' ? 'Start AI call' : 'Start call'}
          </Button>
        </div>
      </div>
    </div>
  );
}
