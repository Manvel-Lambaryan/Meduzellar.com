import type { Metadata } from 'next';
import { EarlyAccess } from '../components/coming-soon/early-access';
import { HeroSocial } from '../components/coming-soon/hero-social';
import { MascotMarks, Monogram, TitleOrbit } from '../components/coming-soon/meduzellar-art';
import { WheelZoomGuard } from '../components/coming-soon/wheel-zoom-guard';
import styles from '../components/coming-soon/hero.module.css';

export const metadata: Metadata = {
  title: 'Meduzellar — Coming Soon',
  description:
    'A next-generation technology ecosystem that connects people, talent, businesses, and ideas.',
  robots: { index: true, follow: true },
};

const cards = [
  { name: 'Marketplace', icon: 'marketplace' },
  { name: 'Jobs', icon: 'jobs' },
  { name: 'Communication', icon: 'communication' },
] as const;

export default function ComingSoonPage() {
  return (
    <div className={styles.page}>
      <WheelZoomGuard className={styles.hero}>
        <div className={styles.scene} aria-hidden="true">
          <img
            src="/art/stage.webp"
            loading="lazy"
            alt=""
            fetchPriority="high"
            width="1672"
            height="941"
          />
          <MascotMarks className={styles.marks} />
        </div>
        <div className={styles.content}>
          <header className={styles.brand}>
            <Monogram className={styles.mark} />
            <span className={styles.wordmark}>
              <span>Meduzellar</span>
              <small>Technology Ecosystem</small>
            </span>
          </header>
          <div className={styles.intro}>
            <h1 className={styles.title}>
              <TitleOrbit className={styles.orbit} />
              <img
                className={styles.titleArt}
                src="/art/coming-soon.webp"
                srcSet="/art/coming-soon-compact.webp 560w, /art/coming-soon-840.webp 840w, /art/coming-soon.webp 1112w"
                sizes="(max-width: 580px) 75vw, (max-width: 900px) 390px, 31vw"
                alt=""
                aria-hidden="true"
                width="1112"
                height="550"
                fetchPriority="high"
              />
              <span className={styles.titleText}>Coming Soon</span>
            </h1>
            <p className={styles.description}>
              <span>A next-generation technology ecosystem</span>{' '}
              <span>that connects people, talent, businesses, and ideas.</span>
            </p>
          </div>
          <div className={styles.mascot} aria-hidden="true">
            <img src="/art/meduza.webp" loading="lazy" alt="" width="660" height="709" />
            <MascotMarks className={styles.marks} portrait />
          </div>
          <EarlyAccess className={styles.signup} />
          <ul className={styles.cards} aria-label="Coming capabilities">
            {cards.map(({ name, icon }) => (
              <li key={name}>
                <img
                  className={styles.cardIcon}
                  src={`/art/features/${icon}.webp`}
                  alt=""
                  width={144}
                  height={144}
                />
                <span>{name}</span>
              </li>
            ))}
          </ul>
          <HeroSocial />
        </div>
      </WheelZoomGuard>
    </div>
  );
}
