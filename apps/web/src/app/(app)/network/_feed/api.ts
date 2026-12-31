import { api, type ApiResult } from '../../../(auth)/api';
import type { Audience, Reaction, Responses, Poll } from './rules';

export type PersonalVisibility = Exclude<Audience, 'Office Members'>;
export type TextPost = {
  id: string;
  author: { kind: 'person' | 'office'; id: string };
  text: string;
  kind:
    'text' | 'thoughts' | 'poll' | 'media' | 'project' | 'repository' | 'article' | 'achievement';
  linked?: ({ available: false } | { available: true; kind: string; id: string; title: string })[];
  comments: Responses;
  original?: TextPost | null;
  visibility: Audience;
  state: 'active';
  version: number;
  contentVersion: number;
  createdAt: string;
  updatedAt: string;
};
type Receipt = { id: string; state: 'deleted' | 'archived'; version: number };
const path = '/api/v1/network/feed/posts';
const item = (id: string) => path + '/' + encodeURIComponent(id);
type PostEnvelope = {
  operation: 'publish' | 'edit';
  target: string;
  version: number;
  payload: object;
};
async function writePost(e: PostEnvelope): Promise<ApiResult<TextPost>> {
  const raw = JSON.stringify(e.payload);
  if (new TextEncoder().encode(raw).length <= 15000) {
    const editing = e.operation === 'edit';
    return api<TextPost>(editing ? item(e.target) : path, {
      method: editing ? 'PATCH' : 'POST',
      body: e.payload,
      ...(editing ? { ifMatch: e.version } : {}),
    });
  }
  const transfer = crypto.randomUUID();
  const chunks = draftParts(JSON.stringify(e));
  if (chunks.length > 8) return { ok: false, status: 400, error: { code: 'VALIDATION_FAILED' } };
  for (const [part, body] of chunks.entries()) {
    const staged = await api(draftsPath + '/chunks', {
      method: 'POST',
      body: { transfer, part, body },
    });
    if (!staged.ok) return staged;
  }
  return api<TextPost>('/api/v1/network/feed/post-payloads', {
    method: 'POST',
    body: {
      operation: e.operation,
      target: e.target,
      version: e.version,
      transfer,
      parts: chunks.length,
    },
  });
}
const transition = (id: string, version: number, action: 'archive' | 'restore') =>
  api<Receipt | TextPost>(item(id) + '/' + action, { method: 'POST', ifMatch: version, body: {} });

// The editor stays in preview until real publication and authorization are available.
// Generate requestId once per new submission and retain it across transport retries.
export type ReactionKind = Uppercase<Reaction>;
type Summary = {
  total: number;
  counts: Record<ReactionKind, number>;
  top: ReactionKind[];
  mine: ReactionKind | null;
};
type Page<T> = { items: T[]; nextCursor: string | null };
type PageParams = { cursor?: string; size?: '3' | '20' };
type Content = { text?: string; code?: string; language?: string; images?: string[] };
type DiscussionItem = {
  id: string;
  author: TextPost['author'];
  text: string;
  code: string | null;
  language: string | null;
  images: string[];
  hidden: boolean;
  pin: number | null;
  version: number;
  createdAt: string;
  reactions: number;
  parentId: string | null;
  unavailableParent: boolean;
  replyTo: string | null;
  level: 0 | 1;
};
type DiscussionPage = Page<DiscussionItem> & { total: number };
type Ballot = {
  version: number;
  question: string;
  multiple: boolean;
  deadline: string;
  closed: boolean;
  choices: number[];
  voters: number | null;
  options: { position: number; label: string; votes?: number; percent?: number }[];
};
export type CompletedPoll = Omit<Ballot, 'choices'>;
type Version = { id: string; version: number };
const endpoint = (id: string) => item(id) + '/engagement';
// The shared transport has no signal option. Ignore cancelled reads without replaying mutations.
async function query<T>(
  id: string,
  action: string,
  filters: Record<string, string | undefined> = {},
  signal?: AbortSignal,
): Promise<ApiResult<T>> {
  const cancelled = { ok: false, status: 0, error: { code: 'CANCELLED' } } as const;
  if (signal?.aborted) return cancelled;
  const params = new URLSearchParams({ action });
  for (const [k, v] of Object.entries(filters)) if (v !== undefined) params.set(k, v);
  const result = await api<T>(endpoint(id) + '?' + params.toString());
  return signal?.aborted ? cancelled : result;
}
const command = <T>(id: string, action: string, data: object = {}) =>
  api<T>(endpoint(id), { method: 'POST', body: { ...data, action } });
