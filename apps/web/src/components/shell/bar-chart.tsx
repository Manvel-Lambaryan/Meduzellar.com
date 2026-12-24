'use client';

/**
 * A small single-series bar chart: the heading above it names the series, the latest bar is
 * labelled, and the other values are read by pointing at a bar or with the arrow keys.
 */
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { usePhone } from './account-menu';
import styles from './bar-chart.module.css';

type Point = { label: string; value: number; name?: string | undefined };

/** Room around the plot, inside the chart's own box. */
export type ChartBox = {
  left: number;
  right: number;
  top: number;
  height: number;
  bottom: number;
  bar: number;
};

export function BarChart({
  data,
  max,
  step,
  title,
  unit,
  desk,
  phone,
  className,
}: {
  data: readonly Point[];
  max: number;
  step: number;
  title: string;
  unit: string;
  desk: ChartBox;
  phone: ChartBox;
  className?: string | undefined;
}) {
  const small = usePhone();
  const plot = small ? phone : desk;
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [at, setAt] = useState<number | null>(null);

  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const watch = new ResizeObserver(() => setWidth(element.clientWidth));
    watch.observe(element);
    return () => watch.disconnect();
  }, []);

  const total = plot.top + plot.height + plot.bottom;
  const slot = Math.max(0, width - plot.left - plot.right) / Math.max(1, data.length);
  const x = (index: number) => plot.left + slot * index + slot / 2;
  const y = (value: number) => plot.top + plot.height * (1 - Math.min(value, max) / max);
  const ticks = Array.from({ length: Math.floor(max / step) + 1 }, (_, i) => i * step);
  const last = data.length - 1;
  const shown = at === null ? null : data[at];

  function bar(index: number, value: number) {
    const left = x(index) - plot.bar / 2;
    const top = y(value);
    const base = y(0);
    const r = Math.min(4, base - top, plot.bar / 2);
    return `M${left} ${base}V${top + r}q0 ${-r} ${r} ${-r}h${plot.bar - 2 * r}q${r} 0 ${r} ${r}V${base}Z`;
  }
  function onKey(event: KeyboardEvent) {
    const move = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!move) return;
    event.preventDefault();
    setAt((index) => Math.min(last, Math.max(0, (index ?? (move > 0 ? -1 : data.length)) + move)));
  }

  return (
    <div ref={box} className={`${styles.chart} ${className ?? ''}`} style={{ blockSize: total }}>
      {width > 0 && (
        <svg
          width={width}
          height={total}
          viewBox={`0 0 ${width} ${total}`}
          role="img"
          aria-label={`${title}. ${data.map((p) => `${p.name ?? p.label}: ${p.value}`).join(', ')}.`}
          tabIndex={0}
          onKeyDown={onKey}
          onBlur={() => setAt(null)}
          onPointerLeave={() => setAt(null)}
        >
          {ticks.map((tick) => (
            <g key={tick}>
              <line
                className={styles.grid}
                x1={plot.left}
                x2={width - plot.right}
                y1={y(tick)}
                y2={y(tick)}
              />
              <text x={small ? plot.left - 25 : 0} y={y(tick) + 4}>
                {tick}
              </text>
            </g>
          ))}
          {data.map((point, index) => (
            <g key={point.label + index}>
              <path className={styles.bar} d={bar(index, point.value)} />
              <text x={x(index)} y={plot.top + plot.height + (small ? 19 : 20)} textAnchor="middle">
                {point.label}
              </text>
              <rect
                className={styles.hit}
                x={x(index) - slot / 2}
                y={plot.top}
                width={slot}
                height={plot.height}
                onPointerEnter={() => setAt(index)}
                onPointerDown={() => setAt(index)}
              />
            </g>
          ))}
          <text className={styles.last} x={x(last)} y={y(data[last]?.value ?? 0) - 9}>
            {data[last]?.value}
          </text>
        </svg>
      )}
      {shown && at !== null ? (
        <p
          className={styles.tip}
          style={{
            left: Math.min(width - 128, Math.max(0, x(at) - 64)),
            top: Math.max(0, y(shown.value) - 40),
          }}
          aria-live="polite"
        >
          <strong>{shown.value}</strong> {unit}, {shown.name ?? shown.label}
        </p>
      ) : null}
    </div>
  );
}
