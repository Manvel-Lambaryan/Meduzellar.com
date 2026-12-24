'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { api } from '../(auth)/api';
import type { ConversationView } from '../chat/live/api';
import { totalUnread } from '../chat/live/thread';
import { AppShell } from '../../components/shell/app-shell';
import { ThemeProvider, useTheme, type Theme } from '../../components/theme/theme';
import { homeAnimationPlayed, rememberHomeAnimation } from './animation-session';
import styles from './home.module.css';

/**
 * The Home Page is the supplied video of the theme (`public/videos/meduzellar-home-full-
 * preview-*.mp4`, 2048×1272, 17 s, MA-DEC-045), muted and without controls; it keeps its last
 * frame. The videos show a whole page: their top rows paint a header, which is hidden here
 * behind the product's real one (`AppShell`). Everything below is shown whole, never
 * stretched, with real links over the painted points, their names and the round AI button.
 * Where the picture does not fill the space, a still made from its last frame
 * (`*-backdrop.webp`) carries its edge colors outwards, so no edge shows.
 *
 * The last frame of each video (`*-final.webp`) is always underneath and is the video's
 * poster, so the page is never blank: before playback starts, and whenever the video cannot
 * play (network error, unsupported codec, autoplay refused) or should not (reduced motion,
 * or already played in this browser session). The links work in every state.
 *
 * Choosing a theme plays that theme's video. While one is playing, the other version is
 * loaded out of sight, placed a moment ahead and swapped in on the frame where they meet, so
 * the animation continues from the same point; after the end it starts again. Only the
 * active theme's video is loaded. The surroundings change together with the picture.
 */
type Stage = 'poster' | 'video' | 'final';

const version = (theme: Theme) => `/videos/meduzellar-home-full-preview-${theme}`;

/** One set of files per theme; the stylesheet names the same stills for the first paint. */
const media = Object.fromEntries(
  (['light', 'dark', 'midnight'] as const).map((theme) => [
    theme,
    {
      video: `${version(theme)}.mp4`,
      poster: `${version(theme)}-final.webp`,
      backdrop: `${version(theme)}-backdrop.webp`,
    },
  ]),
) as Record<Theme, { video: string; poster: string; backdrop: string }>;

/** The videos' frame, and the height of the header painted at its top (the same in all three). */
const frame = { width: 2048, height: 1272, header: 84 };
const shownHeight = frame.height - frame.header;

type Spot = {
  id: string;
  name: string;
  href: string;
  /** Left, top, right and bottom of the painted point with its name, in the video's pixels. */
  box: [number, number, number, number];
};

const spots: Spot[] = [
  { id: 'network', name: 'Network', href: '/network', box: [147, 1081, 278, 1169] },
  { id: 'marketplace', name: 'Marketplace', href: '/marketplace', box: [445, 1119, 629, 1210] },
  { id: 'jobs', name: 'Jobs & Recruitment', href: '/jobs', box: [723, 1072, 998, 1160] },
  { id: 'messages', name: 'Messages', href: '/chat', box: [1110, 1113, 1262, 1205] },
  { id: 'calls', name: 'Calls & Meetings', href: '/calls', box: [1393, 1064, 1626, 1156] },
  { id: 'ai', name: 'AI Assistant', href: '/ai', box: [1746, 1104, 1923, 1192] },
  // The round jellyfish button in the corner.
  { id: 'helper', name: 'Open the AI Assistant', href: '/ai', box: [1933, 1159, 2019, 1245] },
];

/** The spot's centre and size, as shares of the part of the frame that is shown. */
function place({ box: [left, top, right, bottom] }: Spot): CSSProperties {
  return {
    '--x': `${((left + right) / 2 / frame.width) * 100}%`,
    '--y': `${(((top + bottom) / 2 - frame.header) / shownHeight) * 100}%`,
    '--w': `${((right - left) / frame.width) * 100}%`,
    '--h': `${((bottom - top) / shownHeight) * 100}%`,
  } as CSSProperties;
}

const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** How far ahead the incoming version is placed, so its seek finishes before the swap. */
const lead = 0.5;

type Layer = { id: number; theme: Theme; ready: boolean };

export function HomeStage() {
  return (
    <ThemeProvider>
      <Home />
    </ThemeProvider>
  );
}

/** The unread private chats, for the Messages tab on phones; none if Messenger can't say. */
function useUnreadChats() {
  const [count, setCount] = useState(0);
  useEffect(() => {
    let live = true;
    void api<{ items: ConversationView[] }>('/api/v1/conversations').then((result) => {
      if (live && result.ok) setCount(totalUnread(result.data.items));
    });
    return () => {
      live = false;
    };
  }, []);
  return count;
}

function Home() {
  const { theme } = useTheme();
  const unread = useUnreadChats();
  // Server render and first paint: the final frame only. The browser then decides.
  const [stage, setStage] = useState<Stage>('poster');
  const [layers, setLayers] = useState<Layer[]>([]);
  const videos = useRef(new Map<number, HTMLVideoElement>());
  const nextId = useRef(1);
  const lastTheme = useRef<Theme | null>(null);

  useEffect(() => {
    setStage(still() || homeAnimationPlayed() ? 'final' : 'video');
  }, []);

  // Follow the theme: start with its video, or bring it in when another one is chosen.
  useEffect(() => {
    if (stage === 'poster' || !theme) return;
    const chosen = lastTheme.current !== null && lastTheme.current !== theme;
    lastTheme.current = theme;
    if (stage === 'final') {
      if (chosen && !still()) {
        setLayers([]);
        setStage('video');
      }
      return;
    }
    setLayers((current) => {
      const [active, incoming] = current;
      const fresh = () => [{ id: nextId.current++, theme, ready: true }];
      if (!active) return fresh();
      if (active.theme === theme) return incoming ? [active] : current;
      if (incoming?.theme === theme) return current;
      const playing = videos.current.get(active.id);
      // Over: the chosen theme's video plays from the start in its place.
      if (playing?.ended) return fresh();
      // About to end: the chosen theme's final frame is the same picture, shown at once.
      if (playing && playing.duration - playing.currentTime < lead + 0.1) {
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

  // Once the page has settled, fetch the other stills so a theme change never waits.
  useEffect(() => {
    if (stage === 'poster' || !theme) return;
    const idle = window.requestIdleCallback ?? ((run: () => void) => window.setTimeout(run, 1500));
    const handle = idle(() => {
      for (const other of Object.keys(media) as Theme[]) {
        if (other === theme) continue;
        new Image().src = media[other].poster;
        new Image().src = media[other].backdrop;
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
            () => {
              // Never two playing at once: the outgoing one stops as the new one takes over.
              active.pause();
              setLayers((current) =>
                current[1]?.id === layer.id ? [{ ...layer, ready: true }] : current,
              );
            },
            () => setStage('final'),
          );
        };
        requestAnimationFrame(meet);
      },
      { once: true },
    );
  }

  return (
    <AppShell active="home" title="Home" ownHeading fit unreadChats={unread}>
      <h1 className={styles.visuallyHidden}>Meduzellar Home</h1>
      {/* While a video plays, the space around it follows that version, not yet the choice. */}
      <div
        className={styles.viewport}
        data-shown={stage === 'video' ? layers[0]?.theme : undefined}
      >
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
            {spots.map((spot) => (
              <Link
                key={spot.id}
                href={spot.href}
                className={styles.hotspot}
                data-spot={spot.id}
                aria-label={spot.name}
                style={place(spot)}
              />
            ))}
          </nav>
        </div>
      </div>
    </AppShell>
  );
}
