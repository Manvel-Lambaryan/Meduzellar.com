'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { isActive } from '../../components/account-access';
import { applyRegistrationChoice, onboardingStatus } from '../../components/professional-profile';
import { readWorkspaceIntent } from '../../components/workspace-intent';
import { CodeField, maskPhone, Steps, useCountdown, type Step } from './account-parts';
import {
  api,
  codeMessage,
  fieldMessages,
  generalMessage,
  identityConfig,
  refreshIdentityConfig,
  type AccountStatus,
  type ApiError,
  type Requirement,
} from './api';
import { AuthProgress } from './auth-shell';
import styles from './auth.module.css';
import { focusFirstError, type Errors } from './form-parts';
import { countryOf, phoneError, resolvePhone, type CountryCode } from './phone';
import { useBotCheck } from './bot-check';
import { PhoneField } from './phone-field';
import { ProfileInvitation } from './profile-invitation';

type View = 'loading' | 'details' | 'email' | 'phone' | 'ready' | 'unavailable';

const stepOrder = ['details', 'email', 'phone'] as const;
const stepLabels = { details: 'Details', email: 'Email', phone: 'Phone' } as const;

function viewFor(requirements: Requirement[], changingPhone: boolean): View {
  if (changingPhone || requirements.includes('phone') || requirements.includes('consent'))
    return 'details';
  if (requirements.includes('email_verification')) return 'email';
  if (requirements.includes('phone_verification')) return 'phone';
  return 'ready';
}

/** Steps this account needs now. */
function neededSteps(
  requirements: Requirement[],
  textsCodes: boolean,
): Array<(typeof stepOrder)[number]> {
  return stepOrder.filter((step) =>
    step === 'details'
      ? requirements.includes('phone') || requirements.includes('consent')
      : step === 'email'
        ? requirements.includes('email_verification')
        : // Without SMS (owner decision 2026-12-06) a phone is only entered on Details.
          requirements.includes('phone_verification') ||
          (textsCodes && requirements.includes('phone')),
  );
}

/** Keeps finished steps (with their check mark) and adds any step a new requirement brings. */
function mergeSteps(
  current: Array<(typeof stepOrder)[number]> | null,
  requirements: Requirement[],
  textsCodes: boolean,
): Array<(typeof stepOrder)[number]> {
  const needed = neededSteps(requirements, textsCodes);
  if (!current) return needed;
  return stepOrder.filter((step) => current.includes(step) || needed.includes(step));
}

const headings: Record<View, { title: string; text: string }> = {
  loading: { title: 'Complete your account', text: 'Checking your account…' },
  details: { title: 'Complete your account', text: 'A few details before you start' },
  email: {
    title: 'Check your email',
    text: 'Enter the 6-digit code we sent to your email address.',
  },
  phone: { title: 'Verify your phone', text: 'We’ll text a 6-digit code to your phone.' },
  ready: { title: 'You’re all set', text: 'Your Meduzellar account is active.' },
  unavailable: { title: 'Complete your account', text: 'We couldn’t load your account.' },
};

/**
 * `chatAvailable`: an ACTIVE account with nothing left to do goes on to the Home Page,
 * `/home` (owner directive 2026-12-09; it was `/chat` from 2026-12-07). Off where the Chat
 * preview is closed (Vercel production), as `/home` is too.
 */
