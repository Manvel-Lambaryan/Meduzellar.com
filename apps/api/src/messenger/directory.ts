/**
 * What another module may learn about people from Messenger, the owner of the public name,
 * blocks, restrictions and conversations (MA-DEC-027/034). Server-side only: a caller decides
 * what of it may leave. Never email, phone or account state.
 */
import { searchProfiles } from './people-search.js';
import type { MessengerStore } from './store.js';

export const maxDirectoryBatch = 100;

export type DirectoryEntry = {
  accountId: string;
  /** Null when the account has no public profile. */
  profile: { username: string; displayName: string; discoverable: boolean } | null;
  blockedByViewer: boolean;
  blocksViewer: boolean;
  sharesConversation: boolean;
  /** Whether the viewer could message this person, by Messenger's own rules, block included. */
  canMessage: boolean;
};

type Row = {
  account_id: string;
  username: string | null;
  display_name: string | null;
  discoverable: boolean | null;
  accepts_new: boolean;
  blocked_by_viewer: boolean;
  blocks_viewer: boolean;
  restricted: boolean;
  shares: boolean;
};

export class MessengerDirectory {
  constructor(private readonly store: Pick<MessengerStore, 'read'>) {}

  /** The same people search Messenger runs; the caller rate limits and drops inactive accounts. */
  async search(viewer: string, q: string, cursor?: string | undefined) {
    const found = await searchProfiles(this.store, viewer, { q, cursor });
    return { items: found.rows, nextCursor: found.nextCursor };
  }

  /** One statement for up to 100 people. */
  async people(viewer: string, ids: readonly string[]): Promise<Map<string, DirectoryEntry>> {
    const wanted = [...new Set(ids)];
    if (wanted.length > maxDirectoryBatch) throw new Error('Too many accounts');
    if (!wanted.length) return new Map();
    const rows = await this.store.read(
      (client) => client.$queryRaw<Row[]>`
        SELECT t.id::text AS account_id, p.username, p.display_name, p.discoverable,
               COALESCE(p.allow_new_chats <> 'NOBODY', false) AS accepts_new,
               EXISTS(SELECT 1 FROM messenger.block b
                       WHERE b.blocker_account_id = ${viewer}::uuid AND b.blocked_account_id = t.id)
                 AS blocked_by_viewer,
               EXISTS(SELECT 1 FROM messenger.block b
                       WHERE b.blocker_account_id = t.id AND b.blocked_account_id = ${viewer}::uuid)
                 AS blocks_viewer,
               EXISTS(SELECT 1 FROM messenger.restriction r
                       WHERE (r.restrictor_account_id = ${viewer}::uuid AND r.restricted_account_id = t.id)
                          OR (r.restrictor_account_id = t.id AND r.restricted_account_id = ${viewer}::uuid))
                 AS restricted,
               EXISTS(SELECT 1 FROM messenger.conversation c
                       WHERE c.pair_key = LEAST(t.id::text COLLATE "C", ${viewer}::text COLLATE "C")
                             || ':' || GREATEST(t.id::text COLLATE "C", ${viewer}::text COLLATE "C"))
                 AS shares
          FROM unnest(${wanted}::uuid[]) AS t(id)
          LEFT JOIN messenger.profile p ON p.account_id = t.id`,
    );
    return new Map(
      rows.map((row) => [
        row.account_id,
        {
          accountId: row.account_id,
          profile:
            row.username !== null && row.display_name !== null
              ? {
                  username: row.username,
                  displayName: row.display_name,
                  discoverable: row.discoverable ?? false,
                }
              : null,
          blockedByViewer: row.blocked_by_viewer,
          blocksViewer: row.blocks_viewer,
          sharesConversation: row.shares,
          canMessage:
            row.account_id !== viewer &&
            row.username !== null &&
            !row.blocked_by_viewer &&
            !row.blocks_viewer &&
            !row.restricted &&
            (row.shares || row.accepts_new),
        },
      ]),
    );
  }
}
