'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { homeAnimationPlayed, rememberHomeAnimation } from './animation-session';
import styles from './home.module.css';

/**
 * The Home Page is the supplied animation itself (`public/videos/home-animation.mp4`,
 * 1920×1080, 17 s): it plays once per browser session, muted and without controls, and keeps
 * its last frame. Its header and section cards are part of the picture.
 *
 * The final frame (`public/videos/home-final.webp`) is always underneath as the stage's
 * background and is the video's poster, so the page is never blank: before playback starts,
 * and whenever the video cannot play (network error, unsupported codec, autoplay refused,
 * reduced motion, or already played in this session), that frame is what people see.
 *
 * Messages (header) and Communication (card 03) are transparent links placed exactly over
 * the drawn buttons, in the frame's own coordinates; they work in every state.
 */
type Stage = 'poster' | 'video' | 'final';

export function HomeStage() {
  // Server render and first paint: the final frame only. The browser then decides.
  const [stage, setStage] = useState<Stage>('poster');
  const video = useRef<HTMLVideoElement>(null);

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
    <main className={styles.home}>
      <h1 className={styles.visuallyHidden}>Meduzellar Home</h1>
      <div className={styles.stage} data-stage={stage} data-testid="home-stage">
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
        <nav aria-label="Meduzellar">
          <Link href="/chat" className={styles.hotspot} data-spot="messages">
            <span className={styles.visuallyHidden}>Messages</span>
          </Link>
          <Link href="/chat" className={styles.hotspot} data-spot="communication">
            <span className={styles.visuallyHidden}>
              Communication: private messages, groups and channels
            </span>
          </Link>
        </nav>
      </div>
    </main>
  );
}
