/**
 * A post as it may be shown inside somebody else's surface (a private message): a short
 * excerpt and at most one thumbnail, resolved for one viewer with that viewer's own access.
 * A post the viewer may not see and a post that no longer exists answer the same way.
 */
import { present } from './contracts.js';
import type { Posts } from './repository.js';

export const sharedPostBatch = 50;
export const sharedExcerptLength = 200;

export type SharedPost =
  | { id: string; state: 'unavailable' }
  | {
      id: string;
      state: 'available';
      author: { kind: string; id: string };
      kind: string;
      excerpt: string;
      truncated: boolean;
      edited: boolean;
      createdAt: string;
      version: number;
      /** The first picture or video, loaded through the usual authorized media route. */
      media: { kind: 'image' | 'video'; id: string; count: number } | null;
      pollQuestion: string | null;
    };

type MediaRow = { post_id: string; id: string; kind: 'image' | 'video'; count: number };

/** Two statements beyond reading the posts themselves, however many posts there are. */
export async function sharedPostViews(
  posts: Posts,
  rows: Awaited<ReturnType<Posts['read']>>,
  ids: readonly string[],
): Promise<SharedPost[]> {
  const shown = rows.filter((row) => row.state === 'active');
  const wanted = JSON.stringify(shown.map((row) => row.id));
  const [media, polls] = shown.length
    ? [
        await posts.sql.$queryRaw<MediaRow[]>`
          SELECT DISTINCT ON (i.post_id) i.post_id::text AS post_id, m.id::text AS id, i.kind,
                 count(*) OVER (PARTITION BY i.post_id)::int AS count
            FROM professional_network.feed_item i
            JOIN professional_network.feed_media m ON m.id::text = i.ref AND m.state = 'READY'
           WHERE i.kind IN ('image', 'video')
             AND i.post_id IN (SELECT value::uuid FROM jsonb_array_elements_text(${wanted}::jsonb))
           ORDER BY i.post_id, i.position`,
        await posts.sql.$queryRaw<{ post_id: string; question: string }[]>`
          SELECT post_id::text AS post_id, question FROM professional_network.feed_poll
           WHERE post_id IN (SELECT value::uuid FROM jsonb_array_elements_text(${wanted}::jsonb))`,
      ]
    : [[], []];
  const views = new Map(
    shown.map((row) => {
      const post = present(row);
      const letters = [...post.text];
      const first = media.find((item) => item.post_id === post.id);
      const view: SharedPost = {
        id: post.id,
        state: 'available',
        author: post.author,
        kind: post.kind,
        excerpt: letters.slice(0, sharedExcerptLength).join(''),
        truncated: letters.length > sharedExcerptLength,
        edited: post.contentVersion > 1,
        createdAt: post.createdAt,
        version: post.version,
        media: first ? { kind: first.kind, id: first.id, count: first.count } : null,
        pollQuestion: polls.find((poll) => poll.post_id === post.id)?.question ?? null,
      };
      return [post.id, view] as const;
    }),
  );
  return ids.map((id) => views.get(id) ?? { id, state: 'unavailable' });
}
