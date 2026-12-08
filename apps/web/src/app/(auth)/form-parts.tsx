'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { readWorkspaceIntent } from '../../components/workspace-intent';
import { api, generalMessage, identityConfig, refreshIdentityConfig } from './api';
import { useAuthProgress } from './auth-shell';
import styles from './auth.module.css';

/*
 * B-01 Identity (docs/architecture/B01_AUTHORIZATION_RECORD_2026-12-05.md): the forms
 * validate locally, then call the same-origin Identity API. The browser never decides
 * uniqueness, verification or access; the API does.
 */

// registerAccount contract: password of at least 12 characters and at most 128 bytes.
export const passwordMin = 12;
export const passwordMaxBytes = 128;
export const emailMaxLength = 254;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type Errors = Partial<Record<string, string>>;

export function emailError(value: string) {
  const email = value.trim();
  if (!email) return 'Enter your email address.';
  if (email.length > emailMaxLength || !emailPattern.test(email)) {
    return 'Enter a valid email address, like name@example.com.';
  }
  return undefined;
}

// Errors are listed in field order; focus by id because React has not rendered aria-invalid yet.
export function focusFirstError(form: HTMLFormElement, errors: Errors) {
  const first = Object.keys(errors).find((key) => errors[key]);
  if (first) form.ownerDocument.getElementById(first)?.focus();
}

export const icons = {
  briefcase: (
    <>
      <rect x="3.5" y="7.5" width="17" height="12" rx="2" />
      <path d="M9 7.5V5.5h6v2M3.5 12.5h17" />
    </>
  ),
  mail: <path d="M3.5 6.5h17v11h-17zM4 7l8 6 8-6" />,
  lock: (
    <>
      <rect x="5" y="10.5" width="14" height="10" rx="2" />
      <path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8" r="3.75" />
      <path d="M4.75 20a7.25 7.25 0 0 1 14.5 0" />
    </>
  ),
  phone: (
    <path d="M6.6 3.5h2.6l1.4 4-2 1.3a10.5 10.5 0 0 0 6.6 6.6l1.3-2 4 1.4v2.6a2 2 0 0 1-2.2 2A16.5 16.5 0 0 1 4.6 5.7a2 2 0 0 1 2-2.2Z" />
  ),
  building: (
    <>
      <path d="M5 20.5V4.5h10v16M15 9.5h4v11M3.5 20.5h17" />
      <path d="M8 8h1m2 0h1M8 11.5h1m2 0h1M8 15h1m2 0h1" />
    </>
  ),
  eye: (
    <>
      <path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="2.75" />
    </>
  ),
  eyeOff: (
    <path d="M3.5 3.5l17 17M10 6a9 9 0 0 1 2-.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-2.8 3.6M6.4 7.6A16.6 16.6 0 0 0 2.5 12s3.5 6.5 9.5 6.5a9 9 0 0 0 4.4-1.1M9.9 10a2.75 2.75 0 0 0 4 3.9" />
  ),
};

export function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {icons[name]}
    </svg>
  );
}