// Use one instance per mounted composer. Never coalesce between accounts.
export function submission() {
  const pending = new Set<string>();
  return async <T>(key: string, send: () => Promise<ApiResult<T>>): Promise<ApiResult<T>> => {
    if (pending.has(key)) return { ok: false, status: 409, error: { code: 'ALREADY_SUBMITTING' } };
    pending.add(key);
    try {
      return await send();
    } finally {
      pending.delete(key);
    }
  };
}
export const feedApi = {
  permissions: (id: string, signal?: AbortSignal) =>
    query<
      Record<
        | 'edit'
        | 'delete'
        | 'archive'
        | 'pin'
        | 'react'
        | 'comment'
        | 'reactors'
        | 'vote'
        | 'repost'
        | 'thoughts'
        | 'external'
        | 'messenger'
        | 'save'
        | 'download',
        boolean
      >
    >(id, 'permissions', {}, signal),
  summary: (id: string, signal?: AbortSignal) =>
    query<{
      comments: number;
      reactions: Summary;
      reposts: number;
      reposted: boolean;
      saved: boolean | null;
    }>(id, 'summary', {}, signal),
  commentLink: (id: string, commentId: string) =>
    query<{ link: string; external: boolean; messenger: false }>(id, 'sharing', { commentId }),
  inlineComments: (id: string, commentId?: string) =>
    query<DiscussionPage>(id, 'comments', { size: '3', commentId }),
  commentSummary: (id: string, commentId: string) => query<Summary>(id, 'summary', { commentId }),
  react: (id: string, kind: ReactionKind | null = 'LIKE', commentId?: string, officeId?: string) =>
    command<Summary>(id, 'reaction', { kind, commentId, officeId }),
  reactors: (
    id: string,
    filters: PageParams & { commentId?: string; kind?: ReactionKind } = {},
    signal?: AbortSignal,
  ) =>
    query<Page<{ actor: TextPost['author']; kind: ReactionKind; name?: string; avatar?: string }>>(
      id,
      'reactors',
      filters,
      signal,
    ),
  comments: (
    id: string,
    filters: PageParams & {
      commentId?: string;
      sort?: 'MOST_RELEVANT' | 'MOST_RECENT' | 'TOP';
    } = {},
    signal?: AbortSignal,
  ) => query<DiscussionPage>(id, 'comments', filters, signal),
  hidden: (id: string, filters: PageParams = {}) => query<DiscussionPage>(id, 'hidden', filters),
  comment: (id: string, commentId: string) => query<DiscussionItem>(id, 'comment', { commentId }),
  notificationThread: (id: string, commentId: string, signal?: AbortSignal) =>
    query<{ items: { id: string; text: string; author?: TextPost['author'] }[] }>(
      id,
      'notification-thread',
      { commentId },
      signal,
    ),
  thread: (id: string, commentId: string) =>
    query<{ items: DiscussionItem[] }>(id, 'thread', { commentId }),
  addComment: (id: string, requestId: string, content: Content, parentId?: string) =>
    command<Version>(id, 'comment', { ...content, requestId, parentId }),
  editComment: (id: string, commentId: string, version: number, content: Content) =>
    command<Version>(id, 'edit', { ...content, commentId, version }),
  impact: (id: string, commentId: string) =>
    query<{ affected: number; descendants: number; confirmation: string }>(id, 'impact', {
      commentId,
    }),
  deleteComment: (id: string, commentId: string, confirmation: string) =>
    command<{ deleted: number; total: number }>(id, 'delete', { commentId, confirmation }),
  hide: (id: string, commentId: string, hidden: boolean) =>
    command<{ hidden: boolean }>(id, 'hide', { commentId, hidden }),
  pins: (id: string, previous: string[], order: string[]) =>
    command<{ pins: string[] }>(id, 'pins', { previous, order }),
  permission: (id: string, version: number, mode: Responses) =>
    command<{ version: number; comments: Responses }>(id, 'permission', { version, mode }),
  report: (id: string, commentId: string, reason: string) =>
    command<{ reported: boolean }>(id, 'report', { commentId, reason }),
  sharing: (id: string) =>
    query<{ link: string; external: boolean; messenger: boolean }>(id, 'sharing'),
  messengerEligibility: (id: string, recipient: string) =>
    command<{ eligible: boolean }>(id, 'messenger', { recipient }),
  save: (id: string, enabled: boolean) => command<{ saved: boolean }>(id, 'save', { enabled }),
  repost: (id: string, enabled: boolean) =>
    command<{ reposted: boolean }>(id, 'repost', { enabled }),
  thoughts: (originalId: string, text: string, visibility: PersonalVisibility, requestId: string) =>
    writePost({
      operation: 'publish',
      target: requestId,
      version: 0,
      payload: { originalId, text, visibility, requestId },
    }),
  publishPoll: (poll: Poll, text: string, visibility: PersonalVisibility, requestId: string) =>
    writePost({
      operation: 'publish',
      target: requestId,
      version: 0,
      payload: { poll, text, visibility, requestId },
    }),
  pollResults: (id: string, signal?: AbortSignal) =>
    query<CompletedPoll>(id, 'poll-results', {}, signal),
  poll: (id: string, signal?: AbortSignal) => query<Ballot>(id, 'poll', {}, signal),
  vote: (id: string, choices: number[]) => command<Ballot>(id, 'vote', { choices }),
  withdraw: (id: string) => command<Ballot>(id, 'vote', { choices: [] }),
  closePoll: (id: string) => command<Ballot>(id, 'close'),
  editPoll: (id: string, version: number, poll: Poll) =>
    command<Ballot>(id, 'edit-poll', { version, poll }),
  pinPost: (id: string, version: number, enabled: boolean) =>
    command<{ version: number; pinned: boolean }>(id, 'pin-post', { version, enabled }),
  list(cursor?: string, weak = false) {
    const params = new URLSearchParams();
    if (cursor) params.set('cursor', cursor);
    if (weak) params.set('weak', '1');
    return api<{ items: TextPost[]; nextCursor: string | null }>(
      path + (params.size ? '?' + params.toString() : ''),
    );
  },
  get: (id: string) => api<TextPost>(item(id)),
  publish: (text: string, visibility: PersonalVisibility, requestId: string) =>
    writePost({
      operation: 'publish',
      target: requestId,
      version: 0,
      payload: { text, visibility, requestId },
    }),
  edit: (id: string, version: number, text: string) =>
    writePost({ operation: 'edit', target: id, version, payload: { text } }),
  visibility: (id: string, version: number, visibility: PersonalVisibility) =>
    api<TextPost>(item(id) + '/visibility', {
      method: 'PATCH',
      ifMatch: version,
      body: { visibility },
    }),
  archive: (id: string, version: number) => transition(id, version, 'archive'),
  restore: (id: string, version: number) => transition(id, version, 'restore'),
  remove: (id: string, version: number) =>
    api<Receipt>(item(id), { method: 'DELETE', ifMatch: version }),
};

