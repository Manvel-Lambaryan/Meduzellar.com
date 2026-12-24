'use client';

/** The interface language (English today), call languages, and the real regional formats. */
import { useState } from 'react';
import { Button, Dialog, Select } from '../../components/shell/ui';
import { toast } from '../../components/shell/toast';
import { callLanguages } from '../../demo/calls';
import { languages as spoken } from '../../demo/call-data';
import { PanelHead, Part } from './panel';
import { RegionCard } from './personal-live';
import type { Account } from './source';
import s from './settings.module.css';

const interfaces = [
  { id: 'en', name: 'English', note: 'Current', lang: 'en' },
  { id: 'hy', name: 'Հայերեն', note: 'Planned', lang: 'hy' },
  { id: 'ru', name: 'Русский', note: 'Planned', lang: 'ru' },
];

function CallLanguages({ open, onClose }: { open: boolean; onClose: () => void }) {
  const saved = callLanguages.use();
  const [draft, setDraft] = useState<Partial<typeof saved>>({});
  const values = { ...saved, ...draft };
  const close = () => {
    setDraft({});
    onClose();
  };
  return (
    <Dialog
      open={open}
      onClose={close}
      title="Call languages"
      footer={
        <Button
          kind="primary"
          size="md"
          onClick={() => {
            callLanguages.set(values);
            close();
            toast('Used for your next translated call.');
          }}
        >
          Save
        </Button>
      }
    >
      <Select
        label="You speak"
        value={values.yours}
        options={spoken}
        onChange={(yours) => setDraft({ ...draft, yours })}
      />
      <Select
        label="They speak"
        value={values.theirs}
        options={spoken}
        onChange={(theirs) => setDraft({ ...draft, theirs })}
      />
    </Dialog>
  );
}

export function Language({ account }: { account: Account }) {
  const [choosing, setChoosing] = useState(false);
  return (
    <>
      <PanelHead title="Language" text="The interface language for Meduzellar." />
      <fieldset className={s.languages}>
        <legend className={s.unseen}>Interface language</legend>
        {interfaces.map((item) => (
          <label key={item.id}>
            <input
              type="radio"
              name="interface-language"
              value={item.id}
              checked={item.id === 'en'}
              disabled={item.note === 'Planned'}
              readOnly
            />
            <span lang={item.lang}>{item.name}</span>
            <span>{item.note}</span>
          </label>
        ))}
      </fieldset>
      <p className={s.languageNote}>
        Call translation has its own language settings.{' '}
        {/* A span, not a button, so the words can wrap with the sentence. */}
        <span
          role="button"
          tabIndex={0}
          onClick={() => setChoosing(true)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            event.preventDefault();
            setChoosing(true);
          }}
        >
          Choose call languages
        </span>
      </p>
      <CallLanguages open={choosing} onClose={() => setChoosing(false)} />
      {account.kind === 'live' && (
        <Part title="Region & formatting" className={s.cards}>
          <RegionCard />
        </Part>
      )}
    </>
  );
}
