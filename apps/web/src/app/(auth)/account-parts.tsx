'use client';

import { useEffect, useState } from 'react';
import styles from './auth.module.css';

/**
 * Six-digit code entry (MA-DEC-018). One native input drawn as six cells: typing, paste,
 * backspace, autofill (`one-time-code`) and screen readers all work on a single field.
 */
export function CodeField({
  id,
  label,
  value,
  onChange,
  error,
  disabled,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string | undefined;
  disabled?: boolean;
}) {
  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      <div className={styles.code} data-invalid={error ? true : undefined}>
        <input
          id={id}
          name={id}
          className={styles.codeInput}
          value={value}
          // No maxLength: a pasted "123 456" must keep all six digits after spaces are removed.
          onChange={(event) => onChange(event.target.value.replace(/\D/g, '').slice(0, 6))}
          autoComplete="one-time-code"
          inputMode="numeric"
          pattern="[0-9]{6}"
          spellCheck={false}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          required
        />
        <span className={styles.codeCells} aria-hidden="true">
          {Array.from({ length: 6 }, (_, index) => (
            <span key={index} data-filled={value[index] ? true : undefined}>
              {value[index] ?? ''}
            </span>
          ))}
        </span>
      </div>
      {error ? (
        <p id={`${id}-error`} className={styles.error}>
          {error}
        </p>
      ) : null}
    </div>
  );
}

export type Step = { key: string; label: string; state: 'done' | 'current' | 'todo' };

/** Progress with text, not color alone: each step says whether it is done or current. */
export function Steps({ steps, label }: { steps: Step[]; label: string }) {
  return (
    <ol className={styles.steps} aria-label={label}>
      {steps.map((step, index) => (
        <li
          key={step.key}
          data-state={step.state}
          aria-current={step.state === 'current' ? 'step' : undefined}
        >
          <span className={styles.stepNumber} aria-hidden="true">
            {step.state === 'done' ? '✓' : index + 1}
          </span>
          <span>
            {step.label}
            <span className={styles.visuallyHidden}>
              {step.state === 'done'
                ? ' (completed)'
                : step.state === 'current'
                  ? ' (current step)'
                  : ''}
            </span>
          </span>
        </li>
      ))}
    </ol>
  );
}

/** Seconds left until `until`, updated every second; 0 when passed. */
export function useCountdown(until: number | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!until) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [until]);
  return until ? Math.max(0, Math.ceil((until - now) / 1000)) : 0;
}

/** `+374 •• ••• 567`: dialing code and last three digits only. */
export function maskPhone(e164: string, dialCode: string): string {
  return `${dialCode} •• ••• ${e164.slice(-3)}`;
}