type Output = {
  variant: string;
  mime: string;
  width: number;
  height: number;
  bytes: number;
  duration?: number;
  audio?: boolean;
};
export type MediaAsset = {
  id: string;
  alt?: string;
  cover?: string;
  variants: Output[];
  captions?: { language: string; format: 'srt' | 'vtt'; text: string };
};
type UploadTicket = {
  number: number;
  url: string;
  method: 'PUT';
  headers: Record<string, string>;
  expiresAt: string;
};
type Upload = {
  multipart?: { partBytes: number; totalBytes: number };
  confirmed?: number[];
  tickets?: UploadTicket[];
  id: string;
  received: number;
  bytes: number;
  state:
    | 'CREATED'
    | 'UPLOADING'
    | 'UPLOADED'
    | 'VALIDATING'
    | 'PROCESSING'
    | 'READY'
    | 'FAILED'
    | 'CANCELLED'
    | 'EXPIRED';
  resumable: boolean;
  failure: string | null;
  media: MediaAsset | null;
};
const uploadsPath = '/api/v1/network/feed/uploads';
const upload = (id: string) => uploadsPath + '/' + encodeURIComponent(id);
export const feedMediaApi = {
  start: (input: {
    requestId: string;
    mime: string;
    bytes: number;
    digest: string;
    frame?: number;
    partBytes?: number;
  }) => api<Upload>(uploadsPath, { method: 'POST', body: input }),
  status: (id: string) => api<Upload>(upload(id)),
  action: (id: string, action: 'finish' | 'retry' | 'cancel' | 'sync') =>
    api<Upload>(upload(id), { method: 'POST', body: { action } }),
  metadata: (
    id: string,
    metadata: { alt?: string; cover?: string | null; captions?: MediaAsset['captions'] | null },
  ) => api<Upload>(upload(id), { method: 'POST', body: { ...metadata, action: 'metadata' } }),
  authorize: (id: string, parts: { number: number; bytes: number; sha256: string }[]) =>
    api<Upload>(upload(id), { method: 'POST', body: { action: 'authorize', parts } }),
  list: (post: string) => api<MediaAsset[]>(item(post) + '/media'),
  url: (post: string, asset: string, variant: string, comment?: string, download = false) => {
    const query = new URLSearchParams();
    if (comment) query.set('comment', comment);
    if (download) query.set('download', '1');
    return (
      item(post) +
      '/media/' +
      encodeURIComponent(asset) +
      '/' +
      encodeURIComponent(variant) +
      (query.size ? '?' + query : '')
    );
  },
  downloads: (post: string, version: number, downloads: boolean) =>
    api<{ downloads: boolean; version: number }>(item(post) + '/media', {
      method: 'PATCH',
      ifMatch: version,
      body: { downloads },
    }),
  publish: (text: string, visibility: PersonalVisibility, requestId: string, media: string[]) =>
    writePost({
      operation: 'publish',
      target: requestId,
      version: 0,
      payload: { text, visibility, requestId, media },
    }),
  edit: (post: string, text: string, version: number, media: string[]) =>
    writePost({ operation: 'edit', target: post, version, payload: { text, media } }),
};

