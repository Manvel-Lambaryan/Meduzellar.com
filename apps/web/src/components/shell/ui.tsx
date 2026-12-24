'use client';

import Link from 'next/link';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ComponentProps,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
  type TextareaHTMLAttributes,
} from 'react';
import { fonts } from './fonts';
import { Icon, type IconName } from './icons';
import tokens from './tokens.module.css';
import styles from './ui.module.css';

export const cx = (...names: (string | false | null | undefined)[]) =>
  names.filter(Boolean).join(' ');

/* ---- People and companies ---- */

type Face = { initials: string; tone?: string | undefined };

/** Coloured initials. Decorative: the name always stands next to it. */
export function Avatar({
  face,
  size = 40,
  square,
  online,
  className,
}: {
  face: Face;
  size?: number | undefined;
  square?: boolean | undefined;
  online?: boolean | undefined;
  className?: string | undefined;
}) {
  return (
    <span
      className={cx(styles.avatar, className)}
      data-tone={face.tone ?? 'grey'}
      data-square={square || undefined}
      style={{ '--size': `${size / 16}rem` } as React.CSSProperties}
      aria-hidden="true"
    >
      {face.initials}
      {online ? <span className={styles.online} /> : null}
    </span>
  );
}

/* ---- Actions ---- */

type Look = {
  kind?: 'primary' | 'outline' | 'quiet' | 'text' | 'link' | 'danger' | undefined;
  size?: 'sm' | 'md' | 'lg' | undefined;
  icon?: IconName | undefined;
  end?: IconName | undefined;
  wide?: boolean | undefined;
};

const look = ({ kind = 'outline', size = 'sm', wide }: Look, className?: string) => ({
  className: cx(styles.button, className),
  'data-kind': kind,
  'data-size': size,
  'data-wide': wide || undefined,
});

export function Button({
  kind,
  size,
  icon,
  end,
  wide,
  className,
  children,
  ...rest
}: Look & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" {...look({ kind, size, wide }, className)} {...rest}>
      {icon ? <Icon name={icon} size={size === 'lg' ? 16 : 14} /> : null}
      {children}
      {end ? <Icon name={end} size={size === 'lg' ? 16 : 14} /> : null}
    </button>
  );
}

export function LinkButton({
  kind,
  size,
  icon,
  end,
  wide,
  className,
  children,
  ...rest
}: Look & ComponentProps<typeof Link>) {
  return (
    <Link {...look({ kind, size, wide }, className as string | undefined)} {...rest}>
      {icon ? <Icon name={icon} size={size === 'lg' ? 16 : 14} /> : null}
      {children}
      {end ? <Icon name={end} size={size === 'lg' ? 16 : 14} /> : null}
    </Link>
  );
}

export function IconButton({
  icon,
  label,
  size = 18,
  className,
  ...rest
}: {
  icon: IconName;
  label: string;
  size?: number | undefined;
} & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      className={cx(styles.iconButton, className)}
      aria-label={label}
      title={label}
      {...rest}
    >
      <Icon name={icon} size={size} />
    </button>
  );
}

/* ---- Choices ---- */

/** Pill filters. One is always on; the row scrolls sideways when it does not fit. */
export function Chips<T extends string>({
  label,
  options,
  value,
  onChange,
  className,
}: {
  label: string;
  options: readonly (T | { id: T; label: ReactNode })[];
  value: T;
  onChange: (value: T) => void;
  className?: string | undefined;
}) {
  return (
    <div className={cx(styles.chips, className)} role="group" aria-label={label}>
      {options.map((option) => {
        const id = typeof option === 'string' ? option : option.id;
        return (
          <button
            key={id}
            type="button"
            className={styles.chip}
            aria-pressed={value === id}
            onClick={() => onChange(id)}
          >
            {typeof option === 'string' ? option : option.label}
          </button>
        );
      })}
    </div>
  );
}

