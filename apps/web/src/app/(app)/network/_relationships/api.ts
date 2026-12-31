import { api, type ApiResult } from '../../../(auth)/api';

/**
 * The signed-in account's real relationship actions. For real account ids only: the Network
 * pages still show sample profiles, which must never be passed here.
 */
export type RelationshipStatus = {
  accountId: string;
  following: boolean;
  followedBy: boolean;
  connection: 'none' | 'connected' | 'request-sent' | 'request-received';
};
type Page = { items: { accountId: string }[]; nextCursor: string | null };

const root = '/api/v1/network';
const person = (accountId: string) => `${root}/relationships/${encodeURIComponent(accountId)}`;
const pending = new Map<string, Promise<ApiResult<unknown>>>();

/** A second press while the first is on its way gets the same answer, not a second request. */
function once<T>(method: 'POST' | 'DELETE', path: string, body?: unknown) {
  const key = `${method} ${path} ${JSON.stringify(body ?? null)}`;
  let request = pending.get(key) as Promise<ApiResult<T>> | undefined;
  if (!request) {
    request = api<T>(path, { method, ...(body === undefined ? {} : { body }) }).finally(() =>
      pending.delete(key),
    );
    pending.set(key, request);
  }
  return request;
}
const change = (method: 'POST' | 'DELETE', accountId: string, action: string) =>
  once<RelationshipStatus>(method, `${person(accountId)}/${action}`);
const list = (path: string, cursor: string | null, query: Record<string, string> = {}) => {
  const search = new URLSearchParams({ ...query, ...(cursor ? { cursor } : {}) }).toString();
  return api<Page>(`${root}/${path}${search ? `?${search}` : ''}`);
};

export const relationships = {
  statuses: (accountIds: readonly string[]) =>
    api<{ items: RelationshipStatus[] }>(
      `${root}/relationships?${new URLSearchParams({ ids: accountIds.join(',') }).toString()}`,
    ),
  follow: (accountId: string) => change('POST', accountId, 'follow'),
  unfollow: (accountId: string) => change('DELETE', accountId, 'follow'),
  connect: (accountId: string) => change('POST', accountId, 'connection-request'),
  cancelRequest: (accountId: string) => change('DELETE', accountId, 'connection-request'),
  accept: (accountId: string) => change('POST', accountId, 'connection-request/accept'),
  decline: (accountId: string) => change('POST', accountId, 'connection-request/decline'),
  removeConnection: (accountId: string) => change('DELETE', accountId, 'connection'),
  connections: (cursor: string | null = null) => list('connections', cursor),
  requests: (direction: 'incoming' | 'outgoing', cursor: string | null = null) =>
    list('connection-requests', cursor, { direction }),
  /** Blocking is platform-wide and owned by Messenger. */
  block: (accountId: string) => once('POST', '/api/v1/messenger/blocks', { accountId }),
  unblock: (accountId: string) =>
    once('DELETE', `/api/v1/messenger/blocks/${encodeURIComponent(accountId)}`),
};
