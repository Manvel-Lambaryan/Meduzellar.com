'use client';

import { useId, useState, type FormEvent } from 'react';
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

export function SignInForm() {
  const id = useId();
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [status, setStatus] = useState('');
  const emailId = `${id}email`;
  const passwordId = `${id}password`;

  function submit(event: FormEvent<HTMLFormElement>) {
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
    setStatus('Sign-in is not available yet. Nothing was sent.');
  }

  return (
    <>
      <header className={styles.heading}>
        <h1 tabIndex={-1}>Sign in</h1>
        <p>Continue to your Meduzellar account</p>
      </header>
      <form className={styles.form} data-variant="sign-in" noValidate onSubmit={submit}>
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
          onClick={() => setStatus('Password recovery is not available yet.')}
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
