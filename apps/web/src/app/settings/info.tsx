'use client';

/**
 * Personal info. With an account service, the name comes from Identity and the username is the
 * public Messenger one (saved through its own route); email and city have no route here.
 */
import { useId, useState, type FormEvent } from 'react';
import { generalMessage } from '../(auth)/api';
import { call, type ProfileView } from '../chat/live/api';
import { initialsOf } from '../../components/shell/account';
import {
  Avatar,
  BottomBar,
  Button,
  Dialog,
  Field,
  LinkButton,
  ui,
} from '../../components/shell/ui';
import { toast } from '../../components/shell/toast';
import { myProfile } from '../../demo/profiles';
import { settingsStore } from '../../demo/settings';
import { PanelHead } from './panel';
import { Loading, Problem } from './parts';
import { useSource, type Account } from './source';
import s from './settings.module.css';

const usernamePattern = /^[a-z][a-z0-9_]{2,31}$/;

type Values = { name: string; username: string; email: string; city: string };

function ProfileCard({ name }: { name: string }) {
  return (
    <div className={s.profileCard}>
      <Avatar face={{ initials: initialsOf(name), tone: 'blue' }} />
      <div>
        <strong>Your professional profile</strong>
        <p>Headline, experience, skills, portfolio and CV.</p>
      </div>
      <LinkButton href="/network/me/edit" size="sm">
        Edit profile
      </LinkButton>
    </div>
  );
}

function InfoForm({
  values,
  change,
  notes,
  problem,
  dirty,
  saving,
  onSave,
  onChangeEmail,
}: {
  values: Values;
  change: (key: keyof Values) => ((value: string) => void) | undefined;
  notes: Partial<Record<keyof Values, string>>;
  problem: string | null;
  dirty: boolean;
  saving: boolean;
  onSave: () => void;
  onChangeEmail: () => void;
}) {
  const email = useId();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (dirty && !saving) onSave();
  };
  const field = (key: keyof Values) => ({
    value: values[key],
    readOnly: !change(key),
    onChange: (event: { target: { value: string } }) => change(key)?.(event.target.value),
  });
  return (
    <>
      <form id="personal-info" className={s.form} onSubmit={submit} noValidate>
        <Field label="Full name" autoComplete="name" hint={notes.name} {...field('name')} />
        <Field
          label="Username"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          hint={notes.username ?? 'Shown as @username on your profile.'}
          error={problem}
          {...field('username')}
        />
        <div className={`${ui.field} ${s.email}`}>
          <label htmlFor={email}>Email</label>
          <div>
            <span className={ui.box}>
              <input
                id={email}
                type="email"
                placeholder="Not shown here"
                aria-describedby={`${email}-hint`}
                {...field('email')}
              />
            </span>
            <Button size="lg" onClick={onChangeEmail}>
              Change
            </Button>
          </div>
          <p id={`${email}-hint`}>
            {notes.email ?? 'Changing it asks you to confirm with a code.'}
          </p>
        </div>
        <Field label="City" autoComplete="address-level2" hint={notes.city} {...field('city')} />
        <Button
          type="submit"
          kind="primary"
          size="lg"
          className={s.save}
          disabled={!dirty || saving}
        >
          Save changes
        </Button>
      </form>
      <ProfileCard name={values.name} />
      <BottomBar>
        <Button
          type="submit"
          form="personal-info"
          kind="primary"
          size="lg"
          disabled={!dirty || saving}
        >
          Save changes
        </Button>
      </BottomBar>
    </>
  );
}

/** Choosing a new email in the preview: an address, then the code sent to it. */
function EmailDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const close = () => {
    setEmail('');
    setCode('');
    setSent(false);
    setProblem(null);
    onClose();
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!sent) {
      if (!/^\S+@\S+\.\S+$/.test(email)) return setProblem('Enter a valid email address.');
      setProblem(null);
      return setSent(true);
    }
    if (!/^\d{6}$/.test(code)) return setProblem('Enter the 6 digits of the code.');
    settingsStore.set({ email });
    close();
    toast('Email changed in this preview. No message was sent.');
  };
  return (
    <Dialog open={open} onClose={close} title="Change email">
      <form className={s.dialogForm} onSubmit={submit} noValidate>
        {sent ? (
          <Field
            label="Code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            hint="This preview sends nothing. Enter any 6 digits."
            error={problem}
            value={code}
            onChange={(event) => setCode(event.target.value)}
          />
        ) : (
          <Field
            label="New email"
            type="email"
            autoComplete="email"
            error={problem}
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        )}
        <Button type="submit" kind="primary" size="lg">
          {sent ? 'Confirm' : 'Send code'}
        </Button>
      </form>
    </Dialog>
  );
}

