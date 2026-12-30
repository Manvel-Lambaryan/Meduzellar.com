import { randomUUID } from 'node:crypto';
import type { Row } from './contracts.js';
import { deny } from './privacy.js';
import { ranking, type Reason } from './ranking.js';
import type { Sql } from './repository.js';

export type Edge = { id: string; at: string; score?: number };
export type Item = { id: string; reasons: Reason[] };
const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/;
const planCapacity = ranking.candidates * ranking.retrievalBatches;
const itemBytes = 19;
const reasons: Reason[] = [
  'Following',
  'Connection',
  'Interest',
  'Similar content',
  'Skills',
  'Followed project',
  'Discovery',
];
// UUID bytes plus three ordered reason bytes per item. No post content is stored.
export function packPlan(items: Item[]) {
  if (
    items.length > planCapacity ||
    items.some(
      (item) =>
        !uuid.test(item.id) ||
        item.reasons.length > 3 ||
        item.reasons.some((reason) => !reasons.includes(reason)),
    )
  )
    deny('STATE_CONFLICT');
  return Buffer.concat(
    items.map(({ id, reasons: why }) =>
      Buffer.from(
        id.replaceAll('-', '') +
          Array.from({ length: 3 }, (_, i) =>
            (why[i] ? reasons.indexOf(why[i]!) + 1 : 0).toString(16).padStart(2, '0'),
          ).join(''),
        'hex',
      ),
    ),
  ).toString('base64');
}
export function planItems(packed: string, offset: number, take: number) {
  if (
    typeof packed !== 'string' ||
    packed.length > Math.ceil((planCapacity * itemBytes) / 3) * 4 ||
    !Number.isSafeInteger(offset) ||
    offset < 0
  )
    deny('STATE_CONFLICT');
  const bytes = Buffer.from(packed, 'base64');
  if (
    bytes.toString('base64') !== packed ||
    bytes.length % itemBytes ||
    bytes.length > planCapacity * itemBytes ||
    offset > bytes.length / itemBytes
  )
    deny('STATE_CONFLICT');
  const page = bytes.subarray(offset * itemBytes, (offset + take) * itemBytes);
  const items: Item[] = [];
  for (let i = 0; i < page.length; i += itemBytes) {
    const id = page
      .subarray(i, i + 16)
      .toString('hex')
      .replace(/^(.{8})(.{4})(.{4})(.{4})(.+)$/, '$1-$2-$3-$4-$5');
    const tags = [...page.subarray(i + 16, i + itemBytes)];
    if (tags.some((part) => part > reasons.length)) deny('STATE_CONFLICT');
    items.push({ id, reasons: tags.filter(Boolean).map((part) => reasons[part - 1]!) });
  }
  return items;
}
export type CursorState = {
  at: number;
  edge?: Edge;
  plan?: string;
  packed?: string;
  position?: number;
  tail?: { author: string; topic: string }[];
  recent?: string[];
  picked?: number;
  exhausted?: boolean;
};
export function edge(row: Row, score?: number): Edge {
  return {
    id: row.id,
    at: row.created_at.toISOString(),
    ...(score !== undefined ? { score } : {}),
  };
}
export function before(point?: Edge) {
  return point ? { id: point.id, date: new Date(point.at) } : null;
}
export async function resume(
  sql: Sql,
  owner: string,
  key: string,
  token: string,
  now: number,
  renewPlan = false,
) {
  if (!uuid.test(token)) deny('VALIDATION_FAILED');
  const [row] = await sql.$queryRaw<
    { state: CursorState; usable: boolean; same: boolean; expires_at: Date }[]
  >`
    SELECT state,expires_at,expires_at>${new Date(now).toISOString()}::timestamptz AS usable, context=${key} AS same
    FROM professional_network.feed_cursor WHERE id=${token}::uuid AND owner_id=${owner}::uuid`;
  if (
    !row ||
    !row.same ||
    !row.usable ||
    !row.state ||
    typeof row.state.at !== 'number' ||
    !Number.isFinite(+new Date(row.state.at)) ||
    (row.state.plan !== undefined &&
      (typeof row.state.plan !== 'string' || !uuid.test(row.state.plan))) ||
    (renewPlan && (typeof row.state.packed !== 'string' || !row.state.packed)) ||
    (row.state.position !== undefined &&
      (!Number.isInteger(row.state.position) ||
        row.state.position < 0 ||
        row.state.position > ranking.candidates * ranking.retrievalBatches))
  )
    deny('STATE_CONFLICT');
  if (renewPlan && +row.expires_at - now <= ranking.ttl / 2) {
    const renewed = await sql.$executeRaw`UPDATE professional_network.feed_cursor
      SET expires_at=GREATEST(expires_at,${new Date(now + ranking.ttl).toISOString()}::timestamptz)
      WHERE id=${token}::uuid AND owner_id=${owner}::uuid AND context=${key} AND expires_at>${new Date(now).toISOString()}::timestamptz`;
    if (!renewed) deny('STATE_CONFLICT');
  }
  return row.state;
}
export async function checkpoint(
  sql: Sql,
  owner: string,
  key: string,
  state: CursorState,
  now: number,
  parent?: string,
) {
  const id = randomUUID(),
    expires = new Date(now + ranking.ttl).toISOString();
  // Reuse an unchanged checkpoint on retries. The parent is included only as a private
  // discriminator, and every opaque token remains owner- and context-bound.
  const body = JSON.stringify(parent ? { ...state, parent } : state);
  if (Buffer.byteLength(body) > 30_000) deny('STATE_CONFLICT');
  const [row] = await sql.$queryRaw<{ id: string }[]>`
    WITH expired AS (
      DELETE FROM professional_network.feed_cursor WHERE id IN (
        SELECT id FROM professional_network.feed_cursor WHERE expires_at<=${new Date(now).toISOString()}::timestamptz
        ORDER BY expires_at LIMIT 32 FOR UPDATE SKIP LOCKED
      )
    ), old AS (
      SELECT id FROM professional_network.feed_cursor
      WHERE ${parent ?? null}::text IS NOT NULL AND owner_id=${owner}::uuid AND context=${key}
        AND state=${body}::jsonb AND expires_at>${new Date(now).toISOString()}::timestamptz LIMIT 1
    ), saved AS (
      INSERT INTO professional_network.feed_cursor(id, owner_id, context, state, expires_at)
      SELECT ${id}::uuid,${owner}::uuid,${key},${body}::jsonb,${expires}::timestamptz
      WHERE NOT EXISTS(SELECT 1 FROM old) RETURNING id
    )
    SELECT id FROM old UNION ALL SELECT id FROM saved`;
  return row!.id;
}