// Continue only after the caller has verified the selected file matches the
// digest used to start the upload. The server verifies the entire file again.
export async function resumeUpload(
  uploadId: string,
  file: File,
  options: { signal?: AbortSignal; progress: (done: number, total: number) => void },
) {
  const cancelled = { ok: false, status: 0, error: { code: 'CANCELLED' } } as const;
  const first = await feedMediaApi.status(uploadId);
  if (options.signal?.aborted) return cancelled;
  if (!first.ok || !first.data.resumable) return first;
  const { bytes, multipart, confirmed = [] } = first.data;
  if (!multipart)
    return { ok: false, status: 503, error: { code: 'DEPENDENCY_UNAVAILABLE' } } as const;
  if (file.size !== bytes)
    return { ok: false, status: 400, error: { code: 'SELECT_FILE_AGAIN' } } as const;
  const { partBytes } = multipart;
  const missing = Array.from({ length: Math.ceil(bytes / partBytes) }, (_, i) => i + 1).filter(
    (n) => !confirmed.includes(n),
  );
  options.progress(first.data.received, bytes);
  for (let i = 0; i < missing.length; i += 3) {
    if (options.signal?.aborted) return cancelled;
    const batch = await Promise.all(
      missing.slice(i, i + 3).map(async (number) => {
        const start = (number - 1) * partBytes;
        const blob = file.slice(start, start + partBytes);
        const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
        return {
          number,
          blob,
          bytes: blob.size,
          sha256: Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join(
            '',
          ),
        };
      }),
    );
    const auth = await feedMediaApi.authorize(
      uploadId,
      batch.map(({ number, bytes, sha256 }) => ({ number, bytes, sha256 })),
    );
    if (!auth.ok) return auth;
    await Promise.allSettled(
      (auth.data.tickets ?? []).map(async (ticket) => {
        const part = batch.find((p) => p.number === ticket.number);
        if (!part || new URL(ticket.url).protocol !== 'https:') throw Error('UPLOAD');
        for (let attempt = 0; attempt < 3; attempt++) {
          if (options.signal?.aborted || Date.parse(ticket.expiresAt) <= Date.now())
            throw Error('UPLOAD');
          try {
            const response = await fetch(ticket.url, {
              method: 'PUT',
              headers: ticket.headers,
              body: part.blob,
              credentials: 'omit',
              redirect: 'error',
              referrerPolicy: 'no-referrer',
              signal: options.signal
                ? AbortSignal.any([options.signal, AbortSignal.timeout(60000)])
                : AbortSignal.timeout(60000),
            });
            if (response.ok) return;
            if (![408, 429, 500, 502, 503, 504].includes(response.status)) throw Error('REJECTED');
          } catch (error) {
            if (error instanceof Error && error.message === 'REJECTED') throw error;
          }
          if (attempt < 2)
            await new Promise((resolve) =>
              setTimeout(resolve, 250 * 2 ** attempt + Math.random() * 125),
            );
        }
        throw Error('UPLOAD');
      }),
    );
    if (options.signal?.aborted) return cancelled;
    const progress = await feedMediaApi.action(uploadId, 'sync');
    if (!progress.ok) return progress;
    options.progress(progress.data.received, bytes);
    if (batch.some((part) => !progress.data.confirmed?.includes(part.number)))
      return { ok: false, status: 503, error: { code: 'UPLOAD_INTERRUPTED' } } as const;
  }
  if (options.signal?.aborted) return cancelled;
  return feedMediaApi.action(uploadId, 'finish');
}

