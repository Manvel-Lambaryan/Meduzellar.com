'use client';

import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react';
import { Icon } from '../icons';
import { attachmentUrl, type AttachmentView } from './api';
import { sizeText } from './files';
import styles from './media.module.css';
import { Video } from './media';
import { useModalDialog } from './modal';

/** One photo or video to look at, and the message it belongs to. */
export type ViewerItem = {
  messageId: string;
  sequence: number;
  /** "You" or the other person's name. */
  from: string;
  createdAt: string;
  caption: string | null;
  attachment: AttachmentView;
};

type View = { scale: number; x: number; y: number };
const whole: View = { scale: 1, x: 0, y: 0 };
const maxScale = 6;

/**
 * Full-screen photos and videos (MA-DEC-038). Arrows or a swipe go through the pictures;
 * + and −, the wheel, a double tap or a pinch zoom; Escape or a swipe down closes.
 */
export function Viewer({
  items,
  start,
  onClose,
  onGoTo,
}: {
  items: ViewerItem[];
  start: { messageId: string; attachmentId: string };
  onClose: () => void;
  onGoTo: (item: ViewerItem) => void;
}) {
  const dialog = useModalDialog();
  // By id, so the same picture stays when others arrive or are deleted around it.
  const [current, setCurrent] = useState(start);
  const last = useRef(0);
  const found = items.findIndex(
    (item) => item.attachment.id === current.attachmentId && item.messageId === current.messageId,
  );
  const index = found >= 0 ? found : Math.min(last.current, items.length - 1);
  const item = items[index];
  useEffect(() => {
    last.current = index;
  }, [index]);
  useEffect(() => {
    // Everything was deleted meanwhile.
    if (!item) onClose();
  }, [item, onClose]);

  const go = (by: number) => {
    const next = items[index + by];
    if (next) setCurrent({ messageId: next.messageId, attachmentId: next.attachment.id });
  };
  if (!item) return null;
  const { attachment } = item;
  return (
    <dialog
      ref={dialog}
      className={styles.viewer}
      aria-label="Photos and videos"
      data-testid="viewer"
      onClose={(event) => {
        if (!event.currentTarget.open) onClose();
      }}
      onKeyDown={(event) => {
        // The video's own controls use the arrows for seeking.
        if (event.target instanceof HTMLVideoElement) return;
        if (event.key === 'ArrowRight') go(1);
        else if (event.key === 'ArrowLeft') go(-1);
        else return;
        event.preventDefault();
      }}
    >
      <header className={styles.viewerBar}>
        <p aria-live="polite">
          <strong>{item.from}</strong>
          <small>
            {new Date(item.createdAt).toLocaleString('en-GB', {
              dateStyle: 'medium',
              timeStyle: 'short',
            })}
            {items.length > 1 ? ` · ${index + 1} of ${items.length}` : ''}
          </small>
        </p>
        <button
          type="button"
          aria-label="Show in chat"
          title="Show in chat"
          onClick={() => onGoTo(item)}
        >
          <Icon name="chat" />
        </button>
        <a
          href={attachmentUrl(item.messageId, attachment.id, 'download')}
          download
          aria-label="Download"
          title="Download"
        >
          <Icon name="download" />
        </a>
        <button type="button" aria-label="Close" title="Close" data-first-focus onClick={onClose}>
          <Icon name="close" />
        </button>
      </header>
      {attachment.kind === 'image' ? (
        <Photo key={`${item.messageId}:${attachment.id}`} item={item} go={go} onClose={onClose} />
      ) : (
        <div className={styles.stage}>
          <Video
            key={`${item.messageId}:${attachment.id}`}
            messageId={item.messageId}
            video={attachment}
            name={item.from}
          />
        </div>
      )}
      {index > 0 ? (
        <button
          type="button"
          className={styles.previous}
          aria-label="Previous"
          onClick={() => go(-1)}
        >
          <Icon name="back" />
        </button>
      ) : null}
      {index < items.length - 1 ? (
        <button type="button" className={styles.next} aria-label="Next" onClick={() => go(1)}>
          <Icon name="back" />
        </button>
      ) : null}
      <footer className={styles.viewerInfo}>
        {item.caption ? <p>{item.caption}</p> : null}
        <small>
          {[
            attachment.width && attachment.height
              ? `${attachment.width} × ${attachment.height}`
              : null,
            sizeText(attachment.size),
            // Photos are processed copies; originals travel as files.
            attachment.kind === 'image' ? 'Optimized for chat' : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </small>
      </footer>
    </dialog>
  );
}

function Photo({
  item,
  go,
  onClose,
}: {
  item: ViewerItem;
  go: (by: number) => void;
  onClose: () => void;
}) {
  const { attachment, messageId } = item;
  const stage = useRef<HTMLDivElement>(null);
  const [view, setView] = useState(whole);
  const [state, setState] = useState<'loading' | 'shown' | 'failed'>('loading');
  const [attempt, setAttempt] = useState(0);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef({ x: 0, y: 0, moved: false, pinched: false });
  const tapped = useRef(0);

  /** Zooms around a point of the stage, and never lets the picture leave it. */
  const zoom = useCallback((to: (scale: number) => number, at?: { x: number; y: number }) => {
    setView((before) => {
      const scale = Math.min(maxScale, Math.max(1, to(before.scale)));
      const box = stage.current?.getBoundingClientRect();
      if (scale === 1 || !box) return whole;
      const x = at ? at.x - box.left - box.width / 2 : 0;
      const y = at ? at.y - box.top - box.height / 2 : 0;
      const ratio = scale / before.scale;
      return inside({ scale, x: x - (x - before.x) * ratio, y: y - (y - before.y) * ratio }, box);
    });
  }, []);

  useEffect(() => {
    const element = stage.current;
    if (!element) return;
    // React's wheel listener is passive and could not stop the page from zooming.
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      zoom((scale) => scale * Math.exp(-event.deltaY * (event.ctrlKey ? 0.01 : 0.002)), {
        x: event.clientX,
        y: event.clientY,
      });
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === '+' || event.key === '=') zoom((scale) => scale * 1.5);
      else if (event.key === '-') zoom((scale) => scale / 1.5);
      else if (event.key === '0') zoom(() => 1);
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    document.addEventListener('keydown', onKey);
    return () => {
      element.removeEventListener('wheel', onWheel);
      document.removeEventListener('keydown', onKey);
    };
  }, [zoom]);

  const down = (event: PointerEvent<HTMLDivElement>) => {
    if ((event.target as Element).closest('button, a')) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    if (!pointers.current.size)
      gesture.current = { x: event.clientX, y: event.clientY, moved: false, pinched: false };
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
  };

  const move = (event: PointerEvent<HTMLDivElement>) => {
    const known = pointers.current;
    const before = known.get(event.pointerId);
    if (!before) return;
    const now = { x: event.clientX, y: event.clientY };
    const other = [...known].find(([id]) => id !== event.pointerId)?.[1];
    known.set(event.pointerId, now);
    if (other) {
      gesture.current.pinched = true;
      const was = Math.hypot(before.x - other.x, before.y - other.y);
      const is = Math.hypot(now.x - other.x, now.y - other.y);
      if (was > 0)
        zoom((scale) => (scale * is) / was, {
          x: (now.x + other.x) / 2,
          y: (now.y + other.y) / 2,
        });
      return;
    }
    if (Math.hypot(now.x - gesture.current.x, now.y - gesture.current.y) > 8)
      gesture.current.moved = true;
    const box = stage.current?.getBoundingClientRect();
    if (box)
      setView((value) =>
        value.scale === 1
          ? value
          : inside({ ...value, x: value.x + now.x - before.x, y: value.y + now.y - before.y }, box),
      );
  };

  const up = (event: PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.delete(event.pointerId) || pointers.current.size) return;
    const { x, y, moved, pinched } = gesture.current;
    if (pinched || event.type === 'pointercancel') return;
    const dx = event.clientX - x;
    const dy = event.clientY - y;
    if (!moved) {
      // Two taps or clicks in one place.
      const now = event.timeStamp;
      if (now - tapped.current < 320) {
        tapped.current = 0;
        zoom((scale) => (scale > 1 ? 1 : 2.5), { x: event.clientX, y: event.clientY });
      } else tapped.current = now;
      return;
    }
    if (view.scale > 1 || event.pointerType === 'mouse') return;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx < 0 ? 1 : -1);
    else if (dy > 110 && dy > Math.abs(dx) * 1.5) onClose();
  };

  return (
    <div
      ref={stage}
      className={styles.stage}
      data-zoomed={view.scale > 1 || undefined}
      data-testid="viewer-stage"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
    >
      {state === 'failed' ? (
        <div className={styles.missing} role="status">
          <p>The photo didn’t load.</p>
          <button
            type="button"
            onClick={() => {
              setAttempt((value) => value + 1);
              setState('loading');
            }}
          >
            Try again
          </button>
        </div>
      ) : (
        <img
          key={attempt}
          src={attachmentUrl(messageId, attachment.id)}
          alt={`${attachment.animated ? 'Animated picture' : 'Photo'} from ${item.from}`}
          draggable={false}
          data-state={state}
          style={{
            transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
            // The small copy is shown in the same place until the large one is here.
            ...(state === 'loading' && attachment.thumbnail
              ? {
                  backgroundImage: `url("${attachmentUrl(messageId, attachment.id, 'thumbnail')}")`,
                  aspectRatio: `${attachment.width ?? 1} / ${attachment.height ?? 1}`,
                  inlineSize: attachment.width ?? undefined,
                }
              : {}),
          }}
          onLoad={() => setState('shown')}
          onError={() => setState('failed')}
        />
      )}
      <div className={styles.zoom} role="group" aria-label="Zoom">
        <button
          type="button"
          aria-label="Zoom out"
          disabled={view.scale <= 1}
          onClick={() => zoom((scale) => scale / 1.5)}
        >
          <Icon name="zoomOut" />
        </button>
        <span data-testid="zoom">{Math.round(view.scale * 100)}%</span>
        <button
          type="button"
          aria-label="Zoom in"
          disabled={view.scale >= maxScale}
          onClick={() => zoom((scale) => scale * 1.5)}
        >
          <Icon name="zoomIn" />
        </button>
      </div>
    </div>
  );
}

function inside(view: View, box: DOMRect): View {
  const x = (box.width * (view.scale - 1)) / 2;
  const y = (box.height * (view.scale - 1)) / 2;
  return {
    scale: view.scale,
    x: Math.max(-x, Math.min(x, view.x)),
    y: Math.max(-y, Math.min(y, view.y)),
  };
}
