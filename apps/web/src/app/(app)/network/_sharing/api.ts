import { api } from '../../../(auth)/api';
import type { ConversationView, PersonView } from '../../../chat/live/api';

/** Sharing a post into messages, and reading it back. Mirrors apps/api/src/sharing and feed. */
export type SharedPost =
  | { id: string; state: 'unavailable' }
  | {
      id: string;
      state: 'available';
      author: { kind: 'person' | 'office'; id: string };
      kind: string;
      excerpt: string;
      truncated: boolean;
      edited: boolean;
      createdAt: string;
      version: number;
      media: { kind: 'image' | 'video'; id: string; count: number } | null;
      pollQuestion: string | null;
    };

export type ShareResult =
  | { accountId: string; status: 'sent'; conversationId: string }
  | {
      accountId: string;
      status: 'failed';
      reason: 'post_unavailable' | 'unavailable' | 'rate_limited' | 'retry';
    };

/** The server's limits. */
export const maxShareRecipients = 10;
export const sharedPostBatch = 50;

export const sharing = {
  send: (body: { shareId: string; postId: string; recipients: string[]; text: string }) =>
    api<{ results: ShareResult[] }>('/api/v1/network/shares', { method: 'POST', body }),
  posts: (ids: readonly string[]) =>
    api<{ items: SharedPost[] }>(
      `/api/v1/network/feed/shared-posts?${new URLSearchParams({ ids: ids.join(',') }).toString()}`,
    ),
  conversations: () => api<{ items: ConversationView[] }>('/api/v1/conversations'),
  /** Only people a message could be sent to now. */
  recipients: (q: string) =>
    api<{ items: PersonView[] }>(
      `/api/v1/messenger/people?${new URLSearchParams({ q, for: 'share' }).toString()}`,
    ),
};

/** Fired when something happened that may change what this person is allowed to see. */
export const accessChanged = 'mdz:access-changed';

export const sharedMediaUrl = (postId: string, media: { kind: 'image' | 'video'; id: string }) =>
  `/api/v1/network/feed/posts/${postId}/media/${media.id}/${media.kind === 'video' ? 'poster' : 'thumbnail'}`;
