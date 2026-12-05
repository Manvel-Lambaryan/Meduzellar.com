import { useEffect, useRef, useState, type RefObject } from 'react';
import styles from './welcome.module.css';

export const meduzaArtwork = {
  src: '/brand/welcome/meduza.webp',
  srcSet:
    '/brand/welcome/meduza-480.webp 480w, /brand/welcome/meduza-800.webp 800w, /brand/welcome/meduza.webp 1200w',
  sizes: '(max-width: 54rem) min(72vw, 50svh), min(48vw, 78svh)',
  width: 1200,
  height: 1046,
} as const;

export function WelcomeIntro({ destination }: { destination: RefObject<HTMLImageElement | null> }) {
  const overlay = useRef<HTMLDivElement>(null);
  const backdrop = useRef<HTMLDivElement>(null);
  const artwork = useRef<HTMLImageElement>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const layer = overlay.current;
    const image = artwork.current;
    const background = backdrop.current;
    const stageImage = destination.current;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce), (forced-colors: active)');
    const deepLink = window.location.hash && window.location.hash !== '#welcome';

    if (
      !layer ||
      !image ||
      !background ||
      !stageImage ||
      !image.animate ||
      motion.matches ||
      document.documentElement.dataset.meduzellarTransition === 'reverse' ||
      deepLink ||
      window.scrollY > 0 ||
      document.hidden ||
      getComputedStyle(layer).visibility === 'hidden'
    ) {
      setDismissed(true);
      return;
    }

    const listeners = new AbortController();
    const options = { signal: listeners.signal, once: true };
    let flight: Animation | undefined;
    let reveal: Animation | undefined;
    let stopped = false;

    function stop() {
      stopped = true;
      window.clearTimeout(startTimer);
      window.clearTimeout(safetyTimer);
      listeners.abort();
      flight?.cancel();
      reveal?.cancel();
    }

    function finish() {
      layer?.setAttribute('hidden', '');
      stop();
      setDismissed(true);
    }

    const safetyTimer = window.setTimeout(finish, 2300);
    const startTimer = window.setTimeout(() => {
      void image.decode().then(() => {
        if (stopped) return;

        const origin = image.getBoundingClientRect();
        const target = stageImage.getBoundingClientRect();
        if (!origin.width || !target.width || !target.height) {
          finish();
          return;
        }

        const x = target.left + target.width / 2 - (origin.left + origin.width / 2);
        const y = target.top + target.height / 2 - (origin.top + origin.height / 2);
        // The staged artwork can be letterboxed by its responsive height limit.
        const scale = Math.min(target.width / origin.width, target.height / origin.height);
        const timing: KeyframeAnimationOptions = {
          duration: 760,
          easing: 'cubic-bezier(.24, .74, .28, 1)',
          fill: 'both',
        };

        flight = image.animate(
          [
            { transform: 'translate3d(0, 0, 0) scale(1)' },
            { transform: `translate3d(${x}px, ${y}px, 0) scale(${scale})` },
          ],
          timing,
        );
        reveal = background.animate(
          [{ opacity: 1 }, { opacity: 1, offset: 0.15 }, { opacity: 0 }],
          timing,
        );
        flight.addEventListener('finish', finish, options);
      }, finish);
    }, 510);

    window.addEventListener('resize', finish, options);
    window.addEventListener('scroll', finish, { ...options, passive: true });
    window.addEventListener('pointerdown', finish, options);
    document.addEventListener('focusin', finish, options);
    motion.addEventListener('change', finish, options);

    return stop;
  }, [destination]);

  return (
    <div ref={overlay} className={styles.welcomeOpening} hidden={dismissed} aria-hidden="true">
      <div ref={backdrop} className={styles.openingBackdrop} />
      <img
        {...meduzaArtwork}
        alt=""
        ref={artwork}
        className={styles.openingMeduza}
        loading="eager"
      />
    </div>
  );
}
