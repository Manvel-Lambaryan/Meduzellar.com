'use client';

/** Security. Sign-in alerts and the password follow the account service where it exists. */
import { useState, type FormEvent } from 'react';
import { Icon } from '../../components/shell/icons';
import { Button, Dialog, Field, LinkButton, Switch, Tag } from '../../components/shell/ui';
import { toast } from '../../components/shell/toast';
import { settingsStore } from '../../demo/settings';
import { PanelHead, Part, PreviewNote, Setting } from './panel';
import { NotSaved, Problem } from './parts';
import { PasswordForm, savePreferences, staleText, type Preferences } from './personal-live';
import { useSource, type Account } from './source';
import type { ApiError } from '../(auth)/api';
import s from './settings.module.css';

/** Turning on two-step sign-in in the preview. No secret is made and nothing is sent. */
function SetupDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [code, setCode] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const close = () => {
    setCode('');
    setProblem(null);
    onClose();
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!/^\d{6}$/.test(code)) return setProblem('Enter the 6 digits from your app.');
    settingsStore.set({ twoStep: true });
    close();
    toast('Two-step verification is on in this preview.');
  };
  return (
    <Dialog open={open} onClose={close} title="Set up two-step verification">
      <form className={s.dialogForm} onSubmit={submit} noValidate>
        <p>Add Meduzellar in your authenticator app, then enter the code it shows.</p>
        <Field
          label="6-digit code"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          hint="This preview makes no secret. Enter any 6 digits."
          error={problem}
          value={code}
          onChange={(event) => setCode(event.target.value)}
        />
        <Button type="submit" kind="primary" size="lg">
          Turn on
        </Button>
      </form>
    </Dialog>
  );
}

function TwoStep({ on, action }: { on: boolean; action: () => void }) {
  return (
    <Setting
      title="Two-step verification"
      text="A code from an authenticator app when you sign in."
    >
      <span className={s.stacked}>
        <Tag tone={on ? 'ok' : 'plain'}>{on ? 'On' : 'Off'}</Tag>
        <Button className={s.rowButton} onClick={action}>
          {on ? 'Turn off' : 'Set up'}
        </Button>
      </span>
    </Setting>
  );
}

const resetLabel = (
  <>
    <span className={s.deskOnly}>Send reset link</span>
    <span className={s.phoneOnly}>Send link</span>
  </>
);

function SampleSecurity() {
  const settings = settingsStore.use();
  const [setting, setSetting] = useState(false);
  const warn = !settings.signedOut.includes('windows');
  return (
    <>
      <ul className={s.rows}>
        <TwoStep
          on={settings.twoStep}
          action={() => {
            if (!settings.twoStep) return setSetting(true);
            settingsStore.set({ twoStep: false });
            toast('Two-step verification is off in this preview.');
          }}
        />
        <Setting title="Sign-in alerts" text="We notify you about sign-ins on new devices.">
          <Switch
            label="Sign-in alerts"
            checked={settings.signInAlerts}
            onChange={(value) => settingsStore.set({ signInAlerts: value })}
          />
        </Setting>
        <Setting title="Password" text={`We email a reset link to ${settings.email}.`}>
          <Button
            className={s.rowButton}
            disabled={settings.resetSent}
            onClick={() => {
              settingsStore.set({ resetSent: true });
              toast('This preview sends no email.');
            }}
          >
            {settings.resetSent ? 'Link sent' : resetLabel}
          </Button>
        </Setting>
      </ul>
      {warn && (
        <div className={s.warning} role="note">
          <Icon name="warning" size={20} />
          <div>
            <strong>New sign-in on a Windows device</strong>
            <p>Yesterday. If this was not you, sign it out and reset your password.</p>
          </div>
          <LinkButton href="/settings#personal/sessions">Review sessions</LinkButton>
        </div>
      )}
      <SetupDialog open={setting} onClose={() => setSetting(false)} />
    </>
  );
}

function LiveSecurity({ hasPassword }: { hasPassword: boolean }) {
  const prefs = useSource<Preferences>('account/preferences');
  const [error, setError] = useState<ApiError | null>(null);
  const [text, setText] = useState<string | null>(null);

  async function alerts(value: boolean) {
    if (prefs.state.kind !== 'live') return;
    setError(null);
    setText(null);
    const result = await savePreferences(prefs.state.data, { signInAlerts: value });
    if (result.ok) prefs.set(result.data);
    else if (result.status === 409) {
      setText(staleText);
      prefs.reload();
    } else setError(result.error);
  }

  return (
    <>
      <ul className={s.rows}>
        <TwoStep on={false} action={() => toast('Two-step verification isn’t available yet.')} />
        <Setting title="Sign-in alerts" text="We notify you about sign-ins on new devices.">
          <Switch
            label="Sign-in alerts"
            checked={prefs.state.kind === 'live' && prefs.state.data.signInAlerts}
            disabled={prefs.state.kind !== 'live'}
            onChange={(value) => void alerts(value)}
          />
        </Setting>
        <Setting title="Password" text="We email a reset link to your account address.">
          <LinkButton href="/account/recovery" className={s.rowButton}>
            {resetLabel}
          </LinkButton>
        </Setting>
      </ul>
      {prefs.state.kind === 'error' && (
        <Problem error={prefs.state.error} status={prefs.state.status} retry={prefs.reload} />
      )}
      {prefs.state.kind === 'sample' && (
        <p className={s.partNote}>Sign-in alerts aren’t available on this server.</p>
      )}
      <NotSaved error={error} text={text} />
      <PreviewNote />
      {hasPassword ? (
        <Part title="Change password" className={s.cards}>
          <PasswordForm />
        </Part>
      ) : (
        <p className={s.partNote}>
          You sign in with Google or GitHub, so this account has no password to change.
        </p>
      )}
    </>
  );
}

export function Security({ account }: { account: Account }) {
  return (
    <>
      <PanelHead title="Security" text="Keep your account safe." />
      {account.kind === 'live' ? (
        <LiveSecurity hasPassword={account.status.hasPassword} />
      ) : (
        <SampleSecurity />
      )}
    </>
  );
}
