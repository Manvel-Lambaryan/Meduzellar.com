'use client';

/** Small pieces the seller pages share. */
import { Tag } from '../../components/shell/ui';
import type { ListingState } from './data';
import styles from './workspace.module.css';

const tones = {
  Published: 'ok',
  Draft: 'plain',
  'In review': 'blue',
  Unlisted: 'plain',
  'Not approved': 'warn',
} as const;

export function StateTag({ state, dot }: { state: ListingState; dot?: boolean | undefined }) {
  return (
    <Tag tone={tones[state]}>
      {dot ? <i className={styles.pillDot} aria-hidden="true" /> : null}
      {state}
    </Tag>
  );
}

/** The cover of a product, or an empty frame where there is none. */
export function Thumb({ src }: { src: string | null }) {
  return <span className={styles.thumb}>{src ? <img src={src} alt="" /> : null}</span>;
}
