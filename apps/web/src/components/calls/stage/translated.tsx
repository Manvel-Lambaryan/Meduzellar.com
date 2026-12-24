'use client';

/** The planned AI translation call, with its prepared Armenian and English conversation. */
import { useState } from 'react';
import {
  call,
  endCall,
  minimizeCall,
  nextPhrase,
  setCallKind,
  type CallSession,
  type Captions,
} from '../../../demo/calls';
import { contactById, languages, phrases, type Phrase } from '../../../demo/call-data';
import { me } from '../../../demo/people';
import { usePhone } from '../../shell/account-menu';
import { Icon } from '../../shell/icons';
import { Avatar, Button, Select, Switch } from '../../shell/ui';
import { Devices } from './dialogs';
import { CallTime, Control, Wave } from './parts';
import { plannedNote } from './setup';
import styles from './stage.module.css';

const captionChoices: Captions[] = ['Both', 'Original', 'Translated'];

function CaptionChips({ session }: { session: CallSession }) {
  return (
    <div className={styles.captionChips} role="group" aria-label="Captions">
      {captionChoices.map((choice) => (
        <button
          key={choice}
          type="button"
          aria-pressed={session.captions === choice}
          onClick={() => call.set({ captions: choice })}
        >
          {choice}
        </button>
      ))}
    </div>
  );
}

/** Each line carries the language it is written in, whatever the pickers say. */
function Line({
  text,
  language,
  kind,
  coded,
}: {
  text: string;
  language: 'hy' | 'en';
  kind: 'original' | 'translated';
  coded: boolean;
}) {
  return (
    <p className={styles[kind]}>
      {coded ? <span className={styles.code}>{language === 'hy' ? 'HY' : 'EN'}</span> : null}
      <span lang={language}>{text}</span>
    </p>
  );
}

function Transcript({ session, coded }: { session: CallSession; coded: boolean }) {
  const person = contactById(session.personId);
  const shown = phrases.slice(0, session.phrases);
  return (
    <ol className={styles.transcript} aria-label="Captions of the call" aria-live="polite">
      {shown.map((phrase: Phrase) => {
        const mine = phrase.from === 'you';
        return (
          <li key={phrase.original} data-mine={mine || undefined}>
            <strong>{mine ? 'You' : person.first}</strong>
            {session.captions !== 'Translated' ? (
              <Line
                text={phrase.original}
                language={mine ? 'hy' : 'en'}
                kind="original"
                coded={coded}
              />
            ) : null}
            {session.captions !== 'Original' ? (
              <Line
                text={phrase.translated}
                language={mine ? 'en' : 'hy'}
                kind="translated"
                coded={coded}
              />
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

export function Translated({ session }: { session: CallSession }) {
  const phone = usePhone();
  const [devices, setDevices] = useState(false);
  const person = contactById(session.personId);
  const intro = `You speak ${session.yours}, ${person.first} speaks ${session.theirs}. ${person.first} allowed translation.`;
  const listening = session.translating ? 'Listening' : 'Paused';
  const mute = () => call.set({ muted: !session.muted });

  if (phone)
    return (
      <div className={styles.aiPhone} data-screen="translated">
        <header className={styles.aiPhoneBar}>
          <button type="button" aria-label="Minimize" onClick={minimizeCall}>
            <Icon name="back" size={20} />
          </button>
          <div>
            <h1>{person.name}</h1>
            <p>
              AI translation call, <CallTime since={session.connectedAt} />
            </p>
          </div>
          <span className={styles.listening} data-off={!session.translating || undefined}>
            {listening}
          </span>
        </header>
        <div className={styles.aiIntro}>
          <p>{intro}</p>
          <CaptionChips session={session} />
        </div>
        <div className={styles.aiScroll}>
          <Transcript session={session} coded={false} />
          <p className={styles.caution}>
            Translation may be wrong. Check important details with {person.first}.
          </p>
        </div>
        <footer className={styles.aiPhoneControls}>
          <button type="button" aria-label="Mute" aria-pressed={session.muted} onClick={mute}>
            <Icon name={session.muted ? 'micOff' : 'mic'} size={20} />
          </button>
          <button
            type="button"
            aria-label="Speaker"
            aria-pressed={session.speaker}
            onClick={() => call.set({ speaker: !session.speaker })}
          >
            <Icon name="speaker" size={20} />
          </button>
          <button type="button" aria-label="End call" data-tone="end" onClick={endCall}>
            <Icon name="phoneDown" size={20} />
          </button>
        </footer>
      </div>
    );

  return (
    <div className={styles.ai} data-screen="translated">
      <section className={styles.aiStage} aria-labelledby="ai-call-title">
        <header>
          <h1 id="ai-call-title">AI translation call with {person.name}</h1>
          <span className={styles.connected}>Connected</span>
          <strong className={styles.time}>
            <CallTime since={session.connectedAt} />
          </strong>
          <p>{intro}</p>
        </header>
        <ul className={styles.aiTiles}>
          <li className={styles.tile}>
            <span>
              <Avatar face={person} size={64} />
              <Wave />
            </span>
            <span className={styles.name}>
              {person.name}, {session.theirs}
            </span>
          </li>
          <li className={styles.tile}>
            <span>
              <Avatar face={me} size={64} />
            </span>
            <span className={styles.name}>You, {session.yours}</span>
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
            icon="translate"
            label="Translation"
            pressed={session.translating}
            onClick={() => call.set({ translating: !session.translating })}
          />
          <Control icon="sun" label="Devices" onClick={() => setDevices(true)} />
          <Control icon="phone" label="Standard" onClick={() => setCallKind('voice')} />
          <Control icon="phoneDown" label="End" tone="end" wide onClick={endCall} />
        </div>
      </section>
      <aside className={styles.translationPanel} aria-label="Live translation">
        <header>
          <h2>Live translation</h2>
          <span
            className={styles.listening}
            data-off={!session.translating || undefined}
            role="status"
          >
            {listening}
          </span>
          <span className={styles.onLabel} aria-hidden="true">
            {session.translating ? 'On' : 'Off'}
          </span>
          <Switch
            label="Live translation"
            checked={session.translating}
            onChange={(translating) => call.set({ translating })}
          />
        </header>
        <div className={styles.languages}>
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
          <div>
            <span aria-hidden="true">Captions</span>
            <CaptionChips session={session} />
          </div>
          <div className={styles.voiceRow}>
            <Switch
              label="Play translated voice"
              checked={session.voice}
              onChange={(voice) => call.set({ voice })}
            />
            <span aria-hidden="true">Play translated voice</span>
          </div>
        </div>
        <Transcript session={session} coded />
        <footer>
          <p>{plannedNote}</p>
          <Button
            disabled={session.phrases >= phrases.length || !session.translating}
            onClick={nextPhrase}
          >
            Preview: next phrase
          </Button>
        </footer>
      </aside>
      <Devices open={devices} onClose={() => setDevices(false)} />
    </div>
  );
}
