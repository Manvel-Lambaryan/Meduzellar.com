'use client';

import { useState, type FormEvent } from 'react';
import styles from './early-access.module.css';

type State = 'idle' | 'sending' | 'done' | 'invalid' | 'error';

const consentNotice = 'We’ll only use your email to notify you at launch.';

const messages: Record<State, string> = {
  idle: consentNotice,
  sending: 'Sending…',
  done: 'You’re on the list. We’ll email you at launch.',
  invalid: 'Please enter a valid email address.',
  error: 'Something went wrong. Please try again in a moment.',
};

/**
 * Early-access registration. Posts to POST /api/early-access, which stores
 * the address in notifications.early_access_signup. Submitting is the consent
 * described by the notice under the field.
 */
export function EarlyAccess({ className }: { className?: string | undefined }) {
  const [state, setState] = useState<State>('idle');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (state === 'sending') return;
    const data = new FormData(event.currentTarget);
    const email = String(data.get('email') ?? '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setState('invalid');
      return;
    }
    setState('sending');
    try {
      const response = await fetch('/api/early-access', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, consent: true, website: String(data.get('website') ?? '') }),
      });
      if (response.ok) {
        setState('done');
        return;
      }
      const body = (await response.json().catch(() => null)) as { error?: string } | null;
      setState(body?.error === 'invalid_email' ? 'invalid' : 'error');
    } catch {
      setState('error');
    }
  }

  const done = state === 'done';

  return (
    <div className={className}>
      <form
        className={styles.form}
        aria-label="Early access"
        aria-describedby="early-access-status"
        noValidate
        onSubmit={submit}
      >
        <fieldset className={styles.fields} disabled={state === 'sending' || done}>
          <span className={styles.inputWrap}>
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
            >
              <rect x="2.5" y="5" width="19" height="14" rx="2" />
              <path d="m3 7 9 6 9-6m-18 11 6-6m12 6-6-6" />
            </svg>
            <input
              className={styles.email}
              type="email"
              name="email"
              aria-label="Email address"
              aria-invalid={state === 'invalid' || undefined}
              autoComplete="email"
              inputMode="email"
              maxLength={254}
              required
              placeholder="Enter your email for early access"
              onInput={() => state === 'invalid' && setState('idle')}
            />
          </span>
          <span className={styles.trap} aria-hidden="true">
            <label>
              Website
              <input type="text" name="website" tabIndex={-1} autoComplete="off" />
            </label>
          </span>
          <button className={styles.send} type="submit">
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M5 10a7 7 0 0 1 14 0v5l2 3H3l2-3zm5 11h4" />
            </svg>
            Notify Me
          </button>
        </fieldset>
        <p
          id="early-access-status"
          className={styles.status}
          role="status"
          aria-live="polite"
          data-state={state}
        >
          {messages[state]}
        </p>
      </form>
    </div>
  );
}
