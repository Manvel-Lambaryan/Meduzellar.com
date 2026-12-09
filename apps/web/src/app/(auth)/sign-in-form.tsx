'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { activeDestination } from '../../components/professional-profile';
import { CodeField } from './account-parts';
import { api, codeMessage, fieldMessages, generalMessage, type AccountStatus } from './api';
import { AuthSwitchLink } from './auth-shell';
import styles from './auth.module.css';
import {
  emailError,
  emailMaxLength,
  Field,
  focusFirstError,
  inputProps,
  PasswordToggle,
  SocialProviders,
  Status,
  type Errors,
} from './form-parts';

type LinkState = { provider: string; codeSent: boolean };

/**
 * Where a signed-in person goes: an active account to the home page, an account that still
 * needs steps (email code, phone, terms) to Complete your account.
 */
async function destinationAfterSignIn() {
  const result = await api<AccountStatus>('account');
  return result.ok && result.data.state === 'ACTIVE' ? activeDestination() : '/account/complete';
}

const providerNames: Record<string, string> = { google: 'Google', github: 'GitHub' };

/** Reads the outcome the API's OAuth callback put in the URL (303 → /login?outcome=…). */
function useOAuthOutcome(setStatus: (message: string) => void) {
  const [link, setLink] = useState<LinkState | null>(null);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const outcome = params.get('outcome');
    if (outcome === 'link_required') {
      setLink({
        provider: providerNames[params.get('provider') ?? ''] ?? 'your provider',
        codeSent: false,
      });
    } else if (outcome === 'email_unavailable') {
      const name = providerNames[params.get('provider') ?? ''] ?? 'Your provider';
      setStatus(
        `${name} didn’t share a verified email address. Verify an email in your ${name} settings, then try again, or sign up with email.`,
      );
    } else if (outcome === 'failed') {
      setStatus('Sign-in with your provider didn’t complete. Try again.');
    } else if (outcome === 'expired') {
      setStatus('Your session has ended. Sign in again.');
    }
    if (outcome) window.history.replaceState(null, '', window.location.pathname);
  }, [setStatus]);
  return [link, setLink] as const;
}

export function SignInForm() {
  const id = useId();
  const router = useRouter();
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useOAuthOutcome(setStatus);
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string>();
  const codeRef = useRef<HTMLDivElement>(null);
  const emailId = `${id}email`;
  const passwordId = `${id}password`;
  const codeId = `${id}code`;

  async function finishLink(body: { code?: string }) {
    const result = await api<{ linked: true }>('links/pending/confirm', { body });
    if (result.ok) {
      router.push(await destinationAfterSignIn());
      return true;
    }
    if (body.code) {
      setCodeError(codeMessage(result.error));
      codeRef.current?.querySelector('input')?.focus();
    } else {
      setStatus(
        'You’re signed in, but linking didn’t complete. Start again from the provider button.',
      );
    }
    return false;
  }

  async function sendLinkCode() {
    if (busy) return;
    setBusy(true);
    const result = await api('links/pending/proof', { body: {} });
    setBusy(false);
    if (!result.ok) {
      setStatus(generalMessage(result.error));
      return;
    }
    setLink((current) => (current ? { ...current, codeSent: true } : current));
    setStatus('If this account can be linked, we sent a code to its email.');
  }

  async function confirmLinkCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!/^\d{6}$/.test(code)) {
      setCodeError('Enter the 6-digit code.');
      return;
    }
    setBusy(true);
    setCodeError(undefined);
    await finishLink({ code });
    setBusy(false);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const next: Errors = {
      [emailId]: emailError(String(data.get(emailId) ?? '')),
      [passwordId]: String(data.get(passwordId) ?? '') ? undefined : 'Enter your password.',
    };
    setErrors(next);
    if (Object.values(next).some(Boolean)) {
      setStatus('');
      focusFirstError(form, next);
      return;
    }
    if (busy) return;
    setBusy(true);
    setStatus('Signing in…');
    const result = await api('sessions', {
      body: {
        email: String(data.get(emailId) ?? '').trim(),
        password: String(data.get(passwordId) ?? ''),
      },
    });
    if (!result.ok) {
      setBusy(false);
      if (result.status === 401) {
        setStatus('Email or password is incorrect.');
        form.ownerDocument.getElementById(emailId)?.focus();
      } else if (result.error.fields?.some((problem) => problem.code === 'ACCOUNT_UNAVAILABLE')) {
        setStatus(fieldMessages.ACCOUNT_UNAVAILABLE!);
      } else {
        setStatus(generalMessage(result.error));
      }
      return;
    }
    if (link && !(await finishLink({}))) {
      setBusy(false);
      return;
    }
    router.push(await destinationAfterSignIn());
  }

  return (
    <>
      <header className={styles.heading}>
        <h1 tabIndex={-1}>Sign in</h1>
        <p>Continue to your Meduzellar account</p>
      </header>
      {link ? (
        <div className={styles.notice} role="region" aria-label="Link your account">
          <p>
            An account with this email already exists. To link {link.provider}, sign in below or
            confirm with a code sent to that account’s email.
          </p>
          {link.codeSent ? (
            <form
              className={styles.form}
              noValidate
              onSubmit={(event) => void confirmLinkCode(event)}
            >
              <div ref={codeRef}>
                <CodeField
                  id={codeId}
                  label="Code from your email"
                  value={code}
                  onChange={setCode}
                  error={codeError}
                />
              </div>
              <button type="submit" className={styles.primary} disabled={busy}>
                Link {link.provider}
              </button>
            </form>
          ) : (
            <button type="button" className={styles.textButton} onClick={() => void sendLinkCode()}>
              Email me a code instead
            </button>
          )}
        </div>
      ) : null}
      <form
        className={styles.form}
        data-variant="sign-in"
        noValidate
        onSubmit={(event) => void submit(event)}
        aria-busy={busy || undefined}
      >
        <Field id={emailId} label="Email" icon="mail" error={errors[emailId]}>
          <input
            {...inputProps(emailId, errors[emailId])}
            type="email"
            autoComplete="email"
            inputMode="email"
            maxLength={emailMaxLength}
            placeholder="Enter your email"
            required
          />
        </Field>
        <Field
          id={passwordId}
          label="Password"
          icon="lock"
          error={errors[passwordId]}
          trailing={
            <PasswordToggle
              visible={showPassword}
              controls={passwordId}
              onToggle={() => setShowPassword((value) => !value)}
            />
          }
        >
          <input
            {...inputProps(passwordId, errors[passwordId])}
            type={showPassword ? 'text' : 'password'}
            autoComplete="current-password"
            placeholder="Enter your password"
            required
          />
        </Field>
        <button
          type="button"
          className={styles.textButton}
          onClick={() => router.push('/account/recovery')}
        >
          Forgot password?
        </button>
        <button type="submit" className={styles.primary}>
          Sign in
        </button>
        <Status message={status} />
        <SocialProviders onSelect={setStatus} />
        <p className={styles.switch}>
          Don’t have an account? <AuthSwitchLink href="/register">Sign up</AuthSwitchLink>
        </p>
      </form>
    </>
  );
}