function SampleInfo() {
  const profile = myProfile.use();
  const settings = settingsStore.use();
  const [draft, setDraft] = useState<Partial<Values>>({});
  const [changing, setChanging] = useState(false);
  const saved: Values = {
    name: profile.name,
    username: settings.username,
    email: settings.email,
    city: profile.location,
  };
  const values = { ...saved, ...draft };
  const dirty = (['name', 'username', 'city'] as const).some((key) => values[key] !== saved[key]);
  const [problem, setProblem] = useState<string | null>(null);
  const save = () => {
    const name = values.name.trim();
    const username = values.username.trim().replace(/^@/, '');
    if (!name) return toast('Enter your name.');
    if (!username) return setProblem('Choose a username.');
    myProfile.set({ name, location: values.city.trim() });
    settingsStore.set({ username });
    setDraft({});
    setProblem(null);
    toast('Saved in this preview.');
  };
  return (
    <>
      <InfoForm
        values={values}
        change={(key) =>
          key === 'email' ? undefined : (value) => setDraft({ ...draft, [key]: value })
        }
        notes={{}}
        problem={problem}
        dirty={dirty}
        saving={false}
        onSave={save}
        onChangeEmail={() => setChanging(true)}
      />
      <EmailDialog open={changing} onClose={() => setChanging(false)} />
    </>
  );
}

type OwnProfile = { displayName: string | null };

function LiveInfo() {
  const own = useSource<OwnProfile>('/api/v1/auth/account/profile');
  const messenger = useSource<{ profile: ProfileView | null }>('/api/v1/messenger/profile');
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (own.state.kind === 'loading' || messenger.state.kind === 'loading') return <Loading />;
  if (own.state.kind === 'error')
    return <Problem error={own.state.error} status={own.state.status} retry={own.reload} />;
  const profile = messenger.state.kind === 'live' ? messenger.state.data.profile : null;
  const name =
    (own.state.kind === 'live' ? own.state.data.displayName : null) ?? profile?.displayName ?? '';
  const username = profile?.username ?? '';
  const values: Values = { name, username: draft ?? username, email: '', city: '' };

  async function save() {
    if (!profile) return;
    const next = values.username.trim().replace(/^@/, '').toLowerCase();
    if (!usernamePattern.test(next))
      return setProblem('Use 3–32 letters, numbers or _, starting with a letter.');
    setSaving(true);
    setProblem(null);
    const result = await call<{ profile: ProfileView }>('messenger/profile', {
      method: 'PUT',
      body: {
        username: next,
        displayName: profile.displayName,
        discoverable: profile.discoverable,
        showLastSeen: profile.showLastSeen,
      },
    });
    setSaving(false);
    if (!result.ok)
      return setProblem(
        result.error.code === 'STATE_CONFLICT'
          ? 'That username is taken.'
          : `Not saved. ${generalMessage(result.error)}`,
      );
    messenger.set({ profile: result.data.profile });
    setDraft(null);
    toast('Username saved.');
  }

  return (
    <InfoForm
      values={values}
      change={(key) => (key === 'username' && profile ? setDraft : undefined)}
      notes={{
        name: 'Changing your name isn’t available yet.',
        ...(profile
          ? {}
          : {
              username:
                messenger.state.kind === 'live'
                  ? 'Open Messages to choose a username first.'
                  : 'Usernames aren’t available on this server.',
            }),
        email: 'Your email address is not sent to this page.',
        city: 'Your city isn’t saved to your account yet.',
      }}
      problem={problem}
      dirty={values.username !== username}
      saving={saving}
      onSave={() => void save()}
      onChangeEmail={() => toast('Changing your email isn’t available yet.')}
    />
  );
}

export function PersonalInfo({ account }: { account: Account }) {
  return (
    <>
      <PanelHead
        title="Personal info"
        text="Used for your account. Your public professional profile is edited separately."
      />
      {account.kind === 'live' ? <LiveInfo /> : <SampleInfo />}
    </>
  );
}