export function Field({
  id,
  label,
  icon,
  error,
  hideLabel = false,
  trailing,
  children,
}: {
  id: string;
  label: string;
  icon: keyof typeof icons;
  error?: string | undefined;
  hideLabel?: boolean;
  trailing?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className={styles.field}>
      <label htmlFor={id} className={hideLabel ? styles.visuallyHidden : styles.label}>
        {label}
      </label>
      <div className={styles.control} data-invalid={error ? true : undefined}>
        <Icon name={icon} />
        {children}
        {trailing}
      </div>
      {error ? (
        <p id={`${id}-error`} className={styles.error}>
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function PasswordToggle({
  visible,
  onToggle,
  controls,
}: {
  visible: boolean;
  onToggle: () => void;
  controls: string;
}) {
  return (
    <button
      type="button"
      className={styles.reveal}
      aria-label={visible ? 'Hide password' : 'Show password'}
      aria-pressed={visible}
      aria-controls={controls}
      onClick={onToggle}
    >
      <Icon name={visible ? 'eyeOff' : 'eye'} />
    </button>
  );
}

export function inputProps(id: string, error: string | undefined) {
  return {
    id,
    name: id,
    className: styles.input,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': error ? `${id}-error` : undefined,
  } as const;
}

export function Status({ message }: { message: string }) {
  return (
    <p className={styles.status} role="status">
      {message}
    </p>
  );
}

const providers = [
  {
    name: 'Google',
    mark: (
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path
          fill="#4285F4"
          d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.2-2.1 3.5-5.1 3.5-8.8Z"
        />
        <path
          fill="#34A853"
          d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24Z"
        />
        <path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6h-4a12 12 0 0 0 0 10.8l4-3.1Z" />
        <path
          fill="#EA4335"
          d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.9 3.6-4.9 6.7-4.9Z"
        />
      </svg>
    ),
  },
  {
    name: 'GitHub',
    mark: (
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path
          fill="currentColor"
          d="M12 .5a11.5 11.5 0 0 0-3.6 22.4c.6.1.8-.3.8-.6v-2c-3.2.7-3.9-1.5-3.9-1.5-.5-1.3-1.3-1.7-1.3-1.7-1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1 1.8 2.8 1.3 3.4 1 .1-.8.4-1.3.8-1.6-2.6-.3-5.3-1.3-5.3-5.7 0-1.3.5-2.3 1.2-3.1-.1-.3-.5-1.5.1-3.1 0 0 1-.3 3.2 1.2a11 11 0 0 1 5.8 0c2.2-1.5 3.2-1.2 3.2-1.2.6 1.6.2 2.8.1 3.1.8.8 1.2 1.9 1.2 3.1 0 4.4-2.7 5.4-5.3 5.7.4.4.8 1.1.8 2.2v3.3c0 .3.2.7.8.6A11.5 11.5 0 0 0 12 .5Z"
        />
      </svg>
    ),
  },
  {
    name: 'Apple',
    mark: (
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path
          fill="currentColor"
          d="M16.4 12.7c0-2.6 2.1-3.8 2.2-3.9a4.8 4.8 0 0 0-3.8-2c-1.6-.2-3.1.9-3.9.9-.8 0-2-.9-3.4-.9a5 5 0 0 0-4.2 2.6c-1.8 3.1-.5 7.7 1.3 10.2.9 1.2 1.9 2.6 3.2 2.6 1.3-.1 1.8-.8 3.3-.8s2 .8 3.4.8c1.4 0 2.3-1.3 3.1-2.5a11 11 0 0 0 1.4-2.9 4.5 4.5 0 0 1-2.6-4.1ZM13.9 5.1A4.4 4.4 0 0 0 15 1.9a4.6 4.6 0 0 0-3 1.5 4.2 4.2 0 0 0-1.1 3.1 3.8 3.8 0 0 0 3-1.4Z"
        />
      </svg>
    ),
  },
] as const;

/**
 * Providers the API has configured (Google, GitHub), loaded with the page; null while
 * unknown. `refresh` asks the API again: the list read at load time can be stale (API
 * restarting or unreachable then, configuration changed since), and the API stays the
 * authority on which providers can start.
 */
function useEnabledProviders() {
  const [enabled, setEnabled] = useState<readonly string[] | null>(null);
  useEffect(() => {
    let active = true;
    void identityConfig().then((config) => {
      if (active && config) setEnabled(config.providers);
    });
    return () => {
      active = false;
    };
  }, []);
  const refresh = useCallback(async () => {
    refreshIdentityConfig();
    const providers = (await identityConfig())?.providers ?? null;
    if (providers) setEnabled(providers);
    return providers;
  }, []);
  return { enabled, refresh };
}

export function SocialProviders({ onSelect }: { onSelect: (message: string) => void }) {
  const { enabled, refresh } = useEnabledProviders();
  const [starting, setStarting] = useState(false);
  const showProgress = useAuthProgress();

  // Back from the provider's page (back-forward cache): the buttons work again.
  useEffect(() => {
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) setStarting(false);
    };
    window.addEventListener('pageshow', restore);
    return () => window.removeEventListener('pageshow', restore);
  }, []);

  async function start(name: string) {
    const provider = name.toLowerCase();
    if (starting) return;
    setStarting(true);
    // Not enabled in the list read at page load: ask the API again before deciding.
    const current = enabled?.includes(provider) ? enabled : await refresh();
    if (!current) {
      setStarting(false);
      onSelect(generalMessage({ code: 'NETWORK' }));
      return;
    }
    if (!current.includes(provider)) {
      setStarting(false);
      onSelect(`${name} sign-in is not available yet.`);
      return;
    }
    onSelect('');
    showProgress(`Opening ${name}…`);
    const intent = readWorkspaceIntent();
    const result = await api<{ authorizationUrl: string }>(`oauth/${provider}/start`, {
      body: { returnPath: '/account/complete', ...(intent ? { intent } : {}) },
    });
    if (result.ok && result.data.authorizationUrl.startsWith('https://')) {
      window.location.assign(result.data.authorizationUrl);
      return;
    }
    if (
      result.ok &&
      process.env.NODE_ENV !== 'production' &&
      /^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(result.data.authorizationUrl)
    ) {
      // Local test issuer only (never in a production build).
      window.location.assign(result.data.authorizationUrl);
      return;
    }
    setStarting(false);
    showProgress(null);
    onSelect(
      result.ok ? `${name} sign-in is not available right now.` : generalMessage(result.error),
    );
  }

  return (
    <>
      <p className={styles.divider}>
        <span>Or continue with</span>
      </p>
      <div className={styles.providers}>
        {providers.map((provider) => (
          <button
            key={provider.name}
            type="button"
            className={styles.provider}
            aria-label={`Continue with ${provider.name}`}
            aria-disabled={starting || undefined}
            onClick={() => void start(provider.name)}
          >
            {provider.mark}
          </button>
        ))}
      </div>
    </>
  );
}
