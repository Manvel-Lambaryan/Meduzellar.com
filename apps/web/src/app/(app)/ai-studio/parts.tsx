'use client';

/** The pieces every Studio section is made of. */
import { useState, type ReactNode } from 'react';
import { Button, Dialog, Field, Tag, type Tone } from '../../../components/shell/ui';
import type { Loaded } from './use-load';
import styles from './ai-studio.module.css';

export function Panel({
  title,
  text,
  actions,
  children,
}: {
  title?: string | undefined;
  text?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section className={styles.panel} {...(title ? { 'aria-label': title } : {})}>
      {title || actions ? (
        <header className={styles.panelHead}>
          <div>
            {title ? <h2>{title}</h2> : null}
            {text ? <p>{text}</p> : null}
          </div>
          {actions ? <div className={styles.actions}>{actions}</div> : null}
        </header>
      ) : null}
      {children}
    </section>
  );
}

export function Notice({ tone, children }: { tone: 'info' | 'warn' | 'bad'; children: ReactNode }) {
  return (
    <div className={styles.notice} data-tone={tone} role={tone === 'info' ? 'status' : 'alert'}>
      {children}
    </div>
  );
}

/** Loading and failure around a resource, then its content. */
export function Resource<T>({ of, children }: { of: Loaded<T>; children: (data: T) => ReactNode }) {
  if (of.data !== undefined) {
    return (
      <>
        {of.error ? <Notice tone="warn">{of.error}</Notice> : null}
        {children(of.data)}
      </>
    );
  }
  if (of.error) {
    return (
      <Notice tone="bad">
        {of.error} <Button onClick={() => void of.reload()}>Try again</Button>
      </Notice>
    );
  }
  return (
    <p className={styles.loading} role="status">
      Loading…
    </p>
  );
}

const statusTones: Record<string, Tone> = {
  published: 'ok',
  indexed: 'ok',
  passed: 'ok',
  succeeded: 'ok',
  resolved: 'ok',
  review: 'warn',
  reviewing: 'warn',
  confirmed: 'blue',
  new: 'blue',
  failed: 'bad',
  rejected: 'bad',
  draft: 'plain',
};

export function Status({ value }: { value: string }) {
  return <Tag tone={statusTones[value] ?? 'plain'}>{value}</Tag>;
}

export const date = (value: string | null) =>
  value
    ? new Date(value).toLocaleString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—';

export const short = (id: string) => id.slice(0, 8);

/** A question before something that can't be undone, or that changes what everyone sees. */
export function Confirm({
  open,
  title,
  children,
  action,
  danger,
  note,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  action: string;
  danger?: boolean | undefined;
  /** Asks for a short note kept with the release. */
  note?: boolean | undefined;
  onConfirm: (note: string) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState('');
  const close = () => {
    setText('');
    onClose();
  };
  return (
    <Dialog
      open={open}
      onClose={close}
      title={title}
      footer={
        <>
          <Button onClick={close}>Cancel</Button>
          <Button
            kind={danger ? 'danger' : 'primary'}
            onClick={() => {
              onConfirm(text.trim());
              close();
            }}
          >
            {action}
          </Button>
        </>
      }
    >
      <div className={styles.stack}>
        {children}
        {note ? (
          <Field
            label="Note (optional)"
            maxLength={500}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        ) : null}
      </div>
    </Dialog>
  );
}

/** A table that turns into stacked rows on phones; cells carry their column's name. */
export function Table<Row>({
  label,
  columns,
  rows,
  keyOf,
  empty,
}: {
  label: string;
  columns: Array<{ name: string; cell: (row: Row) => ReactNode; wide?: boolean }>;
  rows: readonly Row[];
  keyOf: (row: Row) => string;
  empty: string;
}) {
  if (!rows.length) return <p className={styles.emptyRow}>{empty}</p>;
  return (
    <table className={styles.table} aria-label={label}>
      <thead>
        <tr>
          {columns.map((column) => (
            <th key={column.name} scope="col" data-wide={column.wide || undefined}>
              {column.name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={keyOf(row)}>
            {columns.map((column) => (
              <td key={column.name} data-label={column.name} data-wide={column.wide || undefined}>
                {column.cell(row)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Comma- or line-separated words as a list. */
export const list = (value: string, separator: RegExp = /[\n,]/) =>
  value
    .split(separator)
    .map((entry) => entry.trim())
    .filter(Boolean);
