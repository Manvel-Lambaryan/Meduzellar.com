'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { homeAnimationPlayed, rememberHomeAnimation } from './animation-session';
import { ThemeProvider, useTheme, type Theme } from '../../components/theme/theme';
import { SiteHeader } from '../../components/site-header/site-header';
import styles from './home.module.css';

/**
 * The Home Page is the supplied animation itself (`public/videos/home-animation.mp4`,
 * 1920×1080, 17 s): it plays once per browser session, muted and without controls, and keeps
 * its last frame. The picture's own header is cropped away: the page has a real navigation
 * bar (logo, links, search, theme, account). The section cards are still part of the picture,
 * with clickable areas placed over them.
 *
 * The final frame (`public/videos/home-final.webp`) is always underneath as the stage's
 * background and is the video's poster, so the page is never blank: before playback starts,
 * and whenever the video cannot play (network error, unsupported codec, autoplay refused,
 * reduced motion, or already played in this session), that frame is what people see.
 *
 * The five cards are transparent links (or buttons, for modules that are not built yet)
 * placed exactly over the drawn cards, in the frame's own coordinates; they work in every
 * state.
 *
 * Each theme has its own version of the animation and final frame (MA-DEC-031), with the
 * same 17 s timeline and the same composition, so the clickable areas fit all three. Only
 * the active theme's video is loaded. The final frame under the video follows <html
 * data-theme> in CSS, so it is right before any script runs. Changing the theme while the
 * animation plays loads the other version hidden, seeks it a moment ahead, and swaps the two
 * on the frame where they meet: the animation continues from the same point. After the
 * animation has ended, a theme change shows that theme's final frame.
 */
type Stage = 'poster' | 'video' | 'final';

const media: Record<Theme, { video: string; poster: string }> = {
  dark: { video: '/videos/home-animation.mp4', poster: '/videos/home-final.webp' },
  light: { video: '/videos/home-animation-light.mp4', poster: '/videos/home-final-light.webp' },
  midnight: {
    video: '/videos/home-animation-midnight.mp4',
    poster: '/videos/home-final-midnight.webp',
  },
};

/** How far ahead the incoming version is placed, so its seek finishes before the swap. */
const lead = 0.5;

type Layer = { id: number; theme: Theme; ready: boolean };

type Spot = {
  id: string;
  label: string;
  /** Pages that exist are links; the others say they are coming. */
  href?: string;
  pending?: string;
  /** Centre and size, as percentages of the 1920×1080 frame. */
  x: number;
  y: number;
};

const spots: Spot[] = [
  {
    id: 'marketplace',
    label: 'Marketplace: discover, buy and sell digital products',
    href: '/marketplace',
    x: 13.542,
    y: 79.81,
  },
  {
    id: 'jobs',
    label: 'Jobs & Recruitment: find opportunities and qualified talent',
    pending: 'Jobs & Recruitment isn’t available yet.',
    x: 31.771,
    y: 80.09,
  },
  {
    id: 'communication',
    label: 'Communication: private messages, groups and channels',
    href: '/chat',
    x: 50,
    y: 77.315,
  },
  {
    id: 'calls',
    label: 'Calls & Meetings: voice, video and real-time collaboration',
    pending: 'Calls & Meetings aren’t available yet.',
    x: 68.229,
    y: 76.667,
  },
  {
    id: 'assistant',
    label: 'AI Assistant: your intelligent personal assistant',
    href: '/chat/meduzellar-ai',
    x: 86.458,
    y: 79.444,
  },
  { id: 'helper', label: 'Open the AI Assistant', href: '/chat/meduzellar-ai', x: 96.77, y: 94.44 },
];

export function HomeStage() {
  return (
    <ThemeProvider>
      <Home />
    </ThemeProvider>
  );
}

