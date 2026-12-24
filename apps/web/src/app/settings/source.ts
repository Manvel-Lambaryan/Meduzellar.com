'use client';

/**
 * One service answer behind a settings screen. A route the server does not have means the
 * feature is not installed, so the screen shows its preview; other failures are reported.
 */
import { useCallback, useEffect, useState } from 'react';
import { api, type AccountStatus, type ApiError } from '../(auth)/api';
import { unavailable } from './parts';

export type Source<T> =
  | { kind: 'loading' }
  | { kind: 'sample' }
  | { kind: 'live'; data: T }
  | { kind: 'error'; error: ApiError; status: number };

export function useSource<T>(path: string) {
  const [state, setState] = useState<Source<T>>({ kind: 'loading' });
  const load = useCallback(() => {
    void api<T>(path).then((result) => {
      if (result.ok) setState({ kind: 'live', data: result.data });
      else if (unavailable(result.error, result.status)) setState({ kind: 'sample' });
      else setState({ kind: 'error', error: result.error, status: result.status });
    });
  }, [path]);
  useEffect(load, [load]);
  const set = useCallback((data: T) => setState({ kind: 'live', data }), []);
  return { state, set, reload: load };
}

/** The signed-in account. With no account service at all, every screen shows its preview. */
export type Account =
  { kind: 'sample' } | { kind: 'live'; status: AccountStatus; reload: () => void };
