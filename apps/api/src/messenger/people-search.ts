/**
 * The one search for people by public name or username, used by Messenger's own search, the
 * recipient picker of a shared post and Network discovery. Only discoverable profiles; nobody
 * blocked in either direction, on any page. Callers still drop accounts that are not ACTIVE.
 */
import { likeLiteral } from './rules.js';
import type { MessengerStore } from './store.js';

export const searchPageSize = 20;

export type FoundPerson = { accountId: string; username: string; displayName: string };

export async function searchProfiles(
  store: Pick<MessengerStore, 'read'>,
  viewer: string,
  query: { q: string; cursor?: string | undefined; messageableOnly?: boolean | undefined },
): Promise<{ rows: FoundPerson[]; nextCursor: string | null }> {
  const { q } = query;
  const literal = likeLiteral(q);
  const messageableOnly = query.messageableOnly === true;
  const pageable = [...q].length >= 3;
  const [afterRank, afterUsername] =
    pageable && query.cursor
      ? [Number(query.cursor.slice(0, 1)) || 0, query.cursor.slice(2)]
      : [-1, ''];
  // ICU case mapping: under a `C` database locale plain lower() leaves Armenian and Cyrillic.
  const rows = await store.read(
    (client) =>
      client.$queryRaw<
        Array<{ account_id: string; username: string; display_name: string; rank: number }>
      >`
      SELECT s.account_id, s.username, s.display_name, s.rank
        FROM (
          SELECT p.account_id, p.username, p.display_name,
                 CASE
                   WHEN p.username = ${q} THEN 0
                   WHEN lower(p.display_name COLLATE "und-x-icu") = ${q} THEN 1
                   WHEN p.username LIKE ${literal + '%'} THEN 2
                   WHEN ' ' || translate(lower(p.display_name COLLATE "und-x-icu"), '-_.', '   ')
                        LIKE ${'% ' + literal + '%'} THEN 3
                   ELSE 4
                 END AS rank
            FROM messenger.profile p
           WHERE p.discoverable
             AND p.account_id <> ${viewer}::uuid
             AND (p.username LIKE ${'%' + literal + '%'}
                  OR lower(p.display_name COLLATE "und-x-icu") LIKE ${'%' + literal + '%'})
             AND NOT EXISTS (
               SELECT 1 FROM messenger.block b
                WHERE (b.blocker_account_id = ${viewer}::uuid AND b.blocked_account_id = p.account_id)
                   OR (b.blocker_account_id = p.account_id AND b.blocked_account_id = ${viewer}::uuid))
             AND (NOT ${messageableOnly} OR (
               NOT EXISTS (
                 SELECT 1 FROM messenger.restriction r
                  WHERE (r.restrictor_account_id = ${viewer}::uuid AND r.restricted_account_id = p.account_id)
                     OR (r.restrictor_account_id = p.account_id AND r.restricted_account_id = ${viewer}::uuid))
               AND (p.allow_new_chats <> 'NOBODY' OR EXISTS (
                 SELECT 1 FROM messenger.conversation c
                  WHERE c.pair_key = LEAST(p.account_id::text COLLATE "C", ${viewer}::text COLLATE "C")
                        || ':' || GREATEST(p.account_id::text COLLATE "C", ${viewer}::text COLLATE "C")))))
        ) s
       WHERE (s.rank, s.username) > (${afterRank}::int, ${afterUsername})
       ORDER BY s.rank, s.username
       LIMIT ${searchPageSize + 1}`,
  );
  const page = rows.slice(0, searchPageSize);
  const last = page.at(-1);
  return {
    rows: page.map((row) => ({
      accountId: row.account_id,
      username: row.username,
      displayName: row.display_name,
    })),
    nextCursor:
      pageable && rows.length > searchPageSize && last ? `${last.rank}:${last.username}` : null,
  };
}
