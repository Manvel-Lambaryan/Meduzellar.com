import { call, isTransient, type AttachmentView, type MessengerError } from './api';
import { extensionOf, kindOf, sizeText, type AttachmentKind } from './files';

/**
 * Files on their way to the server (MA-DEC-038). Lives beside React, so an upload goes on
 * while another chat is open. A file is cut into parts that are sent one after another with
 * their checksum; after a lost connection it continues with the first part the server does not
 * have. That works while this page is open: a reload starts over.
 */

export type UploadLimits = {
  partBytes: number;
  posterBytes: number;
  attachmentsPerMessage: number;
  maxBytes: Record<AttachmentKind, number>;
  fileExtensions: string[];
};

type ServerUpload = {
  id: string;
  clientUploadId: string;
  state:
    | 'pending'
    | 'uploading'
    | 'uploaded'
    | 'validating'
    | 'processing'
    | 'ready'
    | 'failed'
    | 'cancelled'
    | 'quarantined'
    | 'expired'
    | 'deleted';
  failure: string | null;
  receivedParts: number;
};

export type UploadItem = {
  /** Also the server's clientUploadId, so repeating a start never makes a second upload. */
  id: string;
  conversationId: string;
  kind: AttachmentKind;
  file: File;
  name: string;
  size: number;
  /** A picture of the file made here; null for files and unreadable media. */
  previewUrl: string | null;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  state: 'waiting' | 'uploading' | 'checking' | 'ready' | 'failed';
  /** 0 to 1, of the bytes the server has. */
  progress: number;
  error: string | null;
  canRetry: boolean;
  serverId: string | null;
  /** The message it was sent with; null while it is still in the composer. */
  messageId: string | null;
};

const parallel = 3;
const retryDelays = [1000, 3000, 8000];

const problems: Record<string, string> = {
  UNSUPPORTED_TYPE: 'This type of file can’t be sent. Put it in a ZIP archive instead.',
  TYPE_MISMATCH: 'The file isn’t what its name says, so it can’t be sent.',
  DAMAGED_FILE: 'This file is damaged or uses a format that isn’t supported.',
  UNSAFE_FILE: 'This file was blocked because it may be unsafe.',
  MEDIA_TOO_LARGE: 'The picture or video is too large in pixels or too long.',
  FILE_TOO_LARGE: 'This file is too large.',
  STORAGE_FULL: 'Your storage for shared files is full. Delete some sent files first.',
  TOO_MANY_UPLOADS: 'Too many files are waiting. Send or remove some first.',
  CANNOT_MESSAGE: 'You can’t message this person.',
  MEDIA_UNAVAILABLE: 'Files can’t be sent here yet.',
  SCAN_UNAVAILABLE: 'The file couldn’t be checked. Try again later.',
  PROCESSING_FAILED: 'The file couldn’t be prepared. Try again.',
};
const problemOf = (reason: string | null | undefined) =>
  problems[reason ?? ''] ?? 'The file wasn’t sent. Try again.';
/** Worth starting again from nothing: the file itself was not refused. */
const restartable = new Set([
  'SCAN_UNAVAILABLE',
  'PROCESSING_FAILED',
  'STORAGE_FULL',
  'TOO_MANY_UPLOADS',
]);

/** Why this file cannot be chosen, in words, or null. The server checks all of it again. */
export function fileProblem(
  file: { name: string; size: number },
  kind: AttachmentKind,
  limits: UploadLimits,
): string | null {
  if (!file.size) return 'This file is empty.';
  if (file.size > limits.maxBytes[kind])
    return `This ${kind === 'image' ? 'photo' : kind} is larger than ${sizeText(limits.maxBytes[kind])}.`;
  if (kind === 'file' && !limits.fileExtensions.includes(extensionOf(file.name)))
    return problems.UNSUPPORTED_TYPE!;
  return null;
}

const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = window.setTimeout(resolve, ms);
    signal.addEventListener('abort', () => {
      window.clearTimeout(timer);
      resolve();
    });
  });

