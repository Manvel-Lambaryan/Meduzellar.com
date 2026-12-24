'use client';

/**
 * Privacy. Online status and search follow the real Messenger settings where they exist; the
 * same settings' other switches, who may reach you and blocked people stay below.
 */
import { useState } from 'react';
import { api, generalMessage, type ApiError } from '../(auth)/api';
import type { PrivacySettings, ProfileView } from '../chat/live/api';
import { Icon } from '../../components/shell/icons';
import { Switch } from '../../components/shell/ui';
import { myProfile } from '../../demo/profiles';
import { settingsStore } from '../../demo/settings';
import { PanelHead, Part, PreviewNote, Setting } from './panel';
import { Loading, NotSaved, Problem } from './parts';
import { BlockedCard, ContactCard } from './personal-live';
import { useSource, type Account } from './source';
import s from './settings.module.css';

type Choice = {
  title: string;
  text: string;
  checked: boolean;
  disabled?: boolean | undefined;
  change: (value: boolean) => void;
};

function Choices({ items }: { items: Choice[] }) {
  return (
    <ul className={s.rows}>
      {items.map((item) => (
        <Setting key={item.title} title={item.title} text={item.text}>
          <Switch
            label={item.title}
            checked={item.checked}
            disabled={item.disabled}
            onChange={item.change}
          />
        </Setting>
      ))}
    </ul>
  );
}

const cvNote = (
  <p className={s.lockNote}>
    <Icon name="lock" size={18} />
    Your CV stays private. Only an employer you apply to can see it, and only the version you
    choose.
  </p>
);

function useChoices() {
  const profile = myProfile.use();
  const settings = settingsStore.use();
  return {
    profile,
    settings,
    publicProfile: {
      title: 'Public professional profile',
      text: 'People outside your network can find and view it.',
      checked: profile.publicProfile,
      change: (value: boolean) => myProfile.set({ publicProfile: value }),
    },
    summary: {
      title: 'Share an activity summary',
      text: 'A weekly summary of your public activity.',
      checked: settings.activitySummary,
      change: (value: boolean) => settingsStore.set({ activitySummary: value }),
    },
  };
}

const online = {
  title: 'Show when you are online',
  text: 'Your connections see a green dot next to your name.',
};
const search = {
  title: 'Appear in search',
  text: 'Your name and headline show up in people search.',
};

function SamplePrivacy() {
  const { profile, settings, publicProfile, summary } = useChoices();
  return (
    <>
      <Choices
        items={[
          publicProfile,
          {
            ...online,
            checked: settings.online,
            change: (value) => settingsStore.set({ online: value }),
          },
          {
            ...search,
            checked: profile.searchable,
            change: (value) => myProfile.set({ searchable: value }),
          },
          summary,
        ]}
      />
      {cvNote}
      <Part title="Blocked people">
        <p>You haven’t blocked anyone. You can block someone from their profile.</p>
      </Part>
    </>
  );
}

const more: Array<{ key: keyof PrivacySettings; title: string; text: string }> = [
  { key: 'showLastSeen', title: 'Last seen', text: 'Contacts see when you were last online.' },
  { key: 'showTyping', title: 'Typing indicator', text: 'Contacts see when you are typing.' },
  {
    key: 'readReceipts',
    title: 'Read receipts',
    text: 'Contacts see when you have read their messages.',
  },
];

function LivePrivacy() {
  const { publicProfile, summary } = useChoices();
  const messenger = useSource<{ profile: ProfileView | null }>('/api/v1/messenger/profile');
  const [error, setError] = useState<ApiError | null>(null);
  const [saving, setSaving] = useState(false);
  if (messenger.state.kind === 'loading') return <Loading />;
  const profile = messenger.state.kind === 'live' ? messenger.state.data.profile : null;

  async function save(key: keyof PrivacySettings, value: boolean) {
    setSaving(true);
    setError(null);
    const result = await api<{ profile: ProfileView }>('/api/v1/messenger/settings', {
      method: 'PATCH',
      body: { [key]: value },
    });
    setSaving(false);
    if (result.ok) messenger.set({ profile: result.data.profile });
    else setError(result.error);
  }
  const live = (key: keyof PrivacySettings) => ({
    checked: profile?.[key] ?? false,
    disabled: !profile || saving,
    change: (value: boolean) => void save(key, value),
  });

  return (
    <>
      <Choices
        items={[
          // A real account's professional profile is private; nothing can make it public yet.
          { ...publicProfile, checked: false, disabled: true },
          { ...online, ...live('showOnline') },
          { ...search, ...live('discoverable') },
          summary,
        ]}
      />
      {error && <NotSaved error={null} text={`Not saved. ${generalMessage(error)}`} />}
      <PreviewNote />
      {cvNote}
      {messenger.state.kind === 'error' ? (
        <Problem
          error={messenger.state.error}
          status={messenger.state.status}
          retry={messenger.reload}
        />
      ) : !profile ? (
        <p className={s.partNote}>
          {messenger.state.kind === 'sample'
            ? 'Messaging settings aren’t available on this server.'
            : 'Open Messages to choose a username; your messaging settings then appear here.'}
        </p>
      ) : (
        <>
          <Part title="Messages" className={s.cards}>
            <Choices
              items={more.map((item) => ({
                title: item.title,
                text: item.text,
                ...live(item.key),
              }))}
            />
          </Part>
          <Part title="Who can reach me" className={s.cards}>
            <ContactCard />
          </Part>
          <Part title="Blocked people" className={s.cards}>
            <BlockedCard />
          </Part>
        </>
      )}
    </>
  );
}

export function Privacy({ account }: { account: Account }) {
  return (
    <>
      <PanelHead title="Privacy" text="Choose what other people can see." />
      {account.kind === 'live' ? <LivePrivacy /> : <SamplePrivacy />}
    </>
  );
}
