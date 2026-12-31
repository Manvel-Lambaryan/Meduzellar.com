import {
  maxBlockCandidates,
  type BlockAnswer,
  type BlockingSource,
} from '../contracts/blocking.js';
import type { BlockQuery } from '../contracts/blocking.js';
import type { AccountId } from '../contracts/identity.js';
import type { MessengerStore } from './store.js';

/**
 * The authoritative answer to the shared blocking contract: `messenger.block`, the only block
 * store. Every row counts, in either direction. Whether rows made before Option C keep
 * counting outside Messenger is the owner's pending decision; nothing is migrated here, so
 * changing it means changing only this query.
 */
export class MessengerBlockingSource implements BlockingSource {
  constructor(
    private readonly store: Pick<MessengerStore, 'read'>,
    private readonly identity: { activeAccounts(ids: readonly string[]): Promise<Set<string>> },
    private readonly now: () => number = Date.now,
  ) {}

  async blockStates({ viewer, candidates }: BlockQuery, signal: AbortSignal): Promise<BlockAnswer> {
    if (candidates.length > maxBlockCandidates) return { kind: 'unavailable' };
    const observedAt = this.now();
    const ids = [...candidates];
    const [active, read] = await Promise.all([
      this.identity.activeAccounts([viewer, ...ids]),
      this.read(viewer, ids),
    ]);
    if (signal.aborted || !active.has(viewer)) return { kind: 'unavailable' };
    const blocked = new Set(read.blocked);
    return {
      kind: 'answer',
      viewer,
      observedAt,
      revision: read.revision,
      // An account that is not ACTIVE (or does not exist) is never reported as not blocked.
      results: ids.map((id) => ({
        accountId: id,
        state: blocked.has(id) ? 'blocked' : active.has(id) ? 'not-blocked' : 'unknown',
      })),
    };
  }

  async currentRevision(viewer: AccountId): Promise<string> {
    return (await this.read(viewer, [])).revision;
  }

  /** One statement, so the blocks and the revision come from the same snapshot. */
  private async read(viewer: string, ids: string[]) {
    const [row] = await this.store.read(
      (client) =>
        client.$queryRaw<Array<{ revision: bigint; blocked: string[] }>>`
        SELECT COALESCE((SELECT r.revision FROM messenger.block_revision r
                          WHERE r.account_id = ${viewer}::uuid), 0)::bigint AS revision,
               ARRAY(
                 SELECT CASE WHEN b.blocker_account_id = ${viewer}::uuid
                             THEN b.blocked_account_id ELSE b.blocker_account_id END::text
                   FROM messenger.block b
                  WHERE (b.blocker_account_id = ${viewer}::uuid
                         AND b.blocked_account_id = ANY(${ids}::uuid[]))
                     OR (b.blocked_account_id = ${viewer}::uuid
                         AND b.blocker_account_id = ANY(${ids}::uuid[]))
               ) AS blocked`,
    );
    if (!row) throw new Error('Block read returned nothing');
    return { revision: `${viewer}:${row.revision}`, blocked: row.blocked };
  }
}
