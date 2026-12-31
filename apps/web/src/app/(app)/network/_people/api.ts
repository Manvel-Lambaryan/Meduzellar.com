import { api } from '../../../(auth)/api';
import type { PersonCard as MessengerCard } from '../../../chat/live/api';

/** People as `/api/v1/network/people` answers them. Mirrors apps/api/src/people. */
export type NetworkCard = {
  accountId: string;
  username: string;
  displayName: string;
  accountType: 'INDIVIDUAL' | 'OFFICE' | null;
  title: string | null;
};
export type NetworkProfile = NetworkCard & {
  self: boolean;
  blockedByMe: boolean;
  professional: NonNullable<MessengerCard['professional']> | null;
  relationship: {
    following: boolean;
    followedBy: boolean;
    connection: 'none' | 'connected' | 'request-sent' | 'request-received';
  } | null;
  canMessage: boolean;
};

/** The server's limit for one request. */
export const cardBatch = 100;

export const people = {
  profile: (accountId: string) =>
    api<NetworkProfile>(`/api/v1/network/people/${encodeURIComponent(accountId)}`),
  cards: (accountIds: readonly string[]) =>
    api<{ items: NetworkCard[] }>(
      `/api/v1/network/people?${new URLSearchParams({ ids: accountIds.join(',') }).toString()}`,
    ),
};

export const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => Array.from(part)[0]?.toUpperCase() ?? '')
    .join('');

export const profileHref = (accountId: string) =>
  `/network/profiles/${encodeURIComponent(accountId)}`;

export const isAccountId = (id: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
