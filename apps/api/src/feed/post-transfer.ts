import { z } from 'zod';
import { create, edit, id, personal } from './contracts.js';
import type { Actor } from '../identity/actor.js';
import type { FeedRepository } from './repository.js';
import type { FeedService } from './service.js';
import { deny, recheckRequestActor } from './privacy.js';

export const transferInput = z.strictObject({
  transfer: id,
  parts: z.number().int().min(1).max(8),
  operation: z.enum(['publish', 'edit']),
  target: id,
  version: z.number().int().min(0),
});
const envelope = z.discriminatedUnion('operation', [
  z.strictObject({
    operation: z.literal('publish'),
    target: id,
    version: z.literal(0),
    payload: create,
  }),
  z.strictObject({
    operation: z.literal('edit'),
    target: id,
    version: z.number().int().positive(),
    payload: edit,
  }),
]);
export class PostTransfer {
  constructor(
    private readonly repo: Pick<FeedRepository, 'transaction'>,
    private readonly feed: Pick<FeedService, 'publishIn' | 'changeIn'>,
  ) {}
  async commit(actor: Actor, input: z.infer<typeof transferInput>) {
    const owner = personal(actor);
    return this.repo.transaction(async (posts) => {
      const { sql } = posts;
      await sql.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${owner + ':' + input.transfer},7))`;
      const parts = await sql.$queryRaw<{ part: number; body: string }[]>`
      SELECT part,body FROM professional_network.feed_draft_chunk WHERE owner_id=${owner}::uuid AND transfer_id=${input.transfer}::uuid
      AND created_at>clock_timestamp()-interval '1 hour' ORDER BY part`;
      if (parts.length !== input.parts || parts.some((p, i) => p.part !== i))
        deny('STATE_CONFLICT');
      let raw: unknown;
      try {
        raw = JSON.parse(parts.map((x) => x.body).join(''));
      } catch {
        deny('VALIDATION_FAILED');
      }
      const parsed = envelope.safeParse(raw);
      if (!parsed.success) deny('VALIDATION_FAILED');
      const e = parsed.data;
      if (
        e.operation !== input.operation ||
        e.target !== input.target ||
        e.version !== input.version
      )
        deny('STATE_CONFLICT');
      if (e.operation === 'publish' && (e.target !== e.payload.requestId || e.payload.office))
        deny();
      const result =
        e.operation === 'publish'
          ? await this.feed.publishIn(posts, owner, e.payload)
          : await this.feed.changeIn(posts, owner, e.target, e.version, {
              action: 'edit',
              ...e.payload,
            });
      await sql.$executeRaw`DELETE FROM professional_network.feed_draft_chunk WHERE owner_id=${owner}::uuid AND transfer_id=${input.transfer}::uuid`;
      await recheckRequestActor(actor);
      return result;
    });
  }
}
