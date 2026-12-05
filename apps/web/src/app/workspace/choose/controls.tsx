'use client';

import Image from 'next/image';
import { useRouter } from 'next/navigation';
import type { ReactNode } from 'react';
import {
  ThemeProvider,
  ThemeSwitcher as SharedThemeSwitcher,
  useTheme,
} from '../../../components/theme/theme';
import { saveWorkspaceIntent } from '../../../components/workspace-intent';
import { workspaceChoices } from './copy';
import styles from './selection.module.css';

type ChoiceKey = keyof typeof workspaceChoices;

const choiceArtwork = {
  personal: { src: '/brand/identity/user.webp', width: 400, height: 290 },
  organization: { src: '/brand/identity/office.webp', width: 400, height: 280 },
} as const;

const choiceIntent = { personal: 'USER', organization: 'OFFICE' } as const;

function ThemedPage({ children }: { children: ReactNode }) {
  const { theme } = useTheme();
  return (
    <div className={styles.page} data-theme={theme ?? 'system'}>
      <div className={styles.frame}>{children}</div>
    </div>
  );
}

export function ThemeFrame({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider>
      <ThemedPage>{children}</ThemedPage>
    </ThemeProvider>
  );
}

export function ThemeSwitcher() {
  return <SharedThemeSwitcher className={styles.theme} />;
}

function WorkspaceCard({
  intent,
  onChoose,
}: {
  intent: ChoiceKey;
  onChoose: (intent: ChoiceKey) => void;
}) {
  const choice = workspaceChoices[intent];
  return (
    <article className={styles.card} data-transition-card={intent}>
      <Image {...choiceArtwork[intent]} className={styles.choiceArtwork} alt="" unoptimized />
      <div className={styles.cardCopy}>
        <h2>
          <span>{choice.lead}</span>
          {choice.name}
        </h2>
        <p id={`${intent}-description`}>{choice.description}</p>
      </div>
      <button
        type="button"
        className={styles.action}
        aria-label={choice.action}
        aria-describedby={`${intent}-description`}
        onClick={() => onChoose(intent)}
      >
        <span>{choice.action}</span>
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M4 12h15m-6-6 6 6-6 6" />
        </svg>
      </button>
    </article>
  );
}

export function WorkspaceChoices() {
  const router = useRouter();
  function choose(choice: ChoiceKey) {
    saveWorkspaceIntent(choiceIntent[choice]);
    router.push('/login');
  }
  return (
    <div className={styles.choices}>
      <WorkspaceCard intent="personal" onChoose={choose} />
      <WorkspaceCard intent="organization" onChoose={choose} />
    </div>
  );
}
