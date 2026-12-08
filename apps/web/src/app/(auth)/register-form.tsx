'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useId, useState, useSyncExternalStore, type FormEvent } from 'react';
import {
  readWorkspaceIntent,
  saveWorkspaceIntent,
  subscribeToWorkspaceIntent,
  type WorkspaceIntent,
} from '../../components/workspace-intent';
import {
  api,
  fieldMessages,
  generalMessage,
  identityConfig,
  refreshIdentityConfig,
  type PhoneFieldMode,
} from './api';
import { AuthSwitchLink } from './auth-shell';
import { useBotCheck } from './bot-check';
import styles from './auth.module.css';
import {
  emailError,
  emailMaxLength,
  Field,
  focusFirstError,
  Icon,
  inputProps,
  passwordMaxBytes,
  passwordMin,
  PasswordToggle,
  SocialProviders,
  Status,
  type Errors,
  type icons,
} from './form-parts';
import { phoneError, resolvePhone, type CountryCode } from './phone';
import { PhoneField } from './phone-field';
import { ProfessionalPicker } from './professional-picker';

const intentOptions: Array<{ value: WorkspaceIntent; label: string; icon: keyof typeof icons }> = [
  { value: 'USER', label: 'Individual (User)', icon: 'user' },
  { value: 'OFFICE', label: 'Organization (Office)', icon: 'building' },
];