export function CompleteAccount({ chatAvailable = false }: { chatAvailable?: boolean }) {
  const id = useId();
  const router = useRouter();
  const heading = useRef<HTMLHeadingElement>(null);
  const phoneBot = useBotCheck('phone');
  const [account, setAccount] = useState<AccountStatus | null>(null);
  const [steps, setSteps] = useState<Array<(typeof stepOrder)[number]> | null>(null);
  const [changingPhone, setChangingPhone] = useState(false);
  // Whether this visit is the one that activated the account (a new registration).
  const [wasInactive, setWasInactive] = useState(false);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState<ApiError | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string>();
  const [resendAt, setResendAt] = useState<number | null>(null);
  const [phoneSent, setPhoneSent] = useState(false);
  const [phoneMask, setPhoneMask] = useState<string | null>(null);
  const wait = useCountdown(resendAt);
  const field = {
    phone: `${id}phone`,
    country: `${id}country`,
    consent: `${id}consent`,
    code: `${id}code`,
  };

  const view: View = loadError
    ? 'unavailable'
    : account
      ? viewFor(account.requirements, changingPhone)
      : 'loading';
  // Same rule as the /home and /chat guards (account-access.ts), so the pages never bounce.
  const openingChat =
    chatAvailable && view === 'ready' && !!account && isActive(account.state, account.requirements);

  useEffect(() => {
    if (!openingChat) return;
    if (!wasInactive) return router.replace('/home');
    // The visit that activated a new Individual starts the professional onboarding first,
    // with the choice made on sign-up (B-03a); every other account goes to /home.
    let current = true;
    void onboardingStatus().then((answer) => {
      if (!current) return;
      if (answer?.audience !== 'INDIVIDUAL' || answer.state !== 'NOT_STARTED')
        return router.replace('/home');
      void applyRegistrationChoice().finally(() => router.replace('/onboarding'));
    });
    return () => {
      current = false;
    };
  }, [openingChat, wasInactive, router]);

  const load = useCallback(async () => {
    const [result, config] = await Promise.all([api<AccountStatus>('account'), identityConfig()]);
    if (result.ok) {
      setLoadError(null);
      setAccount(result.data);
      if (result.data.state !== 'ACTIVE') setWasInactive(true);
      const textsCodes = config?.phoneVerification === true;
      setSteps((current) => mergeSteps(current, result.data.requirements, textsCodes));
      return result.data;
    }
    if (result.status === 401) {
      router.replace('/login?outcome=expired');
      return null;
    }
    setLoadError(result.error);
    return null;
  }, [router]);

  useEffect(() => {
    // Deferred so the first state change happens outside the effect body.
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  // Each step change moves focus to its heading (DSG-28 accessibility).
  useEffect(() => {
    if (view !== 'loading') heading.current?.focus({ preventScroll: true });
  }, [view]);

  function resetCode() {
    setCode('');
    setCodeError(undefined);
    setResendAt(null);
  }

  async function signOut() {
    await api('sessions/current', { method: 'DELETE' });
    router.push('/login');
  }

  async function submitDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!account || busy) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const needsPhone = changingPhone || account.requirements.includes('phone');
    const phone = String(data.get(field.phone) ?? '');
    const country = String(data.get(field.country) ?? '');
    const next: Errors = {
      [field.phone]: needsPhone ? phoneError(country, phone) : undefined,
      [field.consent]: data.get(field.consent)
        ? undefined
        : 'Accept the Terms of Service and Privacy Policy to continue.',
    };
    setErrors(next);
    if (Object.values(next).some(Boolean)) {
      focusFirstError(form, next);
      return;
    }
    const resolved = needsPhone ? resolvePhone(country as CountryCode, phone) : undefined;
    const intent = readWorkspaceIntent();
    setBusy(true);
    const config = await identityConfig();
    if (!config) {
      setBusy(false);
      setStatus(generalMessage({ code: 'UNAVAILABLE' }));
      return;
    }
    const result = await api<{ requirements: Requirement[] }>('account/completion', {
      body: {
        ...(resolved ? { phone: resolved.e164 } : {}),
        consentVersion: config.consentVersion,
        ...(intent ? { intent } : {}),
      },
    });
    setBusy(false);
    if (!result.ok) {
      const phoneProblem = result.error.fields?.find((problem) => problem.field === 'phone');
      const consentProblem = result.error.fields?.find(
        (problem) => problem.code === 'CONSENT_OUTDATED',
      );
      if (consentProblem) {
        refreshIdentityConfig();
        setStatus(fieldMessages.CONSENT_OUTDATED!);
      } else if (phoneProblem) {
        const fieldErrors = {
          [field.phone]: fieldMessages[phoneProblem.code] ?? 'Check your phone number.',
        };
        setErrors(fieldErrors);
        focusFirstError(form, fieldErrors);
      } else {
        setStatus(generalMessage(result.error));
      }
      return;
    }
    if (resolved) {
      setPhoneMask(maskPhone(resolved.e164, countryOf(resolved.country)?.dialCode ?? ''));
      setPhoneSent(false);
    }
    setChangingPhone(false);
    setStatus('');
    resetCode();
    await load();
  }

  async function resendEmail() {
    if (busy || wait > 0) return;
    setBusy(true);
    const result = await api<{ resendAvailableAt: string }>('email-verifications/resend', {
      body: {},
    });
    setBusy(false);
    if (result.ok) {
      setResendAt(Date.parse(result.data.resendAvailableAt));
      setStatus('We sent a new code. Check your email.');
      return;
    }
    if (result.error.code === 'RATE_LIMITED') {
      setResendAt(Date.now() + (result.error.retryAfter ?? 60) * 1000);
      setStatus('Please wait before requesting another code.');
      return;
    }
    setStatus(generalMessage(result.error));
  }

  async function sendPhoneCode() {
    if (busy || wait > 0) return;
    setBusy(true);
    const botToken = await phoneBot.token();
    if (botToken === null) {
      setBusy(false);
      setStatus(generalMessage({ code: 'BOT_CHECK_FAILED' }));
      return;
    }
    const result = await api<{ resendAvailableAt: string }>('phone-verifications', {
      body: {},
      botToken,
    });
    phoneBot.reset();
    setBusy(false);
    if (result.ok) {
      setPhoneSent(true);
      setResendAt(Date.parse(result.data.resendAvailableAt));
      setStatus('We sent a code to your phone.');
      return;
    }
    if (result.error.code === 'RATE_LIMITED') {
      setResendAt(Date.now() + (result.error.retryAfter ?? 60) * 1000);
      setStatus('Please wait before requesting another code.');
      return;
    }
    const problem = result.error.fields?.[0]?.code;
    setStatus(
      problem && fieldMessages[problem] ? fieldMessages[problem] : generalMessage(result.error),
    );
  }

  async function submitCode(event: FormEvent<HTMLFormElement>, path: string) {
    event.preventDefault();
    if (busy) return;
    if (!/^\d{6}$/.test(code)) {
      setCodeError('Enter the 6-digit code.');
      event.currentTarget.ownerDocument.getElementById(field.code)?.focus();
      return;
    }
    const input = event.currentTarget.ownerDocument.getElementById(field.code);
    setBusy(true);
    setCodeError(undefined);
    const result = await api(path, { body: { code } });
    setBusy(false);
    if (result.ok) {
      setStatus('');
      resetCode();
      await load();
      return;
    }
    if (result.status === 401) {
      router.replace('/login?outcome=expired');
      return;
    }
    const phoneProblem = result.error.fields?.find((problem) => problem.field === 'phone');
    setCodeError(phoneProblem ? fieldMessages[phoneProblem.code] : codeMessage(result.error));
    input?.focus();
  }

  const stepItems: Step[] = (steps ?? []).map((step) => {
    const index = stepOrder.indexOf(step);
    const currentIndex =
      view === 'ready' ? stepOrder.length : stepOrder.indexOf(view as (typeof stepOrder)[number]);
    return {
      key: step,
      label: stepLabels[step],
      state: index < currentIndex ? 'done' : index === currentIndex ? 'current' : 'todo',
    };
  });

  const resendLabel = (label: string) => (wait > 0 ? `${label} in ${wait}s` : label);

  // Server-rendered first, so the arrival from a provider callback is branded from the first paint.
  // Nothing left to do but the account is not ACTIVE yet: a session opened before activation
  // (the API activates such accounts at the next sign-in). Never claim the account is active.
  const signInAgain = view === 'ready' && !!account && account.state !== 'ACTIVE';
  const title = signInAgain ? 'Sign in to continue' : headings[view].title;
  const intro = signInAgain
    ? 'Your account details are complete. Sign in again to open your account.'
    : headings[view].text;

  if (view === 'loading' || openingChat)
    return (
      <AuthProgress
        detail={openingChat ? 'Opening your chats…' : 'Checking your account…'}
        headingRef={heading}
      />
    );

  return (
    <>
      <header className={styles.heading}>
        <h1 tabIndex={-1} ref={heading}>
          {title}
        </h1>
        <p>
          {view === 'phone' && phoneMask ? `We’ll text a 6-digit code to ${phoneMask}.` : intro}
        </p>
      </header>
      {stepItems.length > 1 || (stepItems.length === 1 && view !== 'ready') ? (
        <Steps steps={stepItems} label="Account setup progress" />
      ) : null}

      {view === 'unavailable' ? (
        <div className={styles.form}>
          <p className={styles.notice}>{loadError ? generalMessage(loadError) : ''}</p>
          <button type="button" className={styles.primary} onClick={() => void load()}>
            Try again
          </button>
        </div>
      ) : null}

      {view === 'details' && account ? (
        <form
          className={styles.form}
          data-variant="sign-up"
          noValidate
          onSubmit={(event) => void submitDetails(event)}
          aria-busy={busy || undefined}
        >
          {changingPhone || account.requirements.includes('phone') ? (
            <PhoneField id={field.phone} countryName={field.country} error={errors[field.phone]} />
          ) : null}
          <div className={styles.consent}>
            <label>
              <input
                type="checkbox"
                id={field.consent}
                name={field.consent}
                defaultChecked={!account.requirements.includes('consent')}
                aria-invalid={errors[field.consent] ? true : undefined}
                aria-describedby={errors[field.consent] ? `${field.consent}-error` : undefined}
              />
              <span>
                I agree to the{' '}
                <a className={styles.inlineLink} href="/terms" target="_blank" rel="noopener">
                  Terms of Service
                </a>{' '}
                and{' '}
                <a className={styles.inlineLink} href="/privacy" target="_blank" rel="noopener">
                  Privacy Policy
                </a>
              </span>
            </label>
            {errors[field.consent] ? (
              <p id={`${field.consent}-error`} className={styles.error}>
                {errors[field.consent]}
              </p>
            ) : null}
          </div>
          <button type="submit" className={styles.primary} disabled={busy}>
            Continue
          </button>
        </form>
      ) : null}

      {view === 'email' ? (
        <form
          className={styles.form}
          noValidate
          onSubmit={(event) => void submitCode(event, 'email-verifications')}
          aria-busy={busy || undefined}
        >
          <CodeField
            id={field.code}
            label="Email code"
            value={code}
            onChange={setCode}
            error={codeError}
          />
          <button type="submit" className={styles.primary} disabled={busy}>
            Verify email
          </button>
          <button
            type="button"
            className={styles.textButton}
            onClick={() => void resendEmail()}
            aria-disabled={wait > 0 || undefined}
          >
            {resendLabel('Resend code')}
          </button>
        </form>
      ) : null}

      {view === 'phone' ? (
        phoneSent ? (
          <form
            className={styles.form}
            noValidate
            onSubmit={(event) => void submitCode(event, 'phone-verifications/confirm')}
            aria-busy={busy || undefined}
          >
            <CodeField
              id={field.code}
              label="Phone code"
              value={code}
              onChange={setCode}
              error={codeError}
            />
            <button type="submit" className={styles.primary} disabled={busy}>
              Verify phone
            </button>
            <div className={styles.actions}>
              <button
                type="button"
                className={styles.textButton}
                onClick={() => void sendPhoneCode()}
                aria-disabled={wait > 0 || undefined}
              >
                {resendLabel('Resend code')}
              </button>
              <button
                type="button"
                className={styles.textButton}
                onClick={() => setChangingPhone(true)}
              >
                Change number
              </button>
            </div>
          </form>
        ) : (
          <div className={styles.form}>
            <button
              type="button"
              className={styles.primary}
              disabled={busy}
              onClick={() => void sendPhoneCode()}
            >
              {resendLabel('Send code')}
            </button>
            <button
              type="button"
              className={styles.textButton}
              onClick={() => setChangingPhone(true)}
            >
              Change number
            </button>
          </div>
        )
      ) : null}

      {/* Outside the send/confirm switch, so the check survives it. */}
      {view === 'phone' ? phoneBot.view : null}

      {view === 'ready' && !signInAgain ? (
        <div className={styles.form}>
          <p className={styles.notice}>
            {account?.phoneVerified
              ? 'Your email and phone are verified.'
              : 'Your email is verified.'}{' '}
            The Meduzellar workspace will open here when it launches.
          </p>
          <ProfileInvitation justActivated={wasInactive} />
        </div>
      ) : null}

      <p className={styles.status} role="status">
        {status}
      </p>
      <p className={styles.switch}>
        <button
          type="button"
          className={signInAgain ? styles.primary : styles.textButton}
          onClick={() => void signOut()}
        >
          {signInAgain ? 'Sign in again' : 'Sign out'}
        </button>
      </p>
    </>
  );
}