export type CloudDraftBody = import('./rules').Draft & { media: string[] };
export type CloudDraft = {
  id: string;
  version: number;
  state: 'active';
  body: CloudDraftBody;
  updatedAt: string;
  expiresAt: string;
  warning: boolean;
  scope: string;
  media: { id: string; state: string; received: number; bytes: number }[];
};
type DraftResult =
  | CloudDraft
  | {
      state: 'published' | 'deleted' | 'expired' | 'draft-limit' | 'transferred';
      postId?: string;
      version?: number;
    };
type CloudItem = Pick<
  CloudDraft,
  'id' | 'version' | 'expiresAt' | 'updatedAt' | 'warning' | 'scope'
> & { summary: string; primary: string };
type DraftPage = {
  items: CloudItem[];
  cursor: string | null;
  usage: {
    count: number;
    bytes: number;
    countLimit: number;
    byteLimit: number;
    remainingCount: number;
    remainingBytes: number;
    warning: boolean;
  };
};
const draftsPath = '/api/v1/network/feed/drafts';
const draftItem = (id: string) => draftsPath + '/' + encodeURIComponent(id);
const size = (s: string) => new TextEncoder().encode(s).length;
export function draftParts(body: string) {
  const parts: string[] = [];
  let part = '';
  // Reserve room for the JSON envelope and escaped characters in the nested text.
  let bytes = 0;
  for (const ch of body) {
    const n = size(JSON.stringify(ch)) - 2;
    if (bytes + n > 11000) {
      parts.push(part);
      part = '';
      bytes = 0;
    }
    bytes += n;
    part += ch;
  }
  if (part) parts.push(part);
  return parts;
}
export const cloudDraftApi = {
  list: (search = '', order: 'oldest' | 'newest' = 'newest', cursor?: string) =>
    api<DraftPage>(
      draftsPath + '?' + new URLSearchParams({ search, order, ...(cursor ? { cursor } : {}) }),
    ),
  get: (id: string) => api<DraftResult>(draftItem(id)),
  async save(
    id: string,
    version: number,
    body: CloudDraftBody,
    signal?: AbortSignal,
  ): Promise<ApiResult<DraftResult>> {
    const cancelled = { ok: false, status: 0, error: { code: 'CANCELLED' } } as const;
    if (signal?.aborted) return cancelled;
    if (size(JSON.stringify({ version, body })) <= 15000)
      return api<DraftResult>(draftItem(id), { method: 'PATCH', body: { version, body } });
    const chunks = draftParts(JSON.stringify(body));
    if (chunks.length > 8) return { ok: false, status: 400, error: { code: 'VALIDATION_FAILED' } };
    const transfer = crypto.randomUUID();
    for (const [part, chunk] of chunks.entries()) {
      if (signal?.aborted) return cancelled;
      const r = await api(draftsPath + '/chunks', {
        method: 'POST',
        body: { transfer, part, body: chunk },
      });
      if (!r.ok) return r;
    }
    if (signal?.aborted) return cancelled;
    return api<DraftResult>(draftItem(id), {
      method: 'PATCH',
      body: { version, transfer, parts: chunks.length },
    });
  },
  action: (id: string, version: number, action: 'delete' | 'keep' | 'publish', confirmed = false) =>
    api<DraftResult>(draftItem(id) + '/actions', {
      method: 'POST',
      body: { version, action, confirmed },
    }),
};