/** Waits for the connection instead of using up attempts while it is gone. */
const online = (signal: AbortSignal) =>
  navigator.onLine
    ? Promise.resolve()
    : new Promise<void>((resolve) => {
        const done = () => {
          window.removeEventListener('online', done);
          resolve();
        };
        window.addEventListener('online', done);
        signal.addEventListener('abort', done);
      });

/** Sends raw bytes with progress, which `fetch` cannot report. */
function put(
  path: string,
  body: Blob,
  signal: AbortSignal,
  onProgress: (sent: number) => void,
): Promise<
  | { ok: true; status: number; data: { upload: ServerUpload } }
  | { ok: false; status: number; error: MessengerError }
> {
  return new Promise((resolve) => {
    const request = new XMLHttpRequest();
    const fail = (status: number, error: MessengerError) => resolve({ ok: false, status, error });
    request.open('PUT', `/api/v1/${path}`);
    request.setRequestHeader('Content-Type', 'application/octet-stream');
    request.setRequestHeader('Accept', 'application/json');
    request.timeout = 120_000;
    request.upload.onprogress = (event) => onProgress(event.loaded);
    request.onload = () => {
      let json: unknown = null;
      try {
        json = JSON.parse(request.responseText);
      } catch {
        // Not from the API (a proxy's error page).
      }
      if (request.status >= 200 && request.status < 300 && json)
        resolve({ ok: true, status: request.status, data: json as { upload: ServerUpload } });
      else
        fail(
          request.status,
          (json as { error?: MessengerError } | null)?.error ?? { code: 'UNAVAILABLE' },
        );
    };
    request.onerror = () => fail(0, { code: 'NETWORK' });
    request.ontimeout = () => fail(0, { code: 'NETWORK' });
    request.onabort = () => fail(0, { code: 'ABORTED' });
    if (signal.aborted) return fail(0, { code: 'ABORTED' });
    signal.addEventListener('abort', () => request.abort());
    request.send(body);
  });
}

async function sha256(data: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await data.arrayBuffer());
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

const within = <T>(work: Promise<T>, ms: number, otherwise: T) =>
  Promise.race([
    work.catch(() => otherwise),
    new Promise<T>((resolve) => window.setTimeout(() => resolve(otherwise), ms)),
  ]);

const event = (target: EventTarget, name: string) =>
  new Promise<void>((resolve, reject) => {
    target.addEventListener(name, () => resolve(), { once: true });
    target.addEventListener('error', () => reject(new Error(name)), { once: true });
  });

type Measured = Pick<UploadItem, 'width' | 'height' | 'durationMs' | 'previewUrl'> & {
  poster: Blob | null;
};
const nothing: Measured = {
  width: null,
  height: null,
  durationMs: null,
  previewUrl: null,
  poster: null,
};

/** Size, length and a still picture, as far as this browser can read the file. */
async function measure(file: File, kind: AttachmentKind): Promise<Measured> {
  if (kind === 'file') return nothing;
  const url = URL.createObjectURL(file);
  if (kind === 'image') {
    const image = new Image();
    image.src = url;
    const ok = await within(
      image.decode().then(() => true),
      10_000,
      false,
    );
    if (ok)
      return {
        ...nothing,
        width: image.naturalWidth,
        height: image.naturalHeight,
        previewUrl: url,
      };
    URL.revokeObjectURL(url);
    return nothing;
  }
  const media = document.createElement(kind === 'video' ? 'video' : 'audio');
  media.muted = true;
  media.preload = 'auto';
  const found = { ...nothing };
  await within(
    (async () => {
      const loaded = event(media, 'loadedmetadata');
      media.src = url;
      await loaded;
      if (media.duration === Infinity) {
        // Browser recordings carry no length: going past the end makes the browser find it.
        const known = event(media, 'durationchange');
        media.currentTime = 1e7;
        await known;
      }
      if (Number.isFinite(media.duration) && media.duration > 0)
        found.durationMs = Math.max(1, Math.round(media.duration * 1000));
      if (!(media instanceof HTMLVideoElement) || !media.videoWidth) return;
      found.width = media.videoWidth;
      found.height = media.videoHeight;
      const seeked = event(media, 'seeked');
      media.currentTime = Math.min(1, (found.durationMs ?? 0) / 3000);
      await seeked;
      const scale = Math.min(1, 1280 / Math.max(media.videoWidth, media.videoHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(media.videoWidth * scale));
      canvas.height = Math.max(1, Math.round(media.videoHeight * scale));
      canvas.getContext('2d')?.drawImage(media, 0, 0, canvas.width, canvas.height);
      found.poster = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82));
    })(),
    12_000,
    undefined,
  );
  media.removeAttribute('src');
  media.load();
  URL.revokeObjectURL(url);
  // Copied: a slow browser may still be writing into `found` after the time is up.
  const result = { ...found };
  if (result.poster) result.previewUrl = URL.createObjectURL(result.poster);
  return result;
}

