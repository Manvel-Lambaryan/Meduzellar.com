'use client';

/** Small pieces shared by the call screens and the minimized bar. */
import { useEffect, useState, type ReactNode } from 'react';
import { elapsed } from '../../../demo/calls';
import { Icon, type IconName } from '../../shell/icons';
import styles from './stage.module.css';

/** The clock of a call: always "now minus the moment it connected". */
export function CallTime({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [since]);
  return (
    <time data-testid="call-timer" dateTime={`PT${Math.max(0, Math.floor((now - since) / 1000))}S`}>
      {elapsed(since, now)}
    </time>
  );
}

/** A few short bars that stand for sound. Still when motion is reduced. */
export function Wave({ bars = 5, className }: { bars?: number; className?: string | undefined }) {
  return (
    <span className={`${styles.wave} ${className ?? ''}`} aria-hidden="true">
      {Array.from({ length: bars }, (_, index) => (
        <span key={index} />
      ))}
    </span>
  );
}

/** A round control with its name underneath. */
export function Control({
  icon,
  label,
  tone,
  pressed,
  onClick,
  wide,
}: {
  icon: IconName;
  label: string;
  tone?: 'end' | 'accept' | undefined;
  pressed?: boolean | undefined;
  onClick: () => void;
  wide?: boolean | undefined;
}) {
  return (
    <button
      type="button"
      className={styles.control}
      data-tone={tone}
      data-wide={wide || undefined}
      aria-pressed={pressed}
      onClick={onClick}
    >
      <span className={styles.circle}>
        <Icon name={icon} size={20} />
      </span>
      <span className={styles.controlLabel}>{label}</span>
    </button>
  );
}

export function PreviewStates<T extends string>({
  options,
  value,
  onChange,
}: {
  options: readonly { id: T; label: ReactNode }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className={styles.preview} role="group" aria-label="Preview states">
      <span aria-hidden="true">Preview states</span>
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          aria-pressed={value === option.id}
          onClick={() => onChange(option.id)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