export type DiscoveryView = 'recommended' | 'latest' | 'following' | 'projects';
export type DiscoveryFilters = {
  view: DiscoveryView;
  query: string;
  sort: 'relevant' | 'latest' | 'reactions' | 'discussed';
  types: string[];
  authors: string[];
  authorKinds: string[];
  formats: string[];
  topics: string[];
  technologies: string[];
  languages: string[];
  from?: string;
  to?: string;
};
export type DiscoveryPost = TextPost & { reasons: string[] };
type DiscoveryPage = {
  pageCursor?: string | null;
  items: DiscoveryPost[];
  cursor: string | null;
  asOf: string;
  freshForMs: number;
  windowLimit: number;
};
type DiscoverySettings = {
  preferences: { kind: 'type' | 'topic'; subject: string; weight: number }[];
  enabled: boolean;
  history: { term: string; at: string }[];
};
export type DiscoveryControl =
  | { action: 'preference'; kind: 'topic' | 'type'; subject: string; weight: -1 | 0 | 1 }
  | { action: 'reset' | 'clear-history' }
  | {
      action: 'feedback';
      request: string;
      post: string;
      kind: 'more' | 'less' | 'uninterested' | 'hide';
    }
  | { action: 'undo'; request: string }
  | { action: 'search' | 'forget'; term: string }
  | { action: 'history'; enabled: boolean };
const discoveryPath = '/api/v1/network/feed/discovery';
export const discoveryApi = {
  page: (filters: DiscoveryFilters, cursor?: string, weak = false, anchor?: string) =>
    api<DiscoveryPage>(discoveryPath + '/page', {
      method: 'POST',
      body: { filters, cursor, weak, anchor },
    }),
  refresh: (filters: DiscoveryFilters, since: string, loaded: string[]) =>
    api<{ eligible: string[]; pending: number; capped: boolean }>(discoveryPath + '/refresh', {
      method: 'POST',
      body: { filters, since, loaded },
    }),
  suggestions: (filters: DiscoveryFilters) =>
    api<{ items: string[]; authors?: { id: string; name: string }[] }>(
      discoveryPath + '/suggestions',
      { method: 'POST', body: filters },
    ),
  settings: () => api<DiscoverySettings>(discoveryPath + '/settings'),
  controls: (body: DiscoveryControl) =>
    api<DiscoverySettings | { request?: string; undo?: boolean; undone?: boolean }>(
      discoveryPath + '/settings',
      { method: 'POST', body },
    ),
};
