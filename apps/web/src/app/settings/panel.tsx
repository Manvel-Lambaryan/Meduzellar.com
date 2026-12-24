'use client';

/** The pieces every settings screen is made of. */
import { useId, type ReactNode } from 'react';
import { cx } from '../../components/shell/ui';
import s from './settings.module.css';

/** Desktop screens bring their own heading; phones have it in the bar above. */
export function PanelHead({
  title,
  text,
  children,
}: {
  title: string;
  text: string;
  children?: ReactNode;
}) {
  return (
    <header className={s.head}>
      <div>
        <h1>{title}</h1>
        <p>{text}</p>
      </div>
      {children}
    </header>
  );
}

/** One choice with its explanation and control. */
export function Setting({
  title,
  text,
  children,
}: {
  title: string;
  text: string;
  children: ReactNode;
}) {
  return (
    <li className={s.setting}>
      <div>
        <strong>{title}</strong>
        <p>{text}</p>
      </div>
      {children}
    </li>
  );
}

/** A titled part below the main content of a screen, such as a live list. */
export function Part({
  title,
  className,
  children,
}: {
  title: string;
  className?: string | undefined;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section className={cx(s.part, className)} aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {children}
    </section>
  );
}

/** Shown to real accounts where a choice has no service behind it yet. */
export const PreviewNote = () => (
  <p className={s.previewNote}>Kept in this browser for now; it isn’t saved to your account yet.</p>
);
