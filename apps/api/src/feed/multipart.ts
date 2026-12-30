import { deny } from './operations.js';

const mib = 1024 * 1024;
export const partSizes = [5 * mib, 8 * mib, 16 * mib] as const;
export type Plan = { partBytes: number; totalBytes: number };
export type Part = { number: number; bytes: number; sha256: string };
export type Ticket = {
  url: string;
  method: 'PUT';
  headers: Record<string, string>;
  expiresAt: string;
};
export interface MultipartStore {
  capabilities: {
    minPartBytes: number;
    maxPartBytes: number;
    maxParts: number;
    shortFinal: boolean;
  };
  // All operations scope their targets to the UUID and immutable plan. Adapters enforce short-lived
  // per-part tickets, checksum, size, replay/overwrite protection and a bounded operation timeout.
  // open/complete/abort must be idempotent and mutually exclusive. A completed object is immutable.
  open(asset: string, plan: Plan): Promise<void>;
  authorize(asset: string, part: Part): Promise<Ticket>;
  confirmed(asset: string): Promise<Part[]>;
  // Binds completion to these exact parts and publishes only the private asset/source object.
  complete(asset: string, parts: Part[]): Promise<void>;
  // Removes pending parts only. Never removes the assembled or published object.
  abort(asset: string): Promise<void>;
}
export function negotiate(
  bytes: number,
  caps: MultipartStore['capabilities'],
  preferred?: number,
): Plan {
  const options = preferred === undefined ? partSizes : partSizes.filter((p) => p === preferred);
  const partBytes = options.find(
    (p) =>
      p >= caps.minPartBytes &&
      p <= caps.maxPartBytes &&
      Math.ceil(bytes / p) <= caps.maxParts &&
      (caps.shortFinal || bytes % p === 0 || bytes % p >= caps.minPartBytes),
  );
  if (!partBytes) deny('DEPENDENCY_UNAVAILABLE');
  return { partBytes, totalBytes: bytes };
}
export function partLength(plan: Plan, number: number) {
  if (
    !Number.isInteger(number) ||
    number < 1 ||
    number > Math.ceil(plan.totalBytes / plan.partBytes)
  )
    deny('VALIDATION_FAILED');
  return Math.min(plan.partBytes, plan.totalBytes - (number - 1) * plan.partBytes);
}
export function confirmedParts(plan: Plan, parts: Part[]) {
  const seen = new Set<number>();
  let bytes = 0;
  for (const part of parts) {
    if (
      seen.has(part.number) ||
      part.bytes !== partLength(plan, part.number) ||
      !/^[a-f0-9]{64}$/.test(part.sha256)
    )
      deny('STATE_CONFLICT');
    seen.add(part.number);
    bytes += part.bytes;
  }
  return { bytes, parts: [...parts].sort((a, b) => a.number - b.number) };
}