const warn = (event: BeforeUnloadEvent) => event.preventDefault();

type Work = { abort: AbortController; poster: Blob | null };

export class UploadManager {
  private items: readonly UploadItem[] = [];
  private readonly work = new Map<string, Work>();
  private readonly listeners = new Set<() => void>();
  private readonly watchers = new Map<string, (upload: ServerUpload) => void>();
  /** Measured and not started yet, or allowed to start again. */
  private readonly measured = new Set<string>();
  /** Over on the server: a retry makes a new upload. */
  private readonly restart = new Set<string>();
  private running = 0;
  private limits: UploadLimits | null = null;

  constructor(private readonly signedOut: () => void = () => {}) {}

  // ─── for React ─────────────────────────────────────────────────────────────

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  /** The same array until something changes. */
  readonly snapshot = () => this.items;

  private set(items: readonly UploadItem[]) {
    if (!items.length !== !this.items.length)
      // Closing the page loses files that were not sent yet: the browser asks first.
      window[items.length ? 'addEventListener' : 'removeEventListener']('beforeunload', warn);
    this.items = items;
    for (const listener of this.listeners) listener();
  }
  private patch(id: string, change: Partial<UploadItem>) {
    this.set(this.items.map((item) => (item.id === id ? { ...item, ...change } : item)));
  }
  get(id: string) {
    return this.items.find((item) => item.id === id);
  }
  of(messageId: string) {
    return this.items.filter((item) => item.messageId === messageId);
  }

  /** The server's limits, asked for once. A string says why files cannot be sent. */
  async ready(): Promise<UploadLimits | string> {
    if (this.limits) return this.limits;
    const result = await call<UploadLimits>('messenger/media/config');
    if (result.ok) return (this.limits = result.data);
    if (result.status === 401) this.signedOut();
    return result.error.reason === 'MEDIA_UNAVAILABLE' || result.status === 404
      ? problems.MEDIA_UNAVAILABLE!
      : 'Files can’t be added right now. Check your connection and try again.';
  }

  // ─── choosing ──────────────────────────────────────────────────────────────

  /** Puts files into a conversation's composer and starts uploading. Says what was left out. */
  async add(
    conversationId: string,
    files: ReadonlyArray<{ file: File; kind: AttachmentKind }>,
  ): Promise<string | null> {
    const limits = await this.ready();
    if (typeof limits === 'string') return limits;
    const waiting = this.items.filter(
      (item) => item.conversationId === conversationId && !item.messageId,
    ).length;
    const room = limits.attachmentsPerMessage - waiting;
    const fresh: UploadItem[] = [];
    let problem: string | null = null;
    for (const { file, kind } of files) {
      const reason = fileProblem(file, kind, limits);
      if (reason) {
        problem ??= files.length > 1 ? `${file.name}: ${reason}` : reason;
        continue;
      }
      if (fresh.length >= room) {
        problem ??= `You can send up to ${limits.attachmentsPerMessage} files in one message.`;
        break;
      }
      fresh.push(newItem(conversationId, file, kind));
    }
    if (fresh.length) this.set([...this.items, ...fresh]);
    for (const item of fresh) void this.prepare(item);
    return problem;
  }

