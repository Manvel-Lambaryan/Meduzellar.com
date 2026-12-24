'use client';

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Icon } from '../icons';
import voice from '../chat.module.css';
import { attachmentUrl, voiceUrl, type AttachmentView } from './api';
import {
  albumRows,
  attachmentsLabel,
  extensionOf,
  fileIcon,
  isText,
  ratioOf,
  sizeText,
} from './files';
import styles from './media.module.css';
import { useMessenger } from './messenger-state';
import { durationText, type Entry } from './thread';
import type { UploadItem } from './uploads';
import { playOnly, useExclusive, usePlayback } from './voice';

/**
 * Photos, videos, audio and files inside a message (MA-DEC-038). Small pictures load when they
 * come near the screen; a video, an audio file or a full photo is requested only when the
 * person opens it. Every address needs the session, so a copied link shows nothing to others.
 */

const none: readonly UploadItem[] = [];

/** Files on their way, newest state. */
export function useUploads(): readonly UploadItem[] {
  const { uploads } = useMessenger();
  return useSyncExternalStore(uploads.subscribe, uploads.snapshot, () => none);
}

export function download(url: string) {
  const link = document.createElement('a');
  link.href = url;
  // The server names the file; same-origin, so this saves instead of opening.
  link.download = '';
  document.body.append(link);
  link.click();
  link.remove();
}

export const downloadUrl = (entry: Pick<Entry, 'id' | 'kind' | 'attachments'>) =>
  entry.kind === 'voice'
    ? voiceUrl(entry.id, true)
    : entry.kind === 'media' && entry.attachments.length === 1
      ? attachmentUrl(entry.id, entry.attachments[0]!.id, 'download')
      : null;

const isVisual = (item: Pick<AttachmentView, 'kind'>) =>
  item.kind === 'image' || item.kind === 'video';

/** Everything a stored message holds. */
export function MessageMedia({
  entry,
  name,
  onView,
}: {
  entry: Entry;
  /** Whose message it is, for descriptions. */
  name: string;
  onView: (attachmentId: string) => void;
}) {
  const visuals = entry.attachments.filter(isVisual);
  const [only] = entry.attachments;
  return (
    <div className={styles.media} data-testid="message-media">
      {only && entry.attachments.length === 1 && only.kind === 'video' ? (
        <InlineVideo messageId={entry.id} video={only} name={name} />
      ) : visuals.length ? (
        <Album
          items={visuals}
          render={(item) => (
            <Tile messageId={entry.id} item={item} name={name} onOpen={() => onView(item.id)} />
          )}
        />
      ) : null}
      {entry.attachments.map((item) =>
        item.kind === 'audio' ? (
          <AudioCard key={item.id} messageId={entry.id} item={item} />
        ) : item.kind === 'file' ? (
          <FileCard key={item.id} messageId={entry.id} item={item} />
        ) : null,
      )}
    </div>
  );
}

