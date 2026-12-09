'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { homeAnimationPlayed, rememberHomeAnimation } from './animation-session';
import { ThemeProvider } from '../../components/theme/theme';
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
 */
type Stage = 'poster' | 'video' | 'final';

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
  // Server render and first paint: the final frame only. The browser then decides.
  const [stage, setStage] = useState<Stage>('poster');
  const [message, setMessage] = useState('');
  const video = useRef<HTMLVideoElement>(null);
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

  useEffect(() => {
    if (stage !== 'video') return;
    const element = video.current;
    if (!element) return;
    // Autoplay refused (or any other refusal): show the finished frame instead.
    element.play()?.catch(() => setStage('final'));
  }, [stage]);

  return (
    <ThemeProvider>
      <div className={styles.home}>
        <SiteHeader signedIn />
        <main className={styles.viewport}>
          <h1 className={styles.visuallyHidden}>Meduzellar Home</h1>
          <div className={styles.stage}>
            <div className={styles.frame} data-stage={stage} data-testid="home-stage">
              {stage === 'video' && (
                <video
                  ref={video}
                  className={styles.video}
                  src="/videos/home-animation.mp4"
                  poster="/videos/home-final.webp"
                  muted
                  playsInline
                  preload="auto"
                  disablePictureInPicture
                  disableRemotePlayback
                  controlsList="nodownload nofullscreen noremoteplayback"
                  aria-hidden="true"
                  tabIndex={-1}
                  data-testid="home-animation"
                  // Once it starts, later visits in this session show the final frame at once.
                  onPlaying={rememberHomeAnimation}
                  // Network failure or an unsupported codec: the final frame stays.
                  onError={() => setStage('final')}
                />
              )}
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
    </ThemeProvider>
  );
}