  private async prepare(item: UploadItem) {
    const work: Work = { abort: new AbortController(), poster: null };
    this.work.set(item.id, work);
    const { poster, ...found } = await measure(item.file, item.kind);
    if (work.abort.signal.aborted) {
      if (found.previewUrl) URL.revokeObjectURL(found.previewUrl);
      return;
    }
    work.poster = poster;
    this.patch(item.id, found);
    this.measured.add(item.id);
    this.pump();
  }

  /** Photos and videos as untouched files, or back. Their uploads start again. */
  async sendAsFiles(conversationId: string, asFiles: boolean): Promise<string | null> {
    const limits = await this.ready();
    if (typeof limits === 'string') return limits;
    let problem: string | null = null;
    const changed = this.items.map((item) => {
      if (item.conversationId !== conversationId || item.messageId) return item;
      const kind = asFiles
        ? item.kind === 'image' || item.kind === 'video'
          ? 'file'
          : item.kind
        : kindFor(item);
      if (kind === item.kind) return item;
      const reason = fileProblem(item.file, kind, limits);
      if (reason) {
        problem = reason;
        return item;
      }
      this.stop(item);
      return { ...newItem(conversationId, item.file, kind) };
    });
    const before = new Set(this.items);
    this.set(changed);
    for (const item of changed) if (!before.has(item)) void this.prepare(item);
    return problem;
  }

  move(id: string, by: -1 | 1) {
    const item = this.get(id);
    if (!item) return;
    const tray = this.items.filter(
      (other) => other.conversationId === item.conversationId && other.messageId === item.messageId,
    );
    const target = tray[tray.indexOf(item) + by];
    if (!target) return;
    this.set(
      this.items.map((other) => (other === item ? target : other === target ? item : other)),
    );
  }

  /** Puts `id` where `target` is (drag and drop in the composer). */
  place(id: string, target: string) {
    const item = this.get(id);
    const at = this.items.findIndex((other) => other.id === target);
    if (!item || at < 0 || id === target) return;
    const rest = this.items.filter((other) => other !== item);
    rest.splice(at, 0, item);
    this.set(rest);
  }

  /** Takes a file out and gives its upload up on the server. */
  remove(id: string) {
    const item = this.get(id);
    if (!item) return;
    this.stop(item);
    this.set(this.items.filter((other) => other.id !== id));
  }

  private stop(item: UploadItem) {
    this.work.get(item.id)?.abort.abort();
    this.work.delete(item.id);
    this.measured.delete(item.id);
    this.watchers.delete(item.id);
    if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
    if (item.serverId) void call(`messenger/uploads/${item.serverId}`, { method: 'DELETE' });
  }

  // ─── sending ───────────────────────────────────────────────────────────────

  /** Moves the composer's files into a message that is waiting to be sent. */
  assign(ids: readonly string[], messageId: string) {
    this.set(this.items.map((item) => (ids.includes(item.id) ? { ...item, messageId } : item)));
  }

  /** Resolves when every file is ready (their server ids, in order) or one has failed. */
  settled(messageId: string): Promise<string[] | null> {
    return new Promise((resolve) => {
      const check = () => {
        const items = this.of(messageId);
        const failed = !items.length || items.some((item) => item.state === 'failed');
        if (!failed && items.some((item) => item.state !== 'ready')) return;
        // A failure is reported when the others have finished too, so one Retry is enough.
        if (failed && items.some((item) => item.state !== 'ready' && item.state !== 'failed'))
          return;
        this.listeners.delete(check);
        resolve(failed ? null : items.map((item) => item.serverId!));
      };
      this.listeners.add(check);
      check();
    });
  }

  /** The message is stored or was given up: forgets its files, and their previews. */
  finish(messageId: string, stored: boolean) {
    const items = this.of(messageId);
    if (!items.length) return;
    for (const item of items)
      if (stored) {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
        this.work.delete(item.id);
        this.measured.delete(item.id);
      } else this.stop(item);
    this.set(this.items.filter((item) => item.messageId !== messageId));
  }