export function RegisterForm() {
  const id = useId();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const storedIntent = useSyncExternalStore(
    subscribeToWorkspaceIntent,
    readWorkspaceIntent,
    () => null,
  );
  const intent = storedIntent ?? 'USER';
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [status, setStatus] = useState('');
  const bot = useBotCheck('register');
  // Whether the form asks for a phone comes from the API (owner decision 2026-12-06: required,
  // kept for the profile, no SMS code until launch).
  const [phoneMode, setPhoneMode] = useState<PhoneFieldMode>('off');
  const phoneOn = phoneMode !== 'off';
  useEffect(() => {
    let live = true;
    void identityConfig().then((config) => {
      if (live) setPhoneMode(config?.phoneField ?? 'off');
    });
    return () => {
      live = false;
    };
  }, []);
  const field = {
    name: `${id}name`,
    email: `${id}email`,
    country: `${id}country`,
    phone: `${id}phone`,
    password: `${id}password`,
    confirm: `${id}confirm`,
    consent: `${id}consent`,
  };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const password = String(data.get(field.password) ?? '');
    const confirm = String(data.get(field.confirm) ?? '');
    const phone = phoneOn ? String(data.get(field.phone) ?? '').trim() : '';
    const country = String(data.get(field.country) ?? '');
    const next: Errors = {
      [field.email]: emailError(String(data.get(field.email) ?? '')),
      [field.phone]: phone || phoneMode === 'required' ? phoneError(country, phone) : undefined,
      [field.password]: !password
        ? 'Create a password.'
        : password.length < passwordMin
          ? `Use at least ${passwordMin} characters.`
          : new TextEncoder().encode(password).length > passwordMaxBytes
            ? 'This password is too long.'
            : undefined,
      [field.confirm]: !confirm
        ? 'Confirm your password.'
        : confirm !== password
          ? 'The passwords do not match.'
          : undefined,
      [field.consent]: data.get(field.consent)
        ? undefined
        : 'Accept the Terms of Service and Privacy Policy to continue.',
    };
    setErrors(next);
    if (Object.values(next).some(Boolean)) {
      setStatus('');
      focusFirstError(form, next);
      return;
    }
    const resolved = phone ? resolvePhone(country as CountryCode, phone) : undefined;
    if (busy || (phone && !resolved)) return;
    setBusy(true);
    setStatus('Creating your account…');
    const config = await identityConfig();
    if (!config) {
      setBusy(false);
      setStatus(generalMessage({ code: 'UNAVAILABLE' }));
      return;
    }
    const botToken = await bot.token();
    if (botToken === null) {
      setBusy(false);
      setStatus(generalMessage({ code: 'BOT_CHECK_FAILED' }));
      return;
    }
    // Identity stores two name parts: a person's full name splits at the first space, a company
    // name stays whole.
    const name = String(data.get(field.name) ?? '').trim();
    const [first = '', ...rest] = intent === 'OFFICE' ? [name] : name.split(/\s+/);
    const result = await api('register', {
      body: {
        email: String(data.get(field.email) ?? '').trim(),
        ...(resolved ? { phone: resolved.e164 } : {}),
        password,
        consentVersion: config.consentVersion,
        givenName: first || undefined,
        familyName: rest.join(' ') || undefined,
        intent,
      },
      botToken,
    });
    if (result.ok) {
      router.push('/account/complete');
      return;
    }
    bot.reset();
    setBusy(false);
    if (result.error.fields?.some((problem) => problem.code === 'CONSENT_OUTDATED'))
      refreshIdentityConfig();
    const keys: Record<string, string> = {
      email: field.email,
      phone: field.phone,
      password: field.password,
      consentVersion: field.consent,
      givenName: field.name,
      familyName: field.name,
    };
    const fromServer: Errors = {};
    for (const problem of result.error.fields ?? []) {
      const key = keys[problem.field];
      if (!key) continue;
      const isName = problem.field === 'givenName' || problem.field === 'familyName';
      fromServer[key] =
        fieldMessages[isName ? 'NAME_INVALID' : problem.code] ?? 'Check this field.';
    }
    if (Object.keys(fromServer).length) {
      setErrors(fromServer);
      setStatus('');
      focusFirstError(form, fromServer);
      return;
    }
    setStatus(generalMessage(result.error));
  }

  return (
    <>
      <header className={styles.heading}>
        <h1 tabIndex={-1}>Create Account</h1>
        <p>Join Meduzellar and start your journey</p>
      </header>
      <form
        className={styles.form}
        data-variant="sign-up"
        noValidate
        onSubmit={(event) => void submit(event)}
        aria-busy={busy || undefined}
      >
        <fieldset className={styles.intent}>
          <legend className={styles.visuallyHidden}>Account type</legend>
          {intentOptions.map((option) => (
            <label key={option.value} className={styles.intentOption}>
              <input
                type="radio"
                name={`${id}intent`}
                value={option.value}
                checked={intent === option.value}
                onChange={() => saveWorkspaceIntent(option.value)}
              />
              <Icon name={option.icon} />
              <span>{option.label}</span>
            </label>
          ))}
        </fieldset>
        {intent === 'USER' ? <ProfessionalPicker /> : null}
        <Field
          id={field.name}
          label={intent === 'OFFICE' ? 'Company name (optional)' : 'Full name (optional)'}
          icon={intent === 'OFFICE' ? 'building' : 'user'}
          hideLabel
          error={errors[field.name]}
        >
          <input
            key={intent}
            {...inputProps(field.name, errors[field.name])}
            autoComplete={intent === 'OFFICE' ? 'organization' : 'name'}
            maxLength={100}
            placeholder={intent === 'OFFICE' ? 'Company Name' : 'Full Name'}
          />
        </Field>
        <Field
          id={field.email}
          label="Email address"
          icon="mail"
          hideLabel
          error={errors[field.email]}
        >
          <input
            {...inputProps(field.email, errors[field.email])}
            type="email"
            autoComplete="email"
            inputMode="email"
            maxLength={emailMaxLength}
            placeholder="Email Address"
            required
          />
        </Field>
        {phoneOn ? (
          <PhoneField
            id={field.phone}
            countryName={field.country}
            error={errors[field.phone]}
            optional={phoneMode === 'optional'}
          />
        ) : null}
        <Field
          id={field.password}
          label="Password"
          icon="lock"
          hideLabel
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
            placeholder="Password"
            required
          />
        </Field>
        <Field
          id={field.confirm}
          label="Confirm password"
          icon="lock"
          hideLabel
          error={errors[field.confirm]}
          trailing={
            <PasswordToggle
              visible={showConfirm}
              controls={field.confirm}
              onToggle={() => setShowConfirm((value) => !value)}
            />
          }
        >
          <input
            {...inputProps(field.confirm, errors[field.confirm])}
            type={showConfirm ? 'text' : 'password'}
            autoComplete="new-password"
            placeholder="Confirm Password"
            required
          />
        </Field>
        <div className={styles.consent}>
          <label>
            <input
              type="checkbox"
              id={field.consent}
              name={field.consent}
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
        {bot.view}
        <button type="submit" className={styles.primary}>
          Create Account
        </button>
        <Status message={status} />
        <SocialProviders onSelect={setStatus} />
        <p className={styles.switch}>
          Already have an account? <AuthSwitchLink href="/login">Sign in</AuthSwitchLink>
        </p>
      </form>
    </>
  );
}
