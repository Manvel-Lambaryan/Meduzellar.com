'use client';
import { useEffect, useRef, useState } from 'react';
import { feedApi, type CompletedPoll, type TextPost } from './api';
import s from './feed.module.css';
import { AuthorByline, useCards } from '../_people/author';
import { ShareButton } from '../_sharing/share-button';

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
type Thread = { id: string; text: string; author?: TextPost['author'] }[];
type State =
  | { kind: 'none' | 'checking' | 'unavailable' | 'poll-checking' | 'poll-unavailable' }
  | {
      kind: 'ready';
      post: TextPost;
      external: boolean;
      thread: Thread;
      poll: CompletedPoll | null;
      missing: boolean;
      navigate: boolean;
    };

export function ProtectedPost() {
  const [state, setState] = useState<State>({ kind: 'none' });
  const [copied, setCopied] = useState(false);
  const [highlight, setHighlight] = useState(false);
  const target = useRef<HTMLElement>(null);
  const close = useRef<() => void>(() => {});
  const cards = useCards(
    state.kind === 'ready'
      ? [state.post.author, ...state.thread.flatMap((comment) => comment.author ?? [])]
          .filter((author) => author.kind === 'person')
          .map((author) => author.id)
      : [],
  );
  useEffect(() => {
    let position: { x: number; y: number; focus: HTMLElement | null } | undefined;
    let pending: AbortController | undefined;
    let navigationPending = false;
    function verify(navigate: boolean) {
      pending?.abort();
      setCopied(false);
      setHighlight(false);
      const id = location.hash.slice(1).toLowerCase();
      const params = new URLSearchParams(location.search);
      const comments = params.getAll('comment');
      const polls = params.getAll('poll');
      const wantsPoll = polls.length > 0;
      const unavailable = () => setState({ kind: wantsPoll ? 'poll-unavailable' : 'unavailable' });
      const comment = comments.length === 1 ? comments[0]?.toLowerCase() : undefined;
      if (
        !uuid.test(id) ||
        (wantsPoll && (polls.length !== 1 || polls[0] !== 'results' || comments.length))
      ) {
        position = undefined;
        navigationPending = false;
        if (wantsPoll || comments.length) unavailable();
        else setState({ kind: 'none' });
        return;
      }
      if (navigate) navigationPending = true;
      if (navigate)
        position ??= {
          x: window.scrollX,
          y: window.scrollY,
          focus: document.activeElement instanceof HTMLElement ? document.activeElement : null,
        };
      setState({ kind: wantsPoll ? 'poll-checking' : 'checking' });
      if (document.hidden) return;
      if (!navigator.onLine) {
        unavailable();
        return;
      }
      pending = new AbortController();
      const { signal } = pending;
      void (async () => {
        let post = await feedApi.get(id);
        if (signal.aborted) return;
        if (!post.ok) {
          unavailable();
          return;
        }
        let permissions = await feedApi.permissions(id, signal);
        if (signal.aborted) return;
        if (!permissions.ok) {
          unavailable();
          return;
        }
        const poll = wantsPoll ? await feedApi.pollResults(id, signal) : null;
        if (signal.aborted) return;
        if (poll && (!poll.ok || !poll.data.closed || poll.data.voters === null)) {
          unavailable();
          return;
        }
        const context =
          comment && uuid.test(comment)
            ? await feedApi.notificationThread(id, comment, signal)
            : null;
        if (signal.aborted) return;
        if (context && !context.ok && [0, 401, 403].includes(context.status)) {
          unavailable();
          return;
        }
        if (context && !context.ok) {
          post = await feedApi.get(id);
          if (signal.aborted) return;
          if (!post.ok) {
            unavailable();
            return;
          }
          permissions = await feedApi.permissions(id, signal);
          if (signal.aborted) return;
          if (!permissions.ok) {
            unavailable();
            return;
          }
        }
        const thread =
          context?.ok && context.data.items.at(-1)?.id === comment ? context.data.items : [];
        setState({
          kind: 'ready',
          post: post.data,
          external: permissions.data.external,
          thread,
          poll: poll?.ok ? poll.data : null,
          missing: comments.length > 0 && thread.length === 0,
          navigate: navigationPending,
        });
        navigationPending = false;
      })().catch(() => {
        if (!signal.aborted) unavailable();
      });
    }
    function dismiss() {
      pending?.abort();
      navigationPending = false;
      const url = new URL(location.href);
      url.hash = '';
      url.searchParams.delete('comment');
      url.searchParams.delete('poll');
      history.replaceState(history.state, '', url);
      setState({ kind: 'none' });
      setHighlight(false);
      position?.focus?.focus({ preventScroll: true });
      if (position) window.scrollTo(position.x, position.y);
      position = undefined;
    }
    close.current = dismiss;
    const navigate = () => verify(true);
    const repeat = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
      if (
        link instanceof HTMLAnchorElement &&
        link.href === location.href &&
        (link.target === '' || link.target === '_self') &&
        uuid.test(location.hash.slice(1))
      )
        navigate();
    };
    const refresh = () => verify(false);
    const resume = (event: PageTransitionEvent) => {
      // Mount already verifies fresh navigation. A restored page may have stale state.
      if (event.persisted) refresh();
    };
    const navigation = ['hashchange', 'popstate'] as const;
    const lifecycle = ['focus', 'online', 'offline'] as const;
    navigation.forEach((event) => window.addEventListener(event, navigate));
    lifecycle.forEach((event) => window.addEventListener(event, refresh));
    window.addEventListener('pageshow', resume);
    document.addEventListener('visibilitychange', refresh);
    document.addEventListener('click', repeat);
    navigate();
    return () => {
      pending?.abort();
      navigation.forEach((event) => window.removeEventListener(event, navigate));
      lifecycle.forEach((event) => window.removeEventListener(event, refresh));
      window.removeEventListener('pageshow', resume);
      document.removeEventListener('visibilitychange', refresh);
      document.removeEventListener('click', repeat);
    };
  }, []);
  useEffect(() => {
    if (state.kind !== 'ready' || !state.navigate) return;
    const node = target.current;
    if (!node) return;
    node.focus({ preventScroll: true });
    node.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    setHighlight(true);
    const timer = window.setTimeout(() => setHighlight(false), 3000);
    return () => window.clearTimeout(timer);
  }, [state]);
  if (state.kind === 'none') return null;
  if (state.kind !== 'ready')
    return (
      <p className={s.card} role="status">
        {state.kind === 'checking'
          ? 'Checking post access…'
          : state.kind === 'poll-checking'
            ? 'Checking poll results…'
            : state.kind === 'poll-unavailable'
              ? 'Poll results unavailable.'
              : 'Post unavailable.'}
      </p>
    );
  const postTarget = !state.thread.length && !state.poll;
  return (
    <article
      className={postTarget ? s.card + ' ' + s.notificationTarget : s.card}
      aria-label="Linked Feed post"
      tabIndex={-1}
      ref={postTarget ? target : undefined}
      data-target-highlight={highlight && postTarget ? '' : undefined}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          close.current();
        }
      }}
    >
      <AuthorByline author={state.post.author} card={cards.get(state.post.author.id)} />
      <p className={s.body}>{state.post.text}</p>
      {state.post.linked?.map((link, index) => (
        <p key={index}>{link.available ? link.title : 'Attachment unavailable.'}</p>
      ))}
      {state.post.kind === 'thoughts' && (
        <p className={s.body}>{state.post.original?.text ?? 'Original post unavailable.'}</p>
      )}
      {state.poll && (
        <section
          aria-label="Poll results"
          className={s.stack + ' ' + s.notificationTarget}
          ref={(node) => {
            target.current = node;
          }}
          tabIndex={-1}
          data-target-highlight={highlight ? '' : undefined}
        >
          <h2>{state.poll.question}</h2>
          <p className={s.note}>
            Poll ended · {state.poll.voters} {state.poll.voters === 1 ? 'voter' : 'voters'}
          </p>
          <ul className={s.stack}>
            {state.poll.options.map((option) => (
              <li key={option.position} className={s.row}>
                <span>{option.label}</span>
                <span>
                  {option.percent}% · {option.votes} {option.votes === 1 ? 'vote' : 'votes'}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {state.missing && <p role="status">Discussion target unavailable.</p>}
      {!!state.thread.length && (
        <ol className={s.stack} aria-label="Linked discussion">
          {state.thread.map((comment, index) => {
            const selected = index === state.thread.length - 1;
            return (
              <li
                key={comment.id}
                ref={
                  selected
                    ? (node) => {
                        target.current = node;
                      }
                    : undefined
                }
                className={selected ? s.notificationTarget : undefined}
                tabIndex={selected ? -1 : undefined}
                aria-label={selected ? 'Linked comment' : undefined}
                data-target-highlight={selected && highlight ? '' : undefined}
              >
                {comment.author && (
                  <AuthorByline author={comment.author} card={cards.get(comment.author.id)} />
                )}
                <p className={s.body}>{comment.text}</p>
              </li>
            );
          })}
        </ol>
      )}
      {state.external && (
        <button
          type="button"
          onClick={() => {
            const url = new URL('/network', location.origin);
            url.hash = state.post.id;
            const comment = state.thread.at(-1);
            if (comment) url.searchParams.set('comment', comment.id);
            if (state.poll) url.searchParams.set('poll', 'results');
            void navigator.clipboard
              .writeText(url.href)
              .then(() => setCopied(true))
              .catch(() => setCopied(false));
          }}
        >
          Copy public link
        </button>
      )}
      {copied && <span role="status">Link copied</span>}
      {state.post.visibility !== 'Only Me' && <ShareButton postId={state.post.id} />}
    </article>
  );
}
