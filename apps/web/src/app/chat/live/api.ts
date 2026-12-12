/**
 * Same-origin client for the Messenger API (`/api/v1/messenger`, `/api/v1/conversations`,
 * `/api/v1/messages`; forwarded by src/proxy.ts). The session stays in the HttpOnly cookie:
 * nothing here reads, stores or sends a token. Types mirror apps/api/src/messenger.
 */

export type ProfileView = {
  accountId: string;
  username: string;
  displayName: string;
  discoverable: boolean;
  showLastSeen: boolean;
  /** MA-DEC-037: whether contacts see this person online, typing and having read. */
  showOnline: boolean;
  showTyping: boolean;
  readReceipts: boolean;
};

export type PrivacySettings = Pick<
  ProfileView,
  'discoverable' | 'showLastSeen' | 'showOnline' | 'showTyping' | 'readReceipts'
>;

export type PersonView = { accountId: string; username: string; displayName: string };

export type SharedTerm = { code: string; label: string };

/** Another person's profile card (MA-DEC-034): only public details, presence for contacts. */
export type PersonCard = PersonView & {
  accountType: 'INDIVIDUAL' | 'OFFICE' | null;
  presence: { online: boolean; lastSeenAt: string | null } | null;
  professional: {
    status: SharedTerm | null;
    specializations: Array<SharedTerm & { level: SharedTerm | null; primary: boolean }>;
    skills: SharedTerm[];
  } | null;
  conversationId: string | null;
  blockedByMe: boolean;
};

/** A voice message's public description; the audio is at `voiceUrl(id)` for members only. */
export type VoiceInfo = {
  durationMs: number;
  /** Up to 64 levels, 0–255. */
  waveform: number[];
  mimeType: string;
  size: number;
};

/** A finished voice call in the timeline (MA-DEC-036); the message's `mine`: the viewer called. */
export type CallRecord = {
  callId: string;
  status: 'ENDED' | 'MISSED' | 'DECLINED' | 'CANCELLED' | 'BUSY' | 'FAILED';
  durationMs: number;
};

export const voiceUrl = (messageId: string) => `/api/v1/messages/${messageId}/voice`;

/** A quoted message as it is now; `UNAVAILABLE` when the viewer deleted or cleared it. */
export type ReplyView = {
  messageId: string;
  state: 'VISIBLE' | 'DELETED' | 'UNAVAILABLE';
  sequence: number | null;
  senderAccountId: string | null;
  kind: 'text' | 'voice' | 'call' | null;
  excerpt: string | null;
};

export type ReactionView = { emoji: string; accountIds: string[]; mine: boolean };

export type DraftView = {
  text: string;
  replyToMessageId: string | null;
  revision: number;
  updatedAt: string;
};

export type PinView = { message: MessageView; pinnedByMe: boolean; pinnedAt: string };

export type Preferences = {
  mute?: 'off' | '8h' | '1w' | 'always';
  archived?: boolean;
  pinned?: boolean;
  markedUnread?: boolean;
};

export type MessageView = {
  id: string;
  conversationId: string;
  sequence: number;
  senderAccountId: string;
  mine: boolean;
  clientMessageId: string | null;
  state: 'VISIBLE' | 'DELETED';
  /** `voice` (MA-DEC-035): `text` is null and `voice` describes the recording. */
  kind: 'text' | 'voice' | 'call';
  text: string | null;
  voice: VoiceInfo | null;
  /** `call` (MA-DEC-036): how a voice call ended. */
  call: CallRecord | null;
  revision: number;
  createdAt: string;
  editedAt: string | null;
  deletedAt: string | null;
  reply: ReplyView | null;
  /** 0: written here; n: forwarded n times on its way. */
  forwardHops: number;
  reactions: ReactionView[];
  reactionVersion: number;
};

export type ConversationView = {
  id: string;
  kind: 'private';
  peer: PersonView & { online: boolean; lastSeenAt: string | null };
  lastSequence: number;
  lastMessageAt: string | null;
  delivered: number;
  read: number;
  peerDelivered: number;
  peerRead: number;
  unread: number;
  lastMessage: MessageView | null;
  blockedByMe: boolean;
  canSend: boolean;
  /** The viewer's own preferences (MA-DEC-037), the same on all their devices. */
  muted: boolean;
  mutedUntil: string | null;
  archived: boolean;
  pinnedAt: string | null;
  markedUnread: boolean;
  clearedSequence: number;
  draft: DraftView | null;
  pinsVersion: number;
};

export type MessengerError = {
  code: string;
  reason?: string;
  retryAfter?: number;
};

export type Result<T> =
  { ok: true; status: number; data: T } | { ok: false; status: number; error: MessengerError };

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export async function call<T = null>(
  path: string,
  init: { method?: Method; body?: unknown; signal?: AbortSignal } = {},
): Promise<Result<T>> {
  const method = init.method ?? (init.body === undefined ? 'GET' : 'POST');
  const hasBody = init.body !== undefined;
  let response: Response;
  try {
    response = await fetch(`/api/v1/${path}`, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(hasBody ? { body: JSON.stringify(init.body) } : {}),
      ...(init.signal ? { signal: init.signal } : {}),
    });
  } catch {
    if (init.signal?.aborted) return { ok: false, status: 0, error: { code: 'ABORTED' } };
    return { ok: false, status: 0, error: { code: 'NETWORK' } };
  }
  return answer<T>(response);
}

/** Sends raw bytes (a voice recording) with its own content type; answers like `call`. */
export async function upload<T>(path: string, body: Blob, type: string): Promise<Result<T>> {
  let response: Response;
  try {
    response = await fetch(`/api/v1/${path}`, {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { Accept: 'application/json', 'Content-Type': type },
      body,
    });
  } catch {
    return { ok: false, status: 0, error: { code: 'NETWORK' } };
  }
  return answer<T>(response);
}

async function answer<T>(response: Response): Promise<Result<T>> {
  const text = await response.text().catch(() => '');
  let json: unknown;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (response.ok) return { ok: true, status: response.status, data: json as T };
  const error = (json as { error?: MessengerError } | null)?.error;
  return {
    ok: false,
    status: response.status,
    error:
      error && typeof error.code === 'string'
        ? error
        : { code: response.status >= 500 ? 'UNAVAILABLE' : 'UNKNOWN' },
  };
}

/** A failure worth retrying with the same request (the server deduplicates sends). */
export function isTransient(result: { ok: false; status: number }): boolean {
  return result.status === 0 || result.status === 429 || result.status >= 500;
}

/** Real private conversations have UUID ids; sample conversations never do. */
export const isLiveId = (id: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

export const usernamePattern = /^[a-z][a-z0-9_]{2,31}$/;
