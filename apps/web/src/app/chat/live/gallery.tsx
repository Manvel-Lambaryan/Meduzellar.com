'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Icon } from '../icons';
import chat from '../chat.module.css';
import { voiceUrl, type ConversationView, type GalleryItem, type GalleryType } from './api';
import { AudioCard, FileCard, Tile } from './media';
import styles from './media.module.css';
import { pendingVisibility } from './thread';
import { useMessenger } from './messenger-state';
import { Modal } from './modal';
import { Viewer } from './viewer';
import { VoicePlayer } from './voice';

const tabs: ReadonlyArray<[GalleryType, string, string]> = [
  ['photos', 'Photos', 'No photos yet.'],
  ['videos', 'Videos', 'No videos yet.'],
  ['files', 'Files', 'No files yet.'],
  ['audio', 'Audio', 'No audio files yet.'],
  ['voice', 'Voice', 'No voice messages yet.'],
];

type Page = { items: GalleryItem[]; cursor: string | null };
type State = Page & { version?: number; status: 'loading' | 'ready' | 'more' | 'error' };
const loading: State = { items: [], cursor: null, status: 'loading' };

const dateOf = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/** Everything shared in one private chat, newest first, as this person may see it. */
export function GalleryDialog({
  conversation,
  onClose,
  onGoTo,
}: {
  conversation: ConversationView;
  onClose: () => void;
  onGoTo: (item: { messageId: string; sequence: number }) => void;
}) {
  const { gallery, mediaVersions, threads, visibility } = useMessenger();
  const [type, setType] = useState<GalleryType>('photos');
  const [query, setQuery] = useState('');
  const [term, setTerm] = useState('');
  const [cached, setState] = useState<State>(loading);
  const [viewing, setViewing] = useState<{ messageId: string; attachmentId: string } | null>(null);
  const searchId = useId();
  const request = useRef<AbortController | null>(null);
  const shown = useRef({ key: '', count: 0 });
  const version = mediaVersions[conversation.id] ?? 0;
  const id = conversation.id;
  const state =
    pendingVisibility(threads[id]?.changeCursor) || cached.version !== version
      ? cached.status === 'error'
        ? { ...loading, status: 'error' as const }
        : loading
      : {
          ...cached,
          items: cached.items.filter(
            (item) =>
              item.sequence > conversation.clearedSequence && !visibility.hidden(item.messageId),
          ),
        };

  useEffect(() => {
    const timer = window.setTimeout(() => setTerm(query.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    const key = `${type}\n${term}`;
    const abort = new AbortController();
    request.current?.abort();
    request.current = abort;
    // Something was sent or deleted: the same list again, as long as it was, without a blink.
    const wanted = shown.current.key === key ? shown.current.count : 0;
    if (!wanted) setState(loading);
    void (async () => {
      const items: GalleryItem[] = [];
      let cursor: string | null = null;
      do {
        const result = await gallery(
          id,
          { type, ...(term ? { q: term } : {}), ...(cursor ? { cursor } : {}) },
          abort.signal,
        );
        if (abort.signal.aborted) return;
        if (!result.ok) return setState((before) => ({ ...before, status: 'error' }));
        items.push(...result.data.items);
        cursor = result.data.nextCursor;
      } while (cursor && items.length < wanted);
      shown.current = { key, count: items.length };
      setState({ items, cursor, version, status: 'ready' });
    })();
    return () => abort.abort();
  }, [gallery, id, term, type, version]);

  async function more() {
    const { cursor } = state;
    const abort = request.current;
    if (!cursor || !abort) return;
    setState((before) => ({ ...before, status: 'more' }));
    const result = await gallery(id, { type, cursor, ...(term ? { q: term } : {}) }, abort.signal);
    if (abort.signal.aborted) return;
    setState((before) => {
      if (!result.ok) return { ...before, status: 'ready' };
      const items = [...before.items, ...result.data.items];
      shown.current.count = items.length;
      return { ...before, items, cursor: result.data.nextCursor, status: 'ready' };
    });
  }

  const name = (item: GalleryItem) => (item.mine ? 'You' : conversation.peer.displayName);
  const grid = type === 'photos' || type === 'videos';
  const empty = tabs.find(([value]) => value === type)![2];
  return (
    <Modal
      title="Photos, videos and files"
      onClose={onClose}
      testId="gallery"
      className={styles.gallery}
    >
      <div className={styles.galleryTabs} role="group" aria-label="Type">
        {tabs.map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={type === value}
            onClick={() => setType(value)}
          >
            {label}
          </button>
        ))}
      </div>
      {type === 'voice' ? null : (
        <div className={chat.sidebarSearch}>
          <Icon name="search" />
          <label htmlFor={searchId} className={chat.visuallyHidden}>
            Search by file name
          </label>
          <input
            id={searchId}
            type="search"
            placeholder="Search by file name"
            autoComplete="off"
            maxLength={100}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
      )}
      <div className={styles.galleryScroll} aria-busy={state.status === 'loading'}>
        {grid ? (
          <ul className={styles.grid} data-testid="gallery-grid">
            {state.items.map((item) =>
              item.attachment ? (
                <li key={`${item.messageId}:${item.attachment.id}`}>
                  <Tile
                    messageId={item.messageId}
                    item={item.attachment}
                    name={name(item)}
                    onOpen={() =>
                      setViewing({
                        messageId: item.messageId,
                        attachmentId: item.attachment!.id,
                      })
                    }
                  />
                </li>
              ) : null,
            )}
          </ul>
        ) : (
          <ul className={styles.rows} data-testid="gallery-list">
            {state.items.map((item) => (
              <li key={`${item.messageId}:${item.attachment?.id ?? ''}`}>
                {item.voice ? (
                  <VoicePlayer
                    src={voiceUrl(item.messageId)}
                    durationMs={item.voice.durationMs}
                    waveform={item.voice.waveform}
                  />
                ) : item.attachment?.kind === 'audio' ? (
                  <AudioCard messageId={item.messageId} item={item.attachment} />
                ) : item.attachment ? (
                  <FileCard messageId={item.messageId} item={item.attachment} />
                ) : null}
                <p className={styles.rowFacts}>
                  <span>
                    {name(item)} · {dateOf(item.createdAt)}
                  </span>
                  <button type="button" onClick={() => onGoTo(item)}>
                    Show in chat
                  </button>
                </p>
              </li>
            ))}
          </ul>
        )}
        <p role="status" className={chat.peopleState}>
          {state.status === 'loading'
            ? 'Loading…'
            : state.status === 'error'
              ? 'This didn’t load. Close it and try again.'
              : state.items.length
                ? ''
                : term && type !== 'voice'
                  ? state.cursor
                    ? 'Nothing found yet. Older files can still be searched.'
                    : 'No file has this name.'
                  : empty}
        </p>
        {state.cursor ? (
          <button
            type="button"
            className={chat.loadOlder}
            disabled={state.status === 'more'}
            onClick={() => void more()}
          >
            {state.status === 'more' ? 'Loading…' : term ? 'Search older files' : 'Show older'}
          </button>
        ) : null}
      </div>
      {viewing && state.items.some((item) => item.messageId === viewing.messageId) ? (
        <Viewer
          items={state.items.flatMap((item) =>
            item.attachment
              ? [{ ...item, from: name(item), caption: null, attachment: item.attachment }]
              : [],
          )}
          start={viewing}
          onClose={() => setViewing(null)}
          onGoTo={onGoTo}
        />
      ) : null}
    </Modal>
  );
}