/** Phone section links drawn as the same pills. */
export function ChipLinks({
  label,
  items,
  current,
}: {
  label: string;
  items: { id: string; label: string; href: string }[];
  current: string;
}) {
  const row = useRef<HTMLElement>(null);
  // Bring the open section into view when the row is longer than the screen.
  useEffect(() => {
    const active = row.current?.querySelector<HTMLElement>('[aria-current]');
    if (active && row.current)
      row.current.scrollLeft =
        active.offsetLeft - row.current.clientWidth / 2 + active.offsetWidth / 2;
  }, [current]);
  return (
    <nav ref={row} className={cx(styles.chips, styles.phoneOnly)} aria-label={label}>
      {items.map((item) => (
        <Link
          key={item.id}
          href={item.href}
          className={styles.chip}
          aria-current={item.id === current ? 'page' : undefined}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );
}

/** Underlined tabs over one panel. Arrow keys move between them. */
export function Tabs<T extends string>({
  label,
  tabs,
  value,
  onChange,
  className,
  panelId,
}: {
  label: string;
  tabs: readonly (T | { id: T; label: ReactNode })[];
  value: T;
  onChange: (value: T) => void;
  className?: string | undefined;
  panelId?: string | undefined;
}) {
  const ids = tabs.map((tab) => (typeof tab === 'string' ? tab : tab.id));
  function onKey(event: KeyboardEvent<HTMLDivElement>) {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const next = (ids.indexOf(value) + step + ids.length) % ids.length;
    onChange(ids[next]!);
    event.currentTarget.querySelectorAll('button')[next]?.focus();
  }
  return (
    <div role="tablist" aria-label={label} className={cx(styles.tabs, className)} onKeyDown={onKey}>
      {tabs.map((tab) => {
        const id = typeof tab === 'string' ? tab : tab.id;
        return (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={value === id}
            aria-controls={panelId}
            tabIndex={value === id ? 0 : -1}
            onClick={() => onChange(id)}
          >
            {typeof tab === 'string' ? tab : tab.label}
          </button>
        );
      })}
    </div>
  );
}

export function Switch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  disabled?: boolean | undefined;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className={styles.switch}
      onClick={() => onChange(!checked)}
    />
  );
}

/* ---- Small marks ---- */

export type Tone = 'plain' | 'blue' | 'ok' | 'warn' | 'bad';

export function Tag({
  children,
  tone = 'plain',
  className,
}: {
  children: ReactNode;
  tone?: Tone | undefined;
  className?: string | undefined;
}) {
  return (
    <span className={cx(styles.tag, className)} data-tone={tone}>
      {children}
    </span>
  );
}

/* ---- Forms ---- */

type FieldBase = {
  label: ReactNode;
  hint?: ReactNode;
  error?: string | null | undefined;
  /** The label stays for assistive technology only. */
  quiet?: boolean | undefined;
  className?: string | undefined;
};

export function Field({
  label,
  hint,
  error,
  quiet,
  className,
  icon,
  ...rest
}: FieldBase & { icon?: IconName | undefined } & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  return (
    <div className={cx(styles.field, className)}>
      <label htmlFor={id} className={quiet ? tokens.unseen : undefined}>
        {label}
      </label>
      <span className={styles.box} data-icon={icon || undefined}>
        {icon ? <Icon name={icon} size={16} /> : null}
        <input
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={hint || error ? `${id}-hint` : undefined}
          {...rest}
        />
      </span>
      {hint || error ? (
        <p id={`${id}-hint`} data-error={error ? 'true' : undefined}>
          {error ?? hint}
        </p>
      ) : null}
    </div>
  );
}

export function Area({
  label,
  hint,
  error,
  quiet,
  className,
  ...rest
}: FieldBase & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const id = useId();
  return (
    <div className={cx(styles.field, className)}>
      <label htmlFor={id} className={quiet ? tokens.unseen : undefined}>
        {label}
      </label>
      <span className={styles.box}>
        <textarea
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={hint || error ? `${id}-hint` : undefined}
          {...rest}
        />
      </span>
      {hint || error ? (
        <p id={`${id}-hint`} data-error={error ? 'true' : undefined}>
          {error ?? hint}
        </p>
      ) : null}
    </div>
  );
}

export function Select<T extends string>({
  label,
  value,
  options,
  onChange,
  hint,
  quiet,
  className,
  disabled,
}: Omit<FieldBase, 'error'> & {
  value: T;
  options: readonly (T | { id: T; label: string })[];
  onChange: (value: T) => void;
  disabled?: boolean | undefined;
}) {
  const id = useId();
  return (
    <div className={cx(styles.field, className)}>
      <label htmlFor={id} className={quiet ? tokens.unseen : undefined}>
        {label}
      </label>
      <span className={styles.box} data-select="true">
        <select
          id={id}
          value={value}
          disabled={disabled}
          aria-describedby={hint ? `${id}-hint` : undefined}
          onChange={(event) => onChange(event.target.value as T)}
        >
          {options.map((option) => {
            const own = typeof option === 'string' ? { id: option, label: option } : option;
            return (
              <option key={own.id} value={own.id}>
                {own.label}
              </option>
            );
          })}
        </select>
        <Icon name="chevronDown" size={16} />
      </span>
      {hint ? <p id={`${id}-hint`}>{hint}</p> : null}
    </div>
  );
}

/* ---- Layers ---- */

export type Choice = {
  label: string;
  onSelect: () => void;
  icon?: IconName | undefined;
  danger?: boolean | undefined;
};

/** The "···" menu of a row. */
export function MoreMenu({
  label,
  items,
  icon = 'more',
  className,
}: {
  label: string;
  items: Choice[];
  icon?: IconName | undefined;
  className?: string | undefined;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      root.current?.querySelector('button')?.focus();
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return (
    <div ref={root} className={cx(styles.more, className)}>
      <button
        type="button"
        className={styles.iconButton}
        aria-label={label}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((value) => !value)}
      >
        <Icon name={icon} size={18} />
      </button>
      <ul id={id} className={styles.menu} hidden={!open}>
        {items.map((item) => (
          <li key={item.label}>
            <button
              type="button"
              data-danger={item.danger || undefined}
              onClick={() => {
                setOpen(false);
                item.onSelect();
              }}
            >
              {item.icon ? <Icon name={item.icon} size={16} /> : null}
              {item.label}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A small modal: centred on desktop, a bottom sheet on phones. */
export function Dialog({
  open,
  onClose,
  title,
  children,
  footer,
  wide,
  className,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children?: ReactNode;
  footer?: ReactNode;
  wide?: boolean | undefined;
  className?: string | undefined;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    else if (!open && element.open) element.close();
  }, [open]);
  return (
    <dialog
      ref={dialog}
      className={cx(tokens.app, fonts, styles.dialog, className)}
      data-wide={wide || undefined}
      aria-labelledby={id}
      // React hands a nested dialog's close on to this one; only our own counts.
      onClose={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      {open ? (
        <div className={styles.dialogBody}>
          <header>
            <h2 id={id}>{title}</h2>
            <IconButton icon="close" label="Close" onClick={onClose} />
          </header>
          {children}
          {footer ? <footer>{footer}</footer> : null}
        </div>
      ) : null}
    </dialog>
  );
}

/* ---- Page furniture ---- */

export function PageHead({
  title,
  text,
  children,
  className,
}: {
  title: ReactNode;
  text?: ReactNode;
  children?: ReactNode;
  className?: string | undefined;
}) {
  return (
    <header className={cx(styles.head, className)}>
      <div>
        <h1>{title}</h1>
        {text ? <p>{text}</p> : null}
      </div>
      {children ? <div className={styles.headEnd}>{children}</div> : null}
    </header>
  );
}

/** Where an inner page sits. Phones have the back arrow instead. */
export function Crumbs({
  items,
  className,
}: {
  items: { label: string; href?: string | undefined }[];
  className?: string | undefined;
}) {
  return (
    <nav className={cx(styles.crumbs, styles.deskOnly, className)} aria-label="Breadcrumb">
      {items.map(({ label, href }) =>
        href ? (
          <span key={label}>
            <Link href={href}>{label}</Link>
            <Icon name="chevronRight" size={14} />
          </span>
        ) : (
          <span key={label} aria-current="page">
            {label}
          </span>
        ),
      )}
    </nav>
  );
}

/** The small number beside a tab or a heading. */
export const Count = ({ children }: { children: ReactNode }) => (
  <span className={styles.count}>{children}</span>
);

/** The fixed actions of an inner phone screen, with room for them at the end of the page. */
export function BottomBar({ note, children }: { note?: ReactNode; children: ReactNode }) {
  return (
    <>
      <div className={cx(styles.bottomRoom, styles.phoneOnly)} data-note={note ? '' : undefined} />
      <div className={cx(styles.bottomBar, styles.phoneOnly)}>
        {note ? <p>{note}</p> : null}
        <div>{children}</div>
      </div>
    </>
  );
}

export function Empty({
  title,
  text,
  children,
  className,
}: {
  title: string;
  text?: ReactNode;
  children?: ReactNode;
  className?: string | undefined;
}) {
  return (
    <div className={cx(styles.empty, className)}>
      <h3>{title}</h3>
      {text ? <p>{text}</p> : null}
      {children}
    </div>
  );
}

export const ui = styles;
