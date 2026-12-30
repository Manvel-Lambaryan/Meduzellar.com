'use client';
import { useEffect, useRef, useState } from 'react';
import { feedMediaApi, type MediaAsset } from './api';
import { captionText, playbackDecision } from './playback';
import { Dialog } from '../../../../components/shell/ui';
import { limits, validateMedia } from './rules';
import s from './feed.module.css';
export type Media = {
  file: File;
  url: string;
  kind: 'image' | 'video';
  duration: number;
  width?: number;
  height?: number;
  alt: string;
  id: string;
  qualities?: { label: string; url: string }[];
  captions?: { language: string; format: 'srt' | 'vtt'; text: string };
  poster?: string;
};
export async function inspect(file: File): Promise<Media> {
  const image = ['image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(file.type);
  if (!image && !['video/webm', 'video/mp4'].includes(file.type))
    throw Error('Select JPEG, PNG, WebP, AVIF, MP4 or WebM.');
  if (!file.size || file.size > (image ? limits.imageBytes : limits.videoBytes))
    throw Error('Check the file size.');
  const url = URL.createObjectURL(file);
  try {
    let width = 0,
      height = 0,
      duration = 0;
    if (image) {
      const img = new Image();
      img.src = url;
      await img.decode();
      width = img.naturalWidth;
      height = img.naturalHeight;
    } else {
      const video = document.createElement('video');
      try {
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => reject(Error('Video check timed out.')), 15000);
          video.onloadedmetadata = () => {
            clearTimeout(timer);
            resolve();
          };
          video.onerror = () => {
            clearTimeout(timer);
            reject(Error('Video cannot be read.'));
          };
          video.preload = 'metadata';
          video.src = url;
        });
        width = video.videoWidth;
        height = video.videoHeight;
        duration = video.duration;
      } finally {
        video.removeAttribute('src');
        video.load();
      }
    }
    const kind = image ? 'image' : 'video';
    const error = validateMedia(kind, file.size, width, height, duration);
    if (error) throw Error(error);
    return { file, url, kind, duration, width, height, alt: '', id: crypto.randomUUID() };
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
}
let automaticVideo: HTMLVideoElement | null = null;
function ImagePreview({ src, alt, zoom = 1 }: { src: string; alt: string; zoom?: number }) {
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  if (failed)
    return (
      <span role="status">
        Image unavailable{' '}
        <button
          type="button"
          onClick={() => {
            setFailed(false);
            setAttempt((n) => n + 1);
          }}
        >
          Retry
        </button>
      </span>
    );
  return (
    <img
      key={attempt}
      loading="lazy"
      decoding="async"
      src={src}
      alt={alt}
      style={{ width: zoom * 100 + '%' }}
      onError={() => setFailed(true)}
    />
  );
}
type PlayerMedia = Pick<Media, 'url' | 'poster' | 'captions' | 'qualities'> & {
  file: { name: string };
};
function Player({ item, auto }: { item: PlayerMedia; auto: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  const pending = useRef<AbortController | null>(null);
  const switching = useRef(false);
  const [busy, setBusy] = useState(false);
  const [quality, setQuality] = useState(item.url);
  const [error, setError] = useState(false);
  const [track, setTrack] = useState<string>();
  useEffect(() => {
    const caption = item.captions;
    const text = caption && captionText(caption.format, caption.text);
    if (!text) return;
    const url = URL.createObjectURL(new Blob([text], { type: 'text/vtt' }));
    setTrack(url);
    return () => URL.revokeObjectURL(url);
  }, [item.captions]);
  useEffect(() => () => pending.current?.abort(), []);
  async function select(url: string) {
    const element = ref.current;
    if (!element || switching.current || url === quality) return;
    const video: HTMLVideoElement = element;
    const prior = quality;
    const state = {
      time: video.currentTime,
      playing: !video.paused,
      muted: video.muted,
      volume: video.volume,
      mode: video.textTracks[0]?.mode,
    };
    const controller = new AbortController();
    pending.current = controller;
    switching.current = true;
    setBusy(true);
    setError(false);
    const load = (source: string) =>
      new Promise<void>((resolve, reject) => {
        const signal = controller.signal;
        function cleanup() {
          clearTimeout(timeout);
          signal.removeEventListener('abort', fail);
          video.removeEventListener('error', fail);
          video.removeEventListener('loadedmetadata', loaded);
        }
        function fail() {
          cleanup();
          reject(Error('Video unavailable'));
        }
        function loaded() {
          cleanup();
          video.currentTime = Math.min(
            state.time,
            Number.isFinite(video.duration) ? video.duration : state.time,
          );
          video.muted = state.muted;
          video.volume = state.volume;
          if (video.textTracks[0] && state.mode) video.textTracks[0].mode = state.mode;
          if (state.playing && !document.hidden) void video.play().catch(() => {});
          resolve();
        }
        const timeout = setTimeout(fail, 10000);
        signal.addEventListener('abort', fail, { once: true });
        video.addEventListener('error', fail, { once: true });
        video.addEventListener('loadedmetadata', loaded, { once: true });
        video.src = source;
        video.load();
      });
    try {
      await load(url);
      setQuality(url);
    } catch {
      if (!controller.signal.aborted) {
        setError(true);
        await load(prior).catch(() => {});
      }
    } finally {
      switching.current = false;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    const connection = (
      navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }
    ).connection;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let ratio = 0,
      manual = false,
      automaticPause = false;
    if (automaticVideo === video) automaticVideo = null;
    const change = () => {
      if (switching.current && !document.hidden) return;
      const eligible =
        !document.hidden &&
        (!auto ||
          (!reduced.matches && !connection?.saveData && connection?.effectiveType === '4g'));
      const decision = playbackDecision(auto ? ratio : 1, eligible, video.paused);
      if (decision === 'pause') {
        if (!video.paused) {
          automaticPause = true;
          video.pause();
        }
      } else if (
        auto &&
        decision === 'play' &&
        !manual &&
        !video.ended &&
        video.muted &&
        (!automaticVideo || automaticVideo === video)
      ) {
        automaticVideo = video;
        void video.play().catch(() => {
          if (automaticVideo === video) automaticVideo = null;
        });
      }
    };
    const pause = () => {
      if (!automaticPause && !switching.current) manual = true;
      automaticPause = false;
      if (automaticVideo === video) automaticVideo = null;
    };
    const observer =
      auto && typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(
            (entries) => {
              ratio = entries[0]?.intersectionRatio ?? 0;
              change();
            },
            { threshold: [0, 0.5, 0.7, 1] },
          )
        : null;
    observer?.observe(video);
    video.addEventListener('pause', pause);
    video.addEventListener('ended', pause);
    document.addEventListener('visibilitychange', change);
    reduced.addEventListener('change', change);
    return () => {
      observer?.disconnect();
      video.removeEventListener('pause', pause);
      video.removeEventListener('ended', pause);
      if (automaticVideo === video) automaticVideo = null;
      document.removeEventListener('visibilitychange', change);
      reduced.removeEventListener('change', change);
      video.pause();
    };
  }, [auto, item]);
  return (
    <>
      <video
        ref={ref}
        controls
        playsInline
        muted
        poster={item.poster}
        preload="metadata"
        src={item.url}
        aria-label={item.file.name}
      >
        {track && item.captions && (
          <track
            kind="captions"
            src={track}
            srcLang={item.captions.language}
            label={item.captions.language}
          />
        )}
      </video>
      {!!item.qualities && item.qualities.length > 1 && (
        <label>
          Video quality{' '}
          <select
            value={quality}
            disabled={busy}
            onChange={(event) => void select(event.target.value)}
          >
            {item.qualities.map((q) => (
              <option key={q.url} value={q.url}>
                {q.label}
              </option>
            ))}
          </select>
        </label>
      )}
      {busy && <span role="status">Loading video quality…</span>}
      {error && <span role="status">This video quality could not be loaded.</span>}
    </>
  );
}
/** Player for authorized server media. Preview galleries keep using their browser-local files. */
export function ProcessedVideo({
  asset,
  post,
  title,
  auto = false,
}: {
  asset: MediaAsset;
  post: string;
  title: string;
  auto?: boolean;
}) {
  const video = asset.variants
    .filter((v) => v.mime === 'video/webm')
    .sort((a, b) => Math.min(b.width, b.height) - Math.min(a.width, a.height));
  const master = video.find((v) => v.variant === 'master');
  if (!master) return <p role="status">Video unavailable.</p>;
  const source = (variant: string) => feedMediaApi.url(post, asset.id, variant);
  const item: PlayerMedia = {
    file: { name: title },
    url: source('master'),
    qualities: video.map((v) => ({
      label: Math.min(v.width, v.height) + 'p',
      url: source(v.variant),
    })),
    ...(asset.captions ? { captions: asset.captions } : {}),
    ...(asset.cover
      ? { poster: source('cover') }
      : asset.variants.some((v) => v.variant === 'poster')
        ? { poster: source('poster') }
        : {}),
  };
  return <Player key={post + ':' + asset.id} item={item} auto={auto} />;
}
export function Gallery({ items }: { items: Media[] }) {
  const [index, setIndex] = useState<number | null>(null);
  const [zoom, setZoom] = useState(1);
  const start = useRef<number | null>(null);
  const item = index === null ? null : items[index];
  function open(n: number) {
    setZoom(1);
    setIndex((n + items.length) % items.length);
  }
  if (!items.length) return null;
  return (
    <>
      {items.length === 1 && items[0]?.kind === 'video' && index === null ? (
        <div className={s.player}>
          <Player item={items[0]} auto />
          <button type="button" onClick={() => open(0)}>
            Open viewer
          </button>
        </div>
      ) : (
        <div className={s.gallery} data-count={Math.min(items.length, 5)}>
          {items.slice(0, 5).map((m, i) => (
            <button
              key={m.id}
              data-portrait={!!m.width && !!m.height && m.width / m.height < 0.8}
              type="button"
              onClick={() => open(i)}
              aria-label={'Open item ' + (i + 1) + ' of ' + items.length}
            >
              {m.kind === 'image' ? (
                <img loading="lazy" decoding="async" alt={m.alt} src={m.url} />
              ) : (
                <>
                  <video muted playsInline preload="metadata" src={m.url} />
                  <span>
                    ▶ {Math.floor(m.duration / 60)}:
                    {String(Math.floor(m.duration % 60)).padStart(2, '0')}
                  </span>
                </>
              )}
              {i === 4 && items.length > 5 && <b>+{items.length - 5}</b>}
            </button>
          ))}
        </div>
      )}
      <Dialog
        wide
        className={s.sheet}
        title={'Media ' + ((index ?? 0) + 1) + ' of ' + items.length}
        open={!!item}
        onClose={() => setIndex(null)}
      >
        {item && index !== null && (
          <div
            className={s.viewer}
            onKeyDown={(e) => {
              if (e.target instanceof HTMLVideoElement) return;
              if (e.key === 'ArrowRight') open(index + 1);
              if (e.key === 'ArrowLeft') open(index - 1);
            }}
            onTouchStart={(e) => {
              start.current = e.touches.length === 1 ? e.touches[0]!.clientX : null;
            }}
            onTouchEnd={(e) => {
              const x = start.current;
              start.current = null;
              if (x === null || zoom !== 1 || !e.changedTouches[0]) return;
              const dx = x - e.changedTouches[0].clientX;
              if (Math.abs(dx) > 60) open(index + (dx < 0 ? 1 : -1));
            }}
          >
            <div className={s.stage}>
              {item.kind === 'video' ? (
                <Player key={item.id} item={item} auto={false} />
              ) : (
                <ImagePreview key={item.id} src={item.url} alt={item.alt} zoom={zoom} />
              )}
            </div>
            <div className={s.row}>
              {items.length > 1 && <button onClick={() => open(index - 1)}>Previous</button>}
              {item.kind === 'image' && (
                <button onClick={() => setZoom(zoom === 1 ? 2 : 1)}>
                  {zoom === 1 ? 'Zoom in' : 'Fit image'}
                </button>
              )}
              {items.length > 1 && <button onClick={() => open(index + 1)}>Next</button>}
            </div>
            {items.length > 1 && (
              <div className={s.thumbs}>
                {items.map((m, i) => (
                  <button
                    key={m.id}
                    aria-label={'Item ' + (i + 1)}
                    aria-pressed={index === i}
                    onClick={() => open(i)}
                  >
                    {m.kind === 'image' ? <img alt="" src={m.url} /> : i + 1}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </Dialog>
    </>
  );
}
