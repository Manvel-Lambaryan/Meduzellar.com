'use client';

/** Small controls the Shop Studio tools share. */
import { useId, type ReactNode } from 'react';
import { cx } from '../../../components/shell/ui';
import styles from './controls.module.css';

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  value: T;
  options: readonly { id: T; label: ReactNode; name?: string | undefined }[];
  onChange: (value: T) => void;
  className?: string | undefined;
}) {
  return (
    <div className={cx(styles.segmented, className)} role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          aria-pressed={value === option.id}
          aria-label={option.name}
          onClick={() => onChange(option.id)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** A labelled control of a panel; the label names what the children edit. */
export function Control({
  label,
  end,
  className,
  children,
}: {
  label: string;
  /** Shown at the end of the label line. */
  end?: ReactNode;
  className?: string | undefined;
  children: (id: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className={cx(styles.control, className)}>
      <span className={styles.label}>
        <label htmlFor={id}>{label}</label>
        {end === undefined ? null : <output htmlFor={id}>{end}</output>}
      </span>
      {children(id)}
    </div>
  );
}
