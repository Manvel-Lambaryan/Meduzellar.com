'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { api } from '../../app/(auth)/api';

/** What the account menu shows: the person's own data only (MA-DEC-028). */
export type Me = {
  name: string | null;
  initials: string;
  username: string | null;
  type: 'PERSONAL' | 'ORGANIZATION' | null;
};

type OwnProfile = {
  givenName: string | null;
  familyName: string | null;
  displayName: string | null;
  accountType: 'PERSONAL' | 'ORGANIZATION' | null;
};

/** "Ani Hakobyan" → "AH", "Տիգրան" → "Տ"; the first letters of the first two words. */
export function initialsOf(name: string | null): string {
  return (name ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => [...word][0]!.toLocaleUpperCase())
    .join('');
}

// Shared by the headers of one tab, so moving between screens does not blank the avatar.
// Every header asks again when it mounts; signing out or a lost session clears it.
let known: Me | null = null;
const listeners = new Set<() => void>();
const publish = (next: Me | null) => {
  known = next;
  listeners.forEach((listener) => listener());
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const forgetMe = () => publish(null);

/**
 * The signed-in person's name and account type (Identity, their own account only) and their
 * public username (Messenger), if they have one. Nothing is invented when a part is missing.
 */
export function useMe(): Me | 'loading' {
  const me = useSyncExternalStore(
    subscribe,
    () => known,
    () => null,
  );
  useEffect(() => {
    let live = true;
    void Promise.all([
      api<OwnProfile>('account/profile'),
      api<{ profile: { username: string; displayName: string } | null }>(
        '/api/v1/messenger/profile',
      ),
    ]).then(([own, messenger]) => {
      if (!live) return;
      const profile = own.ok ? own.data : null;
      const handle = messenger.ok ? messenger.data?.profile : null;
      // A provider account without a name still has the public name it chose for Messenger.
      const name = profile?.displayName ?? handle?.displayName ?? null;
      publish({
        name,
        initials: initialsOf(name),
        username: handle?.username ?? null,
        type: profile?.accountType ?? null,
      });
    });
    return () => {
      live = false;
    };
  }, []);
  return me ?? 'loading';
}

/** Where Settings opens: an Office account on its workspace, everyone else on the start page. */
export const settingsHref = () =>
  known?.type === 'ORGANIZATION' ? '/settings#office/workspace' : '/settings';
