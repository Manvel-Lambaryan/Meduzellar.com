'use client';

/** Small building blocks shared by the Live settings cards (./live.tsx and its siblings). */

import { useCallback, useEffect, useState } from 'react';
import { generalMessage, type ApiError, type ApiResult } from '../(auth)/api';
import { Icon } from '../chat/icons';
import s from './settings.module.css';

export const when = (value: string | null) =>
  value
    ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(
        new Date(value),
      )
    : '—';

export function Row({
  label,
  detail,
  kind = 'status',
  children,
}: {
  label: string;
  detail?: string | undefined;
  kind?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={s.row} data-kind={kind}>
      <div className={s.copy}>
        <div>
          <strong>{label}</strong>
          {detail && <p>{detail}</p>}
        </div>
      </div>
      {children}
    </div>
  );
}

/** A route the server does not have (feature switched off) answers 404 or 503. */
export const unavailable = (error: ApiError, status?: number) =>
  status === 404 ||
  error.code === 'MESSENGER_UNAVAILABLE' ||
  error.code === 'NOT_AVAILABLE' ||
  error.code === 'NOT_FOUND';

export function Problem({
  error,
  retry,
  status,
}: {
  error: ApiError;
  retry: () => void;
  status?: number | undefined;
}) {
  return (
    <div className={s.liveProblem} role="alert">
      <Icon name="info" />
      <span>
        {unavailable(error, status)
          ? 'This setting is not available on this server.'
          : generalMessage(error)}
      </span>
      <button type="button" onClick={retry}>
        Try again
      </button>
    </div>
  );
}

/** A refused change: says nothing was saved, and why when the reason is known. */
export function NotSaved({ error, text }: { error: ApiError | null; text?: string | null }) {
  if (!error && !text) return null;
  return (
    <p className={s.liveProblem} role="alert">
      <Icon name="info" />
      <span>{text ?? `Not saved. ${generalMessage(error!)}`}</span>
    </p>
  );
}

export function Saved({ text }: { text: string | null }) {
  return text ? (
    <p className={s.liveNote} role="status">
      {text}
    </p>
  ) : null;
}

export const Loading = () => (
  <p className={s.liveNote} role="status">
    Loading…
  </p>
);

export type Load<T> =
  | { kind: 'loading' }
  | { kind: 'error'; error: ApiError; status: number }
  | { kind: 'ready'; data: T };

/** Reads one API answer; `reload` reads it again, `set` replaces it after a save. */
export function useLoad<T>(read: () => Promise<ApiResult<T>>) {
  const [state, setState] = useState<Load<T>>({ kind: 'loading' });
  // The first `read` is kept: every card passes the same request on each render.
  const [request] = useState(() => read);
  const reload = useCallback(() => {
    void request().then((result) =>
      setState(
        result.ok
          ? { kind: 'ready', data: result.data }
          : { kind: 'error', error: result.error, status: result.status },
      ),
    );
  }, [request]);
  useEffect(reload, [reload]);
  const set = useCallback((data: T) => setState({ kind: 'ready', data }), []);
  return { state, reload, set };
}
