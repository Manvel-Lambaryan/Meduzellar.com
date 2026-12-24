/**
 * A row of headline figures: one line each on desktop, two-by-two cards on phones, where the
 * short label says what the figure counts.
 */
import styles from './stats.module.css';
import { ui, cx } from './ui';

export type Stat = { name: string; value: number; note: string; short: string };

export function Stats({ label, items }: { label: string; items: Stat[] }) {
  return (
    <ul className={styles.stats} aria-label={label}>
      {items.map((item) => (
        <li key={item.name}>
          <span className={cx(styles.name, ui.deskOnly)}>{item.name}</span>
          <strong>{item.value}</strong>
          <span className={cx(styles.note, ui.deskOnly)}>{item.note}</span>
          <span className={cx(styles.short, ui.phoneOnly)}>{item.short}</span>
        </li>
      ))}
    </ul>
  );
}
