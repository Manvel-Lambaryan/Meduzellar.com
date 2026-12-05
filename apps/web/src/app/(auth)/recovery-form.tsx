'use client';

import { useRouter } from 'next/navigation';
import { useId, useRef, useState, type FormEvent } from 'react';
import { CodeField, Steps, type Step } from './account-parts';
import { api, codeMessage, fieldMessages, generalMessage } from './api';
import { AuthSwitchLink } from './auth-shell';
import { useBotCheck } from './bot-check';
import styles from './auth.module.css';
import {
  emailError,
  emailMaxLength,
  Field,
  focusFirstError,
  inputProps,
  passwordMaxBytes,
  passwordMin,
  PasswordToggle,
  Status,
  type Errors,
} from './form-parts';

type Stage = 'email' | 'reset' | 'done';

const stages: Array<{ key: Stage; label: string }> = [
  { key: 'email', label: 'Verify email' },
  { key: 'reset', label: 'Reset password' },
  { key: 'done', label: 'Done' },
];

/**
 * DSG-19 account recovery by 6-digit email code (G-6). The answer to "send code" is the
 * same whether or not the address has an account; the code works only in this browser.
 */
export function RecoveryForm() {
  const id = useId();
  const router = useRouter();
  const heading = useRef<HTMLHeadingElement>(null);
  const bot = useBotCheck('recovery');
  const [stage, setStage] = useState<Stage>('email');
  const [errors, setErrors] = useState<Errors>({});
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const field = {
    email: `${id}email`,
    code: `${id}code`,
    password: `${id}password`,
    confirm: `${id}confirm`,
  };

  const steps: Step[] = stages.map((item, index) => {
    const current = stages.findIndex((entry) => entry.key === stage);
    return {
      key: item.key,
      label: item.label,
      state: index < current || stage === 'done' ? 'done' : index === current ? 'current' : 'todo',
    };
  });

  function goTo(next: Stage) {
    setStage(next);
    window.setTimeout(() => heading.current?.focus({ preventScroll: true }), 0);
  }

  async function sendCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const email = String(new FormData(form).get(field.email) ?? '').trim();
    const next: Errors = { [field.email]: emailError(email) };
    setErrors(next);
    if (next[field.email]) {
      focusFirstError(form, next);
      return;
    }
    if (busy) return;
    setBusy(true);
    const botToken = await bot.token();
    if (botToken === null) {
      setBusy(false);
      setStatus(generalMessage({ code: 'BOT_CHECK_FAILED' }));
      return;
    }
    const result = await api('recovery', { body: { email }, botToken });
    bot.reset();
    setBusy(false);
    if (!result.ok) {
      setStatus(generalMessage(result.error));
      return;
    }
    setStatus('If an account uses this email, we sent it a code.');
    goTo('reset');
  }

  async function reset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const password = String(data.get(field.password) ?? '');
    const confirm = String(data.get(field.confirm) ?? '');
    const next: Errors = {
      [field.code]: /^\d{6}$/.test(code) ? undefined : 'Enter the 6-digit code.',
      [field.password]: !password
        ? 'Create a password.'
        : password.length < passwordMin
          ? `Use at least ${passwordMin} characters.`
          : new TextEncoder().encode(password).length > passwordMaxBytes
            ? 'This password is too long.'
            : undefined,
      [field.confirm]: confirm === password ? undefined : 'The passwords do not match.',
    };
    setErrors(next);
    if (Object.values(next).some(Boolean)) {
      focusFirstError(form, next);
      return;
    }
    if (busy) return;
    setBusy(true);
    const result = await api<{ signedIn: boolean }>('recovery/complete', {
      body: { challenge: code, newPassword: password },
    });
    if (result.ok && result.data?.signedIn) {
      // This browser is signed in; every other device was signed out.
      router.push('/account/complete');
      return;
    }
    setBusy(false);
    if (result.ok) {
      setStatus('');
      goTo('done');
      return;
    }
    const passwordProblem = result.error.fields?.find((problem) => problem.field === 'newPassword');
    const fieldErrors: Errors = passwordProblem
      ? { [field.password]: fieldMessages[passwordProblem.code] ?? 'Choose a different password.' }
      : result.error.code === 'VALIDATION_FAILED' || result.error.code === 'STATE_CONFLICT'
        ? { [field.code]: codeMessage(result.error) }
        : {};
    if (Object.keys(fieldErrors).length) {
      setErrors(fieldErrors);
      focusFirstError(form, fieldErrors);
      return;
    }
    setStatus(generalMessage(result.error));
  }

  const titles: Record<Stage, { title: string; text: string }> = {
    email: {
      title: 'Reset your password',
      text: 'Enter your email and we’ll send you a 6-digit code.',
    },
    reset: {
      title: 'Choose a new password',
      text: 'Enter the code from your email and a new password.',
    },
    done: {
      title: 'Password changed',
      text: 'You were signed out on every device. Sign in with your new password.',
    },
  };

  return (
    <>
      <header className={styles.heading}>
        <h1 tabIndex={-1} ref={heading}>
          {titles[stage].title}
        </h1>
        <p>{titles[stage].text}</p>
      </header>
      <Steps steps={steps} label="Password reset progress" />

      {stage === 'email' ? (
        <form
          className={styles.form}
          noValidate
          onSubmit={(event) => void sendCode(event)}
          aria-busy={busy || undefined}
        >
          <Field id={field.email} label="Email address" icon="mail" error={errors[field.email]}>
            <input
              {...inputProps(field.email, errors[field.email])}
              type="email"
              autoComplete="email"
              inputMode="email"
              maxLength={emailMaxLength}
              placeholder="Enter your email"
              required
            />
          </Field>
          {bot.view}
          <button type="submit" className={styles.primary} disabled={busy}>
            Send code
          </button>
        </form>
      ) : null}

      {stage === 'reset' ? (
        <form
          className={styles.form}
          noValidate
          onSubmit={(event) => void reset(event)}
          aria-busy={busy || undefined}
        >
          <CodeField
            id={field.code}
            label="Code from your email"
            value={code}
            onChange={setCode}
            error={errors[field.code]}
          />
          <Field
            id={field.password}
            label="New password"
            icon="lock"
            error={errors[field.password]}
            trailing={
              <PasswordToggle
                visible={showPassword}
                controls={field.password}
                onToggle={() => setShowPassword((value) => !value)}
              />
            }
          >
            <input
              {...inputProps(field.password, errors[field.password])}
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              minLength={passwordMin}
              placeholder="At least 12 characters"
              required
            />
          </Field>
          <Field
            id={field.confirm}
            label="Confirm new password"
            icon="lock"
            error={errors[field.confirm]}
          >
            <input
              {...inputProps(field.confirm, errors[field.confirm])}
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              placeholder="Repeat the password"
              required
            />
          </Field>
          <button type="submit" className={styles.primary} disabled={busy}>
            Reset password
          </button>
          <button type="button" className={styles.textButton} onClick={() => goTo('email')}>
            Send a new code
          </button>
        </form>
      ) : null}

      <Status message={status} />
      <p className={styles.switch}>
        <AuthSwitchLink href="/login">Back to Sign in</AuthSwitchLink>
      </p>
    </>
  );
}
