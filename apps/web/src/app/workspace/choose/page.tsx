import type { Metadata } from 'next';
import Image from 'next/image';
import '../../../generated/welcome/welcome-theme.css';
import { TransitionLink } from '../../transition-coordinator';
import { ThemeFrame, ThemeSwitcher, WorkspaceChoices } from './controls';
import { copy } from './copy';
import styles from './selection.module.css';

export const metadata: Metadata = {
  title: `${copy.welcome} ${copy.brand}`,
  description: copy.subtitle,
};

export default function WorkspaceChoicePage() {
  return (
    <ThemeFrame>
      <header className={styles.header}>
        <TransitionLink href="/barev" className={styles.brand} aria-label={copy.home}>
          <Image
            src="/brand/welcome/wordmark.webp"
            alt={copy.brand}
            width={720}
            height={100}
            unoptimized
          />
        </TransitionLink>
        <ThemeSwitcher />
      </header>
      <main className={styles.main} aria-labelledby="workspace-title" tabIndex={-1}>
        <div className={styles.hero}>
          <div className={styles.meduza} data-transition-meduza aria-hidden="true">
            <span className={styles.meduzaShadow} data-transition-meduza-shadow />
            <Image
              src="/brand/identity/meduza.webp"
              width={1014}
              height={433}
              alt=""
              loading="eager"
              fetchPriority="high"
              unoptimized
            />
          </div>
          <h1 id="workspace-title">
            {copy.welcome} <span>{copy.brand}</span>
          </h1>
          <p>{copy.subtitle}</p>
        </div>
        <WorkspaceChoices />
      </main>
    </ThemeFrame>
  );
}
