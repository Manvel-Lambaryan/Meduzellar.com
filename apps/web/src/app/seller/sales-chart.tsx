'use client';

/**
 * Daily gross sales: one series, so the heading names it. The last day is labelled; the other
 * values are read by pointing at the chart, with the arrow keys, or in the table view.
 */
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { usePhone } from '../../components/shell/account-menu';
import styles from './workspace.module.css';

type Day = { day: string; amount: number };
const ticks = [150, 100, 50, 0];
const money = (value: number) => `$${value}`;

export function SalesChart({ data }: { data: readonly Day[] }) {
  const phone = usePhone();
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(phone ? 356 : 1376);
  const [at, setAt] = useState<number | null>(null);

  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const measure = () => {
      const style = getComputedStyle(element);
      setWidth(
        element.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
      );
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(element);
    return () => watch.disconnect();
  }, []);

  const plot = phone
    ? { left: 33, right: 10, top: 21, height: 163, every: 4, label: 16, total: 210 }
    : { left: 36, right: 36, top: 23, height: 184, every: 2, label: 18, total: 237 };
  const step = (width - plot.left - plot.right) / Math.max(1, data.length - 1);
  const x = (index: number) => plot.left + index * step;
  const y = (amount: number) => plot.top + plot.height * (1 - amount / ticks[0]!);
  const last = data.length - 1;
  const point = at === null ? null : data[at];

  function follow(event: PointerEvent<SVGSVGElement>) {
    const left = event.currentTarget.getBoundingClientRect().left;
    const index = Math.round((event.clientX - left - plot.left) / step);
    setAt(Math.min(last, Math.max(0, index)));
  }
  function onKey(event: KeyboardEvent) {
    const move = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!move) return;
    event.preventDefault();
    setAt((index) => Math.min(last, Math.max(0, (index ?? (move > 0 ? -1 : data.length)) + move)));
  }

  return (
    <div className={styles.chart} ref={box}>
      <svg
        viewBox={`0 0 ${width} ${plot.total}`}
        height={plot.total}
        role="img"
        aria-label={`Daily gross sales, ${data[0]?.day} to ${data[last]?.day}. Latest ${money(data[last]?.amount ?? 0)}. Use the arrow keys to read each day.`}
        tabIndex={0}
        onPointerMove={follow}
        onPointerDown={follow}
        onPointerLeave={() => setAt(null)}
        onKeyDown={onKey}
        onBlur={() => setAt(null)}
      >
        {ticks.map((tick) => (
          <g key={tick}>
            <line className={styles.grid} x1={plot.left} x2={x(last)} y1={y(tick)} y2={y(tick)} />
            <text x={0} y={y(tick) + 4}>
              {money(tick)}
            </text>
          </g>
        ))}
        {data.map((entry, index) =>
          index % plot.every ? null : (
            <text
              key={entry.day}
              x={x(index)}
              y={plot.top + plot.height + plot.label + 4}
              textAnchor="middle"
            >
              {entry.day}
            </text>
          ),
        )}
        {point && at !== null ? (
          <line className={styles.cross} x1={x(at)} x2={x(at)} y1={plot.top} y2={y(0)} />
        ) : null}
        <polyline
          className={styles.series}
          points={data.map((entry, index) => `${x(index)},${y(entry.amount)}`).join(' ')}
        />
        <circle className={styles.dot} cx={x(last)} cy={y(data[last]?.amount ?? 0)} r={5} />
        {point && at !== null ? (
          <circle className={styles.dot} cx={x(at)} cy={y(point.amount)} r={5} />
        ) : null}
        <text
          className={styles.last}
          x={x(last) - 10}
          y={y(data[last]?.amount ?? 0) - 13}
          textAnchor="end"
        >
          {money(data[last]?.amount ?? 0)}
        </text>
      </svg>
      {point && at !== null ? (
        <p
          className={styles.tip}
          style={{ left: Math.min(width - 96, Math.max(0, x(at) - 48)), top: y(point.amount) - 46 }}
          aria-live="polite"
        >
          <strong>{money(point.amount)}</strong> {point.day}
        </p>
      ) : null}
    </div>
  );
}

export function SalesTable({ data }: { data: readonly Day[] }) {
  return (
    <table className={styles.dataTable}>
      <caption>Daily gross sales, sample data</caption>
      <thead>
        <tr>
          <th scope="col">Day</th>
          <th scope="col">Gross sales</th>
        </tr>
      </thead>
      <tbody>
        {data.map((entry) => (
          <tr key={entry.day}>
            <th scope="row">{entry.day}</th>
            <td>{money(entry.amount)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