  /** The connection is back: failed files still in the composer try again by themselves. */
  resume() {
    for (const item of this.items)
      if (!item.messageId && item.state === 'failed' && item.canRetry && !this.restart.has(item.id))
        this.retry(item.id);
  }

  /** The chats were left: files nobody sent are given up. */
  removeUnsent() {
    for (const item of this.items) if (!item.messageId) this.remove(item.id);
  }

  retry(id: string) {
    const item = this.get(id);
    if (!item || item.state !== 'failed' || !item.canRetry) return;
    if (this.restart.delete(id)) {
      // The old upload is over on the server: a new one, in the same place.
      const fresh = {
        ...newItem(item.conversationId, item.file, item.kind),
        messageId: item.messageId,
      };
      this.stop(item);
      this.set(this.items.map((other) => (other.id === id ? fresh : other)));
      void this.prepare(fresh);
      return;
    }
    this.patch(id, { state: 'waiting', error: null });
    this.measured.add(id);
    this.pump();
  }

  /** The socket said something about an upload; also from this person's other tabs. */
  updated(upload: ServerUpload) {
    this.watchers.get(upload.clientUploadId)?.(upload);
  }

  private pump() {
    for (const item of this.items) {
      if (this.running >= parallel) return;
      if (item.state !== 'waiting' || !this.measured.has(item.id)) continue;
      const work = this.work.get(item.id);
      if (!work) continue;
      this.measured.delete(item.id);
      this.running += 1;
      this.patch(item.id, { state: 'uploading' });
      void this.run(item.id, work).finally(() => {
        this.running -= 1;
        this.pump();
      });
    }
  }

  private fail(id: string, result: { status: number; error: MessengerError }) {
    if (result.status === 401) this.signedOut();
    const temporary = isTransient({ ok: false, status: result.status });
    const { reason } = result.error;
    if (!temporary && restartable.has(reason ?? '')) this.restart.add(id);
    this.patch(id, {
      state: 'failed',
      error: temporary
        ? result.status === 429
          ? 'Too many files at once. Wait a moment, then retry.'
          : 'The connection was lost.'
        : problemOf(reason),
      canRetry: temporary || restartable.has(reason ?? ''),
    });
  }

  /** Repeats a request that failed on the way. Null when the upload was given up. */
  private async steady<
    T extends { ok: true } | { ok: false; status: number; error: MessengerError },
  >(
    id: string,
    signal: AbortSignal,
    request: () => Promise<T>,
  ): Promise<Extract<T, { ok: true }> | null> {
    for (let attempt = 0; ; attempt++) {
      await online(signal);
      if (signal.aborted) return null;
      const result = await request();
      if (signal.aborted) return null;
      if (result.ok) return result as Extract<T, { ok: true }>;
      const failure = result as Extract<T, { ok: false }>;
      const delay = retryDelays[attempt];
      if (!isTransient(failure) || delay === undefined) {
        this.fail(id, failure);
        return null;
      }
      await pause(Math.max(delay, (failure.error.retryAfter ?? 0) * 1000), signal);
    }
  }

