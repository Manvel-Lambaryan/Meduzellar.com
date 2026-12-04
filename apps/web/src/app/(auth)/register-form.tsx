'use client';

import { useId, useState, useSyncExternalStore, type FormEvent } from 'react';
import {
  readWorkspaceIntent,
  saveWorkspaceIntent,
  subscribeToWorkspaceIntent,
  type WorkspaceIntent,
} from '../../components/workspace-intent';
import { AuthSwitchLink } from './auth-shell';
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
import { phoneError } from './phone';
import { PhoneField } from './phone-field';

const intentOptions: Array<{ value: WorkspaceIntent; label: string; icon: keyof typeof icons }> = [
  { value: 'USER', label: 'Individual (User)', icon: 'user' },
  { value: 'OFFICE', label: 'Organization (Office)', icon: 'building' },
];

export function RegisterForm() {
  const id = useId();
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
  const field = {
    first: `${id}first-name`,
    last: `${id}last-name`,
    email: `${id}email`,
    country: `${id}country`,
    phone: `${id}phone`,
    password: `${id}password`,
    confirm: `${id}confirm`,
    consent: `${id}consent`,
  };

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const password = String(data.get(field.password) ?? '');
    const confirm = String(data.get(field.confirm) ?? '');
    const phone = String(data.get(field.phone) ?? '');
    const country = String(data.get(field.country) ?? '');
    const next: Errors = {
      [field.email]: emailError(String(data.get(field.email) ?? '')),
      [field.phone]: phoneError(country, phone),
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
    setStatus('Registration is not available yet. Nothing was sent.');
  }

  return (
    <>
      <header className={styles.heading}>
        <h1 tabIndex={-1}>Create Account</h1>
        <p>Join Meduzellar and start your journey</p>
      </header>
      <form className={styles.form} data-variant="sign-up" noValidate onSubmit={submit}>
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
        <div className={styles.row}>
          <Field id={field.first} label="First name (optional)" icon="user" hideLabel>
            <input
              {...inputProps(field.first, undefined)}
              autoComplete="given-name"
              maxLength={100}
              placeholder="First Name"
            />
          </Field>
          <Field id={field.last} label="Last name (optional)" icon="user" hideLabel>
            <input
              {...inputProps(field.last, undefined)}
              autoComplete="family-name"
              maxLength={100}
              placeholder="Last Name"
            />
          </Field>
        </div>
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
        <PhoneField id={field.phone} countryName={field.country} error={errors[field.phone]} />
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
              I agree to the <strong>Terms of Service</strong> and <strong>Privacy Policy</strong>
            </span>
          </label>
          {errors[field.consent] ? (
            <p id={`${field.consent}-error`} className={styles.error}>
              {errors[field.consent]}
            </p>
          ) : null}
        </div>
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
