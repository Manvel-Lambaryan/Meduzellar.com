'use client';

/**
 * The signed-in account as Identity reports it: `GET /api/v1/auth/account` and
 * `GET /api/v1/auth/account/profile`. Email address and phone number are never sent to the
 * browser here, only their states. The session stays in the HttpOnly cookie.
 */

import { useCallback, useEffect, useState } from 'react';
import { api, type AccountStatus, type ApiError } from '../(auth)/api';
import { Loading, Problem, Row } from './parts';
import s from './settings.module.css';

type OwnProfile = {
  displayName: string | null;
  accountType: 'PERSONAL' | 'ORGANIZATION' | null;
};

export function AccountCard() {
  const [state, set] = useState<
    | { kind: 'loading' }
    | { kind: 'error'; error: ApiError }
    | { kind: 'ready'; status: AccountStatus; profile: OwnProfile | null }
  >({ kind: 'loading' });
  const load = useCallback(() => {
    set({ kind: 'loading' });
    void Promise.all([api<AccountStatus>('account'), api<OwnProfile>('account/profile')]).then(
      ([status, profile]) => {
        if (!status.ok) set({ kind: 'error', error: status.error });
        else set({ kind: 'ready', status: status.data, profile: profile.ok ? profile.data : null });
      },
    );
  }, []);
  useEffect(load, [load]);
  if (state.kind === 'loading') return <Loading />;
  if (state.kind === 'error') return <Problem error={state.error} retry={load} />;
  const { status, profile } = state;
  const type =
    profile?.accountType === 'ORGANIZATION'
      ? 'Office'
      : profile?.accountType === 'PERSONAL'
        ? 'Individual'
        : 'Not chosen yet';
  const methods = [
    status.hasPassword && 'Password',
    status.providers.includes('google') && 'Google',
    status.providers.includes('github') && 'GitHub',
  ].filter(Boolean);
  const state_ = status.state.charAt(0) + status.state.slice(1).toLowerCase();
  return (
    <>
      <Row label="Name">
        <span className={s.liveValue}>{profile?.displayName ?? 'Not set'}</span>
      </Row>
      <Row label="Account type">
        <span className={s.liveValue}>{type}</span>
      </Row>
      <Row label="Account status">
        <span className={s.liveValue}>{state_}</span>
      </Row>
      <Row label="Email verification">
        <span className={s.liveValue}>{status.emailVerified ? 'Verified' : 'Not verified'}</span>
      </Row>
      <Row
        label="Phone verification"
        detail="Phone codes return when SMS is turned on; sensitive operations will require them."
      >
        <span className={s.liveValue}>{status.phoneVerified ? 'Verified' : 'Not verified'}</span>
      </Row>
      <Row label="Sign-in methods" detail="Apple sign-in is not available.">
        <span className={s.liveValue}>{methods.length ? methods.join(', ') : '—'}</span>
      </Row>
    </>
  );
}