  private async run(id: string, work: Work): Promise<void> {
    const { signal } = work.abort;
    const item = this.get(id);
    const limits = this.limits;
    if (!item || !limits) return;
    const started = await this.steady(id, signal, () =>
      call<{ upload: ServerUpload }>(`conversations/${item.conversationId}/uploads`, {
        signal,
        body: {
          clientUploadId: id,
          kind: item.kind,
          name: item.name,
          size: item.size,
          ...(item.kind === 'video' || item.kind === 'audio'
            ? {
                ...(item.durationMs ? { durationMs: item.durationMs } : {}),
                ...(item.width && item.height ? { width: item.width, height: item.height } : {}),
              }
            : {}),
        },
      }),
    );
    if (!started) return;
    let upload = started.data.upload;
    this.patch(id, { serverId: upload.id });
    const path = `messenger/uploads/${upload.id}`;

    if (upload.state === 'pending' || upload.state === 'uploading') {
      const poster = work.poster;
      // Worth one try: a video without its picture is still a video.
      if (poster && poster.size <= limits.posterBytes)
        await put(`${path}/poster`, poster, signal, () => undefined);
      const parts = Math.ceil(item.size / limits.partBytes);
      for (let part = upload.receivedParts; part < parts; part = upload.receivedParts) {
        if (signal.aborted) return;
        const start = part * limits.partBytes;
        const bytes = item.file.slice(start, start + limits.partBytes);
        let hash: string;
        try {
          hash = await sha256(bytes);
        } catch {
          // Moved, changed or deleted on this device since it was chosen.
          this.patch(id, {
            state: 'failed',
            error: 'The file can’t be read anymore. Choose it again.',
            canRetry: false,
          });
          return;
        }
        const sent = await this.steady(id, signal, () =>
          put(`${path}/parts/${part}?sha256=${hash}`, bytes, signal, (loaded) =>
            this.patch(id, {
              progress: (start + Math.min(loaded, bytes.size)) / item.size,
            }),
          ),
        );
        if (!sent) return;
        // The server counts; a part it already had is skipped the same way.
        if (sent.data.upload.receivedParts <= part) {
          this.fail(id, { status: 0, error: { code: 'UNKNOWN' } });
          return;
        }
        upload = sent.data.upload;
      }
      const completed = await this.steady(id, signal, () =>
        call<{ upload: ServerUpload }>(`${path}/complete`, { body: {}, signal }),
      );
      if (!completed) return;
      upload = completed.data.upload;
    }
    this.patch(id, { state: 'checking', progress: 1 });
    await this.checked(id, upload, path, signal);
  }

  /** Waits for the server's verdict: the socket tells at once, asking is the fallback. */
  private async checked(id: string, upload: ServerUpload, path: string, signal: AbortSignal) {
    let latest = upload;
    let wake = () => {};
    this.watchers.set(id, (next) => {
      latest = next;
      wake();
    });
    for (let round = 0; !signal.aborted; round++) {
      if (latest.state === 'ready') {
        this.watchers.delete(id);
        this.patch(id, { state: 'ready', error: null });
        return;
      }
      if (!['uploaded', 'validating', 'processing'].includes(latest.state)) {
        this.watchers.delete(id);
        this.fail(id, {
          status: 409,
          error: { code: 'STATE_CONFLICT', reason: latest.failure ?? 'PROCESSING_FAILED' },
        });
        return;
      }
      await Promise.race([
        new Promise<void>((resolve) => (wake = resolve)),
        pause(Math.min(400 * 1.5 ** round, 5000), signal),
      ]);
      if (signal.aborted) continue;
      const result = await call<{ upload: ServerUpload }>(path, { signal });
      if (result.ok) latest = result.data.upload;
      else if (!isTransient(result) && !signal.aborted) {
        this.fail(id, result);
        return;
      }
    }
  }
}

function newItem(conversationId: string, file: File, kind: AttachmentKind): UploadItem {
  return {
    id: crypto.randomUUID(),
    conversationId,
    kind,
    file,
    name: file.name || 'file',
    size: file.size,
    previewUrl: null,
    width: null,
    height: null,
    durationMs: null,
    state: 'waiting',
    progress: 0,
    error: null,
    canRetry: false,
    serverId: null,
    messageId: null,
  };
}

/** What a file sent "as a file" would be otherwise; audio stays as it was chosen. */
function kindFor(item: UploadItem): AttachmentKind {
  const kind = item.kind === 'file' ? kindOf(item.name, item.file.type) : item.kind;
  return kind === 'audio' && item.kind === 'file' ? 'file' : kind;
}

/** A waiting file in the shape of a stored attachment, for the message that is being sent. */
export const pendingAttachment = (item: UploadItem): AttachmentView => ({
  id: item.id,
  kind: item.kind,
  name: item.name,
  mimeType: item.file.type,
  size: item.size,
  width: item.width,
  height: item.height,
  durationMs: item.durationMs,
  thumbnail: false,
  animated: false,
});
