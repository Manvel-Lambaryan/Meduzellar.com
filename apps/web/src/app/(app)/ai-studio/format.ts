/** Turning Studio figures and values into what the screens show. */
import type { Analytics as Report } from './api';

const dayMs = 24 * 60 * 60 * 1000;
const isoDay = (at: number) => new Date(at).toISOString().slice(0, 10);
export const shortDay = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });

export type Bucket = { from: string; to: string; requests: number; failed: number };

/** Every day of the period, quiet ones included; whole weeks for periods over a month. */
export function buckets(report: Pick<Report, 'days' | 'from' | 'daily'>): Bucket[] {
  const known = new Map(report.daily.map((entry) => [entry.date, entry]));
  const start = Date.parse(report.from);
  const days = Array.from({ length: report.days }, (_, index) => {
    const day = isoDay(start + index * dayMs);
    const { requests = 0, failed = 0 } = known.get(day) ?? {};
    return { from: day, to: day, requests, failed };
  });
  if (report.days <= 31) return days;
  // Counted back from the last day, so only the first week can be a short one.
  const weeks: Bucket[] = [];
  for (let end = days.length; end > 0; end -= 7) {
    const week = days.slice(Math.max(0, end - 7), end);
    weeks.unshift({
      from: week[0]!.from,
      to: week.at(-1)!.to,
      requests: week.reduce((sum, day) => sum + day.requests, 0),
      failed: week.reduce((sum, day) => sum + day.failed, 0),
    });
  }
  return weeks;
}

/** A round axis for whole numbers, about four steps high. */
export function axis(top: number): { max: number; step: number } {
  const rough = Math.max(1, top) / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = Math.max(
    1,
    [1, 2, 5, 10].map((n) => n * power).find((n) => n >= rough)!,
  );
  return { step, max: step * Math.ceil(Math.max(1, top) / step) };
}

/** Required arguments with a first guess, to start a test from. */
export function exampleArgs(parameters: Record<string, unknown>): string {
  const schema = parameters as {
    properties?: Record<string, { type?: string; enum?: string[] }>;
    required?: string[];
  };
  const entries = (schema.required ?? []).map((key) => {
    const property = schema.properties?.[key];
    const numeric = property?.type === 'number' || property?.type === 'integer';
    return [key, property?.enum?.[0] ?? (numeric ? 1 : property?.type === 'boolean' ? false : '')];
  });
  return JSON.stringify(Object.fromEntries(entries), null, 2);
}

/** `1 passage`, `2 passages`. */
export const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`;

/** What a release was restored from. Number 0 stands for the built-in settings. */
export const restored = (from: number | null) =>
  from === null ? '' : from === 0 ? 'built-in settings restored' : `restored from release ${from}`;

/** A configuration value in words. */
export function shown(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  if (typeof value === 'string') return value || '(empty)';
  if (typeof value === 'number') return String(value);
  const entry = value as { title?: unknown; text?: unknown; enabled?: unknown };
  if (typeof entry.title === 'string' && typeof entry.text === 'string') {
    return `${entry.title}${entry.enabled === false ? ' (off)' : ''}: ${entry.text}`;
  }
  return JSON.stringify(value);
}
