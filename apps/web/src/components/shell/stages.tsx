import { cx } from './ui';
import styles from './stages.module.css';

export type StageItem = {
  label: string;
  /** Shown under the point instead of the label alone (recruiting pipeline). */
  count?: number;
  state: 'done' | 'now' | 'next';
};

/** Steps on one calm wave: how far an application or a release got, or how many are where. */
export function Stages({
  label,
  items,
  kind = 'steps',
  className,
}: {
  label: string;
  items: StageItem[];
  kind?: 'steps' | 'counts';
  className?: string | undefined;
}) {
  const high = (index: number) => (index % 2 ? 0 : 10);
  return (
    <ol
      className={cx(styles.stages, className)}
      data-kind={kind}
      aria-label={label}
      style={{ '--n': items.length } as React.CSSProperties}
    >
      <svg
        viewBox={`0 0 ${(items.length - 1) * 100} 10`}
        preserveAspectRatio="none"
        aria-hidden="true"
        focusable="false"
      >
        {items.slice(1).map((item, index) => (
          <path
            key={item.label}
            data-state={item.state}
            d={`M${index * 100} ${high(index)}C${index * 100 + 50} ${high(index)} ${index * 100 + 50} ${high(index + 1)} ${index * 100 + 100} ${high(index + 1)}`}
          />
        ))}
      </svg>
      {items.map((item) => (
        <li
          key={item.label}
          data-state={item.state}
          aria-current={item.state === 'now' ? 'step' : undefined}
        >
          <i aria-hidden="true" />
          {item.count === undefined ? null : <strong>{item.count}</strong>}
          <span>{item.label}</span>
        </li>
      ))}
    </ol>
  );
}
