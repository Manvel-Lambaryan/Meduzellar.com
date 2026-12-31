/**
 * What a shared-post message stores, sealed like any message text: which post, and the
 * sender's own words. Nothing of the post itself (text, media, author, visibility) is copied;
 * each reader asks Feed for it with their own access every time it is shown.
 */
export type PostReference = { postId: string; text: string };

export const postContent = (reference: PostReference): string =>
  JSON.stringify({
    v: 1,
    ref: { module: 'network.feed', type: 'post', id: reference.postId },
    text: reference.text,
  });

/** Null for anything that is not a version this code understands. */
export function readPostContent(opened: string): PostReference | null {
  try {
    const value = JSON.parse(opened) as {
      v?: unknown;
      ref?: { module?: unknown; type?: unknown; id?: unknown };
      text?: unknown;
    };
    if (value.v !== 1 || value.ref?.module !== 'network.feed' || value.ref.type !== 'post')
      return null;
    if (typeof value.ref.id !== 'string' || typeof value.text !== 'string') return null;
    return { postId: value.ref.id, text: value.text };
  } catch {
    return null;
  }
}