/** Pictures in rows of equal height; the space is reserved before anything loads. */
function Album<T extends { id: string; width: number | null; height: number | null }>({
  items,
  render,
}: {
  items: readonly T[];
  render: (item: T) => ReactNode;
}) {
  const ratios = items.map(ratioOf);
  let from = 0;
  return (
    <div
      className={styles.album}
      // One tall picture is made narrower instead of filling the screen.
      style={items.length === 1 ? { inlineSize: `${Math.min(22, 24 * ratios[0]!)}rem` } : undefined}
    >
      {albumRows(ratios).map((count) => {
        const start = from;
        from += count;
        return (
          <div key={start} className={styles.albumRow}>
            {items.slice(start, from).map((item, index) => (
              <div
                key={item.id}
                className={styles.tile}
                style={{ flexGrow: ratios[start + index], aspectRatio: ratios[start + index] }}
              >
                {render(item)}
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

const describe = (item: AttachmentView, name: string) =>
  item.kind === 'video'
    ? `video${item.durationMs ? ` (${durationText(item.durationMs)})` : ''} from ${name}`
    : `${item.animated ? 'animated picture' : 'photo'} from ${name}`;

/** A small picture that opens the viewer. If it does not load, a press asks for it again. */
export function Tile({
  messageId,
  item,
  name,
  onOpen,
}: {
  messageId: string;
  item: AttachmentView;
  name: string;
  onOpen: () => void;
}) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<'loading' | 'shown' | 'failed'>('loading');
  const picture = item.thumbnail || item.kind === 'image';
  return (
    <button
      type="button"
      className={styles.open}
      data-state={picture ? state : undefined}
      data-testid="media-tile"
      aria-label={
        state === 'failed'
          ? `The ${describe(item, name)} didn’t load. Try again`
          : `Open ${describe(item, name)}`
      }
      onClick={() => {
        if (state !== 'failed') return onOpen();
        setState('loading');
        setAttempt((value) => value + 1);
      }}
    >
      {picture && state !== 'failed' ? (
        // The address needs the session cookie, so Next's image optimizer cannot fetch it.
        <img
          key={attempt}
          src={attachmentUrl(messageId, item.id, item.thumbnail ? 'thumbnail' : 'content')}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          onLoad={() => setState('shown')}
          onError={() => setState('failed')}
        />
      ) : (
        <span className={styles.missing}>
          <Icon name={state === 'failed' ? 'refresh' : 'video'} />
          {state === 'failed' ? 'Didn’t load. Try again' : null}
        </span>
      )}
      {item.kind === 'video' ? (
        <>
          <span className={styles.playMark}>
            <Icon name="play" />
          </span>
          <span className={styles.badge}>
            {item.durationMs ? durationText(item.durationMs) : 'Video'}
          </span>
        </>
      ) : item.animated ? (
        <span className={styles.badge}>GIF</span>
      ) : null}
    </button>
  );
}

/** One video: a still picture until Play, then the browser's own player in the same place. */
function InlineVideo({
  messageId,
  video,
  name,
}: {
  messageId: string;
  video: AttachmentView;
  name: string;
}) {
  const [open, setOpen] = useState(false);
  const ratio = ratioOf(video);
  return (
    <div
      className={styles.album}
      style={{ inlineSize: `${Math.max(15, Math.min(22, 24 * ratio))}rem` }}
    >
      <div className={styles.tile} style={{ aspectRatio: Math.max(ratio, 0.75) }}>
        {open ? (
          <Video messageId={messageId} video={video} name={name} play />
        ) : (
          <Tile messageId={messageId} item={video} name={name} onOpen={() => setOpen(true)} />
        )}
      </div>
      <p className={styles.note}>
        <span>{`${extensionOf(video.name).toUpperCase() || 'Video'} · ${sizeText(video.size)}`}</span>
        <a href={attachmentUrl(messageId, video.id, 'download')} download>
          <Icon name="download" />
          Download
        </a>
      </p>
    </div>
  );
}

/** The browser's player: play, seek, volume and full screen are native and accessible. */
export function Video({
  messageId,
  video,
  name,
  play = false,
}: {
  messageId: string;
  video: AttachmentView;
  name: string;
  /** Only after the person pressed Play. */
  play?: boolean;
}) {
  const element = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(false);
  useExclusive(element);
  useEffect(() => {
    if (!play) return;
    element.current?.focus({ preventScroll: true });
    void element.current?.play().catch(() => undefined);
  }, [play]);
  if (failed)
    return (
      <div className={styles.missing} role="status" data-testid="video-failed">
        <p>This video can’t be played here. Its format may not be supported by this browser.</p>
        <p className={styles.missingTools}>
          <button type="button" onClick={() => setFailed(false)}>
            Try again
          </button>
          <a href={attachmentUrl(messageId, video.id, 'download')} download>
            Download
          </a>
        </p>
      </div>
    );
  return (
    <video
      ref={element}
      src={attachmentUrl(messageId, video.id)}
      poster={video.thumbnail ? attachmentUrl(messageId, video.id, 'thumbnail') : undefined}
      controls
      playsInline
      preload={play ? 'auto' : 'metadata'}
      aria-label={describe(video, name)}
      data-testid="video"
      onPlay={(event) => playOnly(event.currentTarget)}
      onError={() => setFailed(true)}
    />
  );
}

/** An audio file with its own player, apart from voice messages. */
export function AudioCard({ messageId, item }: { messageId: string; item: AttachmentView }) {
  const audio = usePlayback(item.durationMs);
  const { playing, position, seconds, failed } = audio;
  return (
    <div className={styles.card} data-testid="audio-card">
      <audio {...audio.audioProps} src={attachmentUrl(messageId, item.id)} preload="none" />
      <button
        type="button"
        className={voice.voicePlay}
        aria-label={`${playing ? 'Pause' : 'Play'} ${item.name}`}
        onClick={() => void audio.toggle()}
      >
        <Icon name={playing ? 'pause' : 'play'} />
      </button>
      <div className={styles.cardBody}>
        <p className={styles.name} title={item.name}>
          {item.name}
        </p>
        <input
          type="range"
          min={0}
          max={Math.max(seconds, 0.1)}
          step={0.1}
          value={Math.min(position, seconds)}
          disabled={!seconds}
          aria-label={`Position in ${item.name}`}
          aria-valuetext={`${durationText(position * 1000)} of ${durationText(seconds * 1000)}`}
          onChange={(event) => audio.seek(Number(event.target.value))}
        />
        <p className={styles.facts}>
          <span role={failed ? 'status' : undefined}>
            {failed
              ? 'Can’t be played here. Try again or download it.'
              : audio.loading
                ? 'Loading…'
                : `${seconds ? `${durationText(position * 1000)} / ${durationText(seconds * 1000)} · ` : ''}${sizeText(item.size)}`}
          </span>
          <button
            type="button"
            className={voice.voiceSpeed}
            aria-label={`Playback speed ${audio.rate}×`}
            onClick={audio.nextRate}
          >
            {audio.rate}×
          </button>
        </p>
      </div>
      <a
        className={styles.cardTool}
        href={attachmentUrl(messageId, item.id, 'download')}
        download
        aria-label={`Download ${item.name}`}
        title="Download"
      >
        <Icon name="download" />
      </a>
    </div>
  );
}

const previewBytes = 65_536;

/** A file: its name, type and size. Plain text can be read here; everything else is saved. */
export function FileCard({ messageId, item }: { messageId: string; item: AttachmentView }) {
  const [preview, setPreview] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function toggle() {
    setOpen(!open);
    if (open || preview !== null) return;
    setFailed(false);
    const abort = (request.current = new AbortController());
    try {
      const response = await fetch(attachmentUrl(messageId, item.id), {
        headers: { Range: `bytes=0-${previewBytes - 1}` },
        signal: abort.signal,
      });
      if (!response.ok) throw new Error(String(response.status));
      // Shown as text in this page, never opened as a document.
      const text = new TextDecoder().decode(await response.arrayBuffer());
      setPreview(item.size > previewBytes ? `${text.replace(/�$/, '')}\n…` : text);
    } catch {
      if (!abort.signal.aborted) setFailed(true);
    }
  }

  return (
    <div className={styles.fileWrap}>
      <div className={styles.card} data-testid="file-card">
        <span className={styles.fileIcon} aria-hidden="true">
          {/* A picture sent as a file is shown as a document, not as a picture. */}
          <Icon name={fileIcon(item.name) === 'image' ? 'file' : fileIcon(item.name)} />
        </span>
        <div className={styles.cardBody}>
          <p className={styles.name} title={item.name}>
            {item.name}
          </p>
          <p className={styles.facts}>
            {/* A name with an extension already says what it is. */}
            <span>
              {extensionOf(item.name) ? sizeText(item.size) : `File · ${sizeText(item.size)}`}
            </span>
            {isText(item.name) ? (
              <button
                type="button"
                className={voice.voiceSpeed}
                aria-expanded={open}
                onClick={() => void toggle()}
              >
                {open ? 'Hide' : 'Preview'}
              </button>
            ) : null}
          </p>
        </div>
        <a
          className={styles.cardTool}
          href={attachmentUrl(messageId, item.id, 'download')}
          download
          aria-label={`Download ${item.name}`}
          title="Download"
        >
          <Icon name="download" />
        </a>
      </div>
      {open ? (
        <pre className={styles.textPreview} tabIndex={0} aria-label={`Beginning of ${item.name}`}>
          {failed ? 'The preview didn’t load.' : (preview ?? 'Loading…')}
        </pre>
      ) : null}
    </div>
  );
}

/** A message whose files are still on their way, from the copies on this device. */
export function PendingMedia({ entry, onCancel }: { entry: Entry; onCancel: () => void }) {
  const items = useUploads().filter((item) => item.messageId === entry.clientMessageId);
  const visuals = items.filter(isVisual);
  const done = items.reduce((sum, item) => sum + item.progress * item.size, 0);
  const total = items.reduce((sum, item) => sum + item.size, 0);
  const waiting = items.some((item) => item.state !== 'ready');
  const percent = total ? Math.floor((done / total) * 100) : 100;
  return (
    <div className={styles.media} data-testid="pending-media">
      {visuals.length ? (
        <Album items={visuals} render={(item) => <LocalPreview item={item} />} />
      ) : null}
      {items.map((item) =>
        isVisual(item) ? (
          item.error ? (
            <p key={item.id} className={styles.problem}>
              {`${item.name}: ${item.error}`}
            </p>
          ) : null
        ) : (
          <div key={item.id} className={styles.card}>
            <span className={styles.fileIcon} aria-hidden="true">
              <Icon name={item.kind === 'audio' ? 'music' : fileIcon(item.name)} />
            </span>
            <div className={styles.cardBody}>
              <p className={styles.name}>{item.name}</p>
              <p className={styles.facts}>{item.error ?? sizeText(item.size)}</p>
            </div>
          </div>
        ),
      )}
      {items.length === 0 ? (
        <p className={styles.facts}>{attachmentsLabel(entry.attachments)}</p>
      ) : entry.status !== 'failed' && waiting ? (
        <div className={styles.sending}>
          <progress value={percent} max={100} aria-label="Upload progress" />
          <span>{percent < 100 ? `${sizeText(done)} of ${sizeText(total)}` : 'Checking…'}</span>
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** The picture made on this device, or an icon for something the browser cannot show. */
export function LocalPreview({ item }: { item: UploadItem }) {
  return item.previewUrl ? (
    <img src={item.previewUrl} alt="" draggable={false} className={styles.local} />
  ) : (
    <span className={styles.missing}>
      <Icon name={item.kind === 'audio' ? 'music' : fileIcon(item.name)} />
    </span>
  );
}
