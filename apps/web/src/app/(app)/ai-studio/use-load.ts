'use client';

/** Reads one Studio resource; a newer request wins over an older one that answers late. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { problem, studio, type StudioError } from './api';

export type Loaded<T> = {
  data: T | undefined;
  error: string | null;
  loading: boolean;
  status: number;
  reload: () => Promise<void>;
  set: (data: T) => void;
};

export function useLoad<T>(path: string | null): Loaded<T> {
  const [state, setState] = useState<{
    path: string | null;
    data?: T | undefined;
    error: string | null;
    status: number;
  }>({ path: null, error: null, status: 0 });
  const latest = useRef(0);

  const load = useCallback(async () => {
    if (path === null) return;
    const request = ++latest.current;
    const result = await studio<T>(path);
    if (request !== latest.current) return;
    if (result.ok) setState({ path, data: result.data, error: null, status: result.status });
    else {
      setState((previous) => ({
        path,
        // A failed refresh keeps what was already shown.
        data: previous.path === path ? previous.data : undefined,
        error: problem(result.error as StudioError),
        status: result.status,
      }));
    }
  }, [path]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const set = useCallback((data: T) => setState({ path, data, error: null, status: 200 }), [path]);

  const current = state.path === path;
  return {
    data: current ? state.data : undefined,
    error: current ? state.error : null,
    loading: path !== null && !current,
    status: current ? state.status : 0,
    reload: load,
    set,
  };
}
