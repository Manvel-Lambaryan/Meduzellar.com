'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { AuthorByline, useCards } from '../_people/author';
import { sharedMediaUrl } from './api';
import { postStore, watchPosts } from './post-store';
import styles from './sharing.module.css';

/** A post inside a message: always what this viewer may see now, never a stored copy. */
export function SharedPostCard({ postId }: { postId: string }) {
  const subscribe = useCallback(
    (listener: () => void) => postStore.subscribe(postId, listener),
    [postId],
  );
  const post = useSyncExternalStore(
    subscribe,
    () => postStore.get(postId),
    () => postStore.get(postId),
  );
  useEffect(watchPosts, []);
  const cards = useCards(
    post.state === 'available' && post.author.kind === 'person' ? [post.author.id] : [],
  );
  const [broken, setBroken] = useState(false);

  if (post.state === 'loading')
    return (
      <div className={styles.card} data-testid="shared-post" data-state="loading" aria-busy="true">
        Loading post…
      </div>
    );
  if (post.state === 'unavailable')
    return (
      <div className={styles.card} data-testid="shared-post" data-state="unavailable">
        This post isn’t available.
      </div>
    );
  if (post.state === 'error')
    return (
      <div className={styles.card} data-testid="shared-post" data-state="error">
        Couldn’t load this post.{' '}
        <button type="button" className={styles.link} onClick={() => postStore.retry(postId)}>
          Try again
        </button>
      </div>
    );
  return (
    <div className={styles.card} data-testid="shared-post" data-state="available">
      <AuthorByline author={post.author} card={cards.get(post.author.id)} />
      {post.excerpt ? (
        <p className={styles.excerpt}>
          {post.excerpt}
          {post.truncated ? '…' : ''}
        </p>
      ) : null}
      {post.pollQuestion ? <p className={styles.poll}>Poll: {post.pollQuestion}</p> : null}
      {post.media && !broken ? (
        <figure className={styles.media}>
          {/* The authorized media route decides again for every request. */}
          <img
            src={sharedMediaUrl(post.id, post.media)}
            alt={post.media.kind === 'video' ? 'Video preview' : 'Post picture'}
            onError={() => setBroken(true)}
          />
        </figure>
      ) : null}
      {post.media ? (
        <p className={styles.note}>
          {post.media.kind === 'video' ? 'Video' : 'Photo'}
          {post.media.count > 1 ? ` · ${post.media.count} items` : ''}
        </p>
      ) : null}
      <p className={styles.footer}>
        <Link className={styles.link} href={`/network#${post.id}`}>
          Open post
        </Link>
        {post.edited ? <span className={styles.note}>Edited</span> : null}
      </p>
    </div>
  );
}