function Home() {
  const { theme } = useTheme();
  // Server render and first paint: the final frame only. The browser then decides.
  const [stage, setStage] = useState<Stage>('poster');
  const [layers, setLayers] = useState<Layer[]>([]);
  const [message, setMessage] = useState('');
  const videos = useRef(new Map<number, HTMLVideoElement>());
  const nextId = useRef(1);
  const timer = useRef<number | undefined>(undefined);

  const announce = useCallback((text: string) => {
    window.clearTimeout(timer.current);
    setMessage(text);
    timer.current = window.setTimeout(() => setMessage(''), 4000);
  }, []);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    setStage(reduced || homeAnimationPlayed() ? 'final' : 'video');
  }, []);

  // Follow the theme: start with its version, or bring it in beside the playing one.
  useEffect(() => {
    if (stage !== 'video' || !theme) return;
    setLayers((current) => {
      const [active, incoming] = current;
      if (!active) return [{ id: nextId.current++, theme, ready: true }];
      if (active.theme === theme) return incoming ? [active] : current;
      if (incoming?.theme === theme) return current;
      const playing = videos.current.get(active.id);
      // Finished (or about to): that theme's final frame is the same picture, shown at once.
      if (playing && (playing.ended || playing.duration - playing.currentTime < lead + 0.1)) {
        setStage('final');
        return current;
      }
      return [active, { id: nextId.current++, theme, ready: false }];
    });
  }, [stage, theme]);

  useEffect(() => {
    if (stage !== 'video') return;
    const element = layers[0] && videos.current.get(layers[0].id);
    if (!element || !element.paused || element.ended || element.currentTime > 0) return;
    // Autoplay refused (or any other refusal): show the finished frame instead.
    element.play()?.catch(() => setStage('final'));
  }, [stage, layers]);

  // Once the page has settled, fetch the other final frames so a theme change never waits.
  useEffect(() => {
    if (stage === 'poster' || !theme) return;
    const idle = window.requestIdleCallback ?? ((run: () => void) => window.setTimeout(run, 1500));
    const handle = idle(() => {
      for (const other of Object.keys(media) as Theme[]) {
        if (other !== theme) new Image().src = media[other].poster;
      }
    });
    return () => (window.cancelIdleCallback ?? window.clearTimeout)(handle);
  }, [stage, theme]);

  /** The incoming version waits, paused, at a point just ahead; it takes over on arrival. */
  function prepare(layer: Layer, element: HTMLVideoElement) {
    const active = layers[0] && videos.current.get(layers[0].id);
    if (!active) return;
    const target = Math.min(active.currentTime + lead, active.duration - 0.05);
    element.currentTime = target;
    element.addEventListener(
      'seeked',
      () => {
        const meet = () => {
          if (!videos.current.has(layer.id)) return;
          if (active.ended) {
            setStage('final');
            return;
          }
          if (active.currentTime + 1 / 60 < target) {
            requestAnimationFrame(meet);
            return;
          }
          void element.play().then(
            () =>
              setLayers((current) =>
                current[1]?.id === layer.id ? [{ ...layer, ready: true }] : current,
              ),
            () => setStage('final'),
          );
        };
        requestAnimationFrame(meet);
      },
      { once: true },
    );
  }

  return (
    <div className={styles.home}>
      <SiteHeader signedIn />
      <main className={styles.viewport}>
        <h1 className={styles.visuallyHidden}>Meduzellar Home</h1>
        <div className={styles.stage}>
          <div className={styles.frame} data-stage={stage} data-testid="home-stage">
            {stage === 'video' &&
              layers.map((layer, index) => (
                <video
                  key={layer.id}
                  ref={(element) => {
                    if (element) videos.current.set(layer.id, element);
                    else videos.current.delete(layer.id);
                  }}
                  className={styles.video}
                  src={media[layer.theme].video}
                  poster={index === 0 ? media[layer.theme].poster : undefined}
                  muted
                  playsInline
                  preload="auto"
                  disablePictureInPicture
                  disableRemotePlayback
                  controlsList="nodownload nofullscreen noremoteplayback"
                  aria-hidden="true"
                  tabIndex={-1}
                  data-testid={index === 0 ? 'home-animation' : 'home-animation-next'}
                  data-theme-version={layer.theme}
                  data-ready={layer.ready ? 'true' : undefined}
                  // Once it starts, later visits in this session show the final frame at once.
                  onPlaying={rememberHomeAnimation}
                  onLoadedMetadata={
                    layer.ready ? undefined : (event) => prepare(layer, event.currentTarget)
                  }
                  // Network failure or an unsupported codec: the final frame stays.
                  onError={() => setStage('final')}
                />
              ))}
            <nav aria-label="Meduzellar sections">
              {spots.map((spot) => {
                const style = { '--x': `${spot.x}%`, '--y': `${spot.y}%` } as CSSProperties;
                return spot.href ? (
                  <Link
                    key={spot.id}
                    href={spot.href}
                    className={styles.hotspot}
                    data-spot={spot.id}
                    style={style}
                  >
                    <span className={styles.visuallyHidden}>{spot.label}</span>
                  </Link>
                ) : (
                  <button
                    key={spot.id}
                    type="button"
                    className={styles.hotspot}
                    data-spot={spot.id}
                    style={style}
                    onClick={() => announce(spot.pending ?? '')}
                  >
                    <span className={styles.visuallyHidden}>{spot.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>
        </div>
      </main>
      <p role="status" className={styles.toast} data-visible={message ? 'true' : undefined}>
        {message}
      </p>
    </div>
  );
}
