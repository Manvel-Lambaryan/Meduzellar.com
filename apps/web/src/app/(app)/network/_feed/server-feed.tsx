'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import {
  discoveryApi,
  type DiscoveryFilters,
  type DiscoveryPost,
  type DiscoveryView,
  type DiscoveryControl,
} from './api';
import {
  emptyDelivery,
  feedIsIdle,
  pageLimit,
  retainPage,
  suggestionDelay,
  type Delivery,
} from './delivery-state';
import { TranslatedText, type TranslationClient, type TranslationScope } from './translated-text';
import s from './feed.module.css';
import { AuthorByline, useCards } from '../_people/author';
import { ShareButton } from '../_sharing/share-button';

const names = {
  recommended: 'Recommended',
  latest: 'Latest',
  following: 'Following',
  projects: 'Projects',
} as const;
const views = Object.keys(names) as DiscoveryView[];
const types = [
  'text',
  'media',
  'project',
  'repository',
  'article',
  'poll',
  'achievement',
  'thoughts',
];
const defaultFilters = (view: DiscoveryView): DiscoveryFilters => ({
  view,
  query: '',
  sort: 'relevant',
  types: [],
  authors: [],
  authorKinds: [],
  formats: [],
  topics: [],
  technologies: [],
  languages: [],
});
type ReadingPosition = { id?: string; offset: number; y: number };
type ViewState = {
  filters: DiscoveryFilters;
  posts: DiscoveryPost[];
  cursor: string | null;
  delivery: Delivery<DiscoveryPost>;
  asOf: string;
  pending: number;
  scroll: ReadingPosition;
  error: string;
  freshForMs: number;
  capped: boolean;
};
const empty = (view: DiscoveryView): ViewState => ({
  filters: defaultFilters(view),
  posts: [],
  cursor: null,
  delivery: emptyDelivery(),
  asOf: '',
  pending: 0,
  scroll: { offset: 0, y: 0 },
  error: '',
  freshForMs: 60000,
  capped: false,
});
const viewKeys = ['recommended', 'latest', 'following', 'projects'] as const;
function localDate(date: Date, exclusiveEnd: boolean) {
  if (exclusiveEnd) date.setDate(date.getDate() - 1);
  const pad = (part: number) => String(part).padStart(2, '0');
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
}

type Bookmark = {
  at: number;
  position: ReadingPosition;
  via: string | null;
  filters: DiscoveryFilters;
};
function pageError(status: number) {
  if (status === 401) return 'Sign in again to view Feed.';
  if (status === 403) return 'You do not have permission to view this Feed.';
  if (status === 409) return 'Feed position or access changed. Refresh to continue.';
  if (status === 503) return 'Feed is temporarily unavailable.';
  return 'Could not load this page.';
}
type FeedTranslation = {
  client: TranslationClient;
  targetLanguage: string;
  // The approved shared integration must explicitly authorize each resource.
  accessFor(post: DiscoveryPost): TranslationScope | undefined;
};

export function ServerFeed({
  resumeKey,
  translation,
}: { resumeKey?: string; translation?: FeedTranslation } = {}) {
  const [translationEpoch, invalidateTranslation] = useState(0);
  const [view, setView] = useState<DiscoveryView>('recommended');
  const [states, setStates] = useState(
    () =>
      Object.fromEntries(viewKeys.map((view) => [view, empty(view)])) as Record<
        DiscoveryView,
        ViewState
      >,
  );
  const current = states[view];
  const cards = useCards(
    current.posts.filter((post) => post.author.kind === 'person').map((post) => post.author.id),
  );
  const translationRef = useRef(translation);
  useEffect(() => {
    translationRef.current = translation;
  }, [translation]);
  const [refreshing, setRefreshing] = useState(false);
  const [accessStatus, setAccessStatus] = useState<'checking' | 'idle' | 'offline'>('checking');
  const [busy, setBusy] = useState(false),
    [locked, setLocked] = useState(false);
  const [typed, setTyped] = useState('');
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [authorQuery, setAuthorQuery] = useState('');
  const [authors, setAuthors] = useState<{ id: string; name: string }[]>([]);
  const [authorLabels, setAuthorLabels] = useState<Record<string, string>>({});
  const [filterInputs, setFilterInputs] = useState({ topics: '', technologies: '' });
  const [settings, setSettings] = useState<Awaited<
    ReturnType<typeof discoveryApi.settings>
  > | null>(null);
  const [undo, setUndo] = useState<string | null>(null),
    [notice, setNotice] = useState('');
  const [settingSubject, setSettingSubject] = useState('');
  const [settingKind, setSettingKind] = useState<'topic' | 'type'>('topic');
  const [settingWeight, setSettingWeight] = useState<-1 | 0 | 1>(1);
  const last = useRef({ view, current });
  const active = useRef(0),
    typing = useRef(0),
    activity = useRef(Date.now()),
    idle = useRef(false),
    feedbackPending = useRef(false),
    touchOrigin = useRef<{ x: number; y: number; consumed: boolean } | null>(null),
    running = useRef<number | null>(null);
  const marker = useRef<HTMLDivElement>(null);
  const hiddenBookmark = useRef<{
    request: string;
    id: string;
    view: DiscoveryView;
    via: string | null;
    index: number;
  } | null>(null);
  const restore = useRef<ReadingPosition | null>(null);
  const feedRoot = useRef<HTMLDivElement>(null);
  const attempted = useRef<string | null>(null);
  const failed = useRef<{
    filters: DiscoveryFilters;
    direction: 'first' | 'next' | 'previous';
  } | null>(null);
  const allowSettings = useRef(0);
  useEffect(() => {
    last.current = { view, current };
  }, [view, current]);
  useEffect(
    () => () => {
      active.current++;
      typing.current++;
      allowSettings.current++;
    },
    [],
  );
  function patch(key: DiscoveryView, transform: (state: ViewState) => ViewState) {
    setStates((all) => ({ ...all, [key]: transform(all[key]) }));
  }
  function capturePosition(): ReadingPosition {
    const cards = Array.from(
      feedRoot.current?.querySelectorAll<HTMLElement>('[data-feed-post]') ?? [],
    );
    const card = cards.find((element) => element.getBoundingClientRect().bottom > 0);
    return {
      ...(card?.dataset.feedPost ? { id: card.dataset.feedPost } : {}),
      offset: card?.getBoundingClientRect().top ?? 0,
      y: window.scrollY,
    };
  }
  function restorePosition(position: ReadingPosition, request: number) {
    requestAnimationFrame(() => {
      if (request !== active.current) return;
      const card = position.id
        ? feedRoot.current?.querySelector<HTMLElement>(
            '[data-feed-post="' + CSS.escape(position.id) + '"]',
          )
        : null;
      const y = card
        ? window.scrollY + card.getBoundingClientRect().top - position.offset
        : position.y;
      window.scrollTo(0, Math.max(0, y));
    });
  }
  async function load(
    filters: DiscoveryFilters,
    direction: 'first' | 'next' | 'previous' = 'first',
    anchor?: string,
    bookmarkCursor?: string,
  ) {
    if (feedbackPending.current) return;
    if (!navigator.onLine) {
      setAccessStatus('offline');
      setLocked(true);
      return;
    }
    const key = filters.view,
      existing = last.current.current;
    if (direction !== 'first' && (running.current !== null || feedbackPending.current)) return;
    const earlier = existing.delivery.earlier.at(-1);
    const via =
      direction === 'next'
        ? existing.cursor
        : direction === 'previous'
          ? earlier?.via
          : (bookmarkCursor ?? null);
    if ((direction === 'next' && !via) || (direction === 'previous' && !earlier)) return;
    if (translationRef.current && direction === 'first')
      invalidateTranslation((epoch) => epoch + 1);
    const request = ++active.current;
    running.current = request;
    setRefreshing(false);
    setBusy(true);
    const position = direction === 'first' ? restore.current : capturePosition();
    patch(key, (x) => ({ ...x, error: '' }));
    const connection = (
      navigator as Navigator & { connection?: { effectiveType?: string; saveData?: boolean } }
    ).connection;
    const result = await discoveryApi.page(
      filters,
      via ?? undefined,
      !!(connection?.saveData || connection?.effectiveType?.includes('2g')),
      anchor,
    );
    if (request !== active.current) return;
    running.current = null;
    setBusy(false);
    if (!result.ok) {
      failed.current = { filters, direction };
      if (result.status === 409 && bookmarkCursor) {
        await load(filters, 'first', anchor);
        return;
      }
      if (result.status === 409 && direction !== 'first') {
        if (position) restore.current = position;
        setLocked(true);
        await revalidate(key, existing, true, true);
        return;
      }
      const clear = [401, 403, 409, 503].includes(result.status) || !navigator.onLine;
      if (clear) setLocked(true);
      patch(key, (x) => ({
        ...x,
        ...(clear ? { posts: [], delivery: emptyDelivery(), asOf: '', cursor: null } : {}),
        error: pageError(result.status),
      }));
      return;
    }
    setLocked(false);
    failed.current = null;
    attempted.current = null;
    patch(key, (x) => {
      const delivery = retainPage(
        x.delivery,
        {
          via: result.data.pageCursor ?? via ?? null,
          after: result.data.cursor,
          items: result.data.items,
        },
        direction,
      );
      return {
        ...x,
        filters,
        delivery,
        posts: delivery.pages.flatMap((p) => p.items),
        cursor: delivery.pages.at(-1)?.after ?? null,
        asOf: result.data.asOf,
        pending: direction === 'first' ? 0 : x.pending,
        capped: direction === 'first' ? false : x.capped,
        freshForMs: result.data.freshForMs,
        error: '',
      };
    });
    restore.current = null;
    if (position) restorePosition(position, request);
  }
  async function revalidate(key: DiscoveryView, state: ViewState, hide = false, recover = false) {
    if (hide) {
      if (!restore.current) restore.current = capturePosition();
      active.current++;
      running.current = null;
      setBusy(false);
      setRefreshing(false);
      setAccessStatus(navigator.onLine ? 'checking' : 'offline');
      setLocked(true);
    }
    if (
      document.hidden ||
      !navigator.onLine ||
      running.current !== null ||
      feedbackPending.current
    ) {
      if (!navigator.onLine) {
        setAccessStatus('offline');
        setLocked(true);
      }
      return;
    }
    if (feedIsIdle(activity.current, Date.now()) && !idle.current) {
      restore.current ??= capturePosition();
      idle.current = true;
      setAccessStatus('idle');
      setLocked(true);
      setStates(
        (all) =>
          Object.fromEntries(
            views.map((view): [DiscoveryView, ViewState] => [
              view,
              {
                ...all[view],
                posts: [],
                delivery: emptyDelivery(),
                asOf: '',
                cursor: null,
                pending: 0,
              },
            ]),
          ) as Record<DiscoveryView, ViewState>,
      );
      await load(state.filters, 'first', restore.current?.id);
      return;
    }
    if (!state.asOf) {
      await load(state.filters, 'first', restore.current?.id);
      return;
    }
    const request = ++active.current;
    running.current = request;
    setRefreshing(true);
    const result = await discoveryApi.refresh(
      state.filters,
      state.asOf,
      state.posts.map((p) => p.id),
    );
    if (request !== active.current) return;
    running.current = null;
    setRefreshing(false);
    if (!result.ok) {
      failed.current = { filters: state.filters, direction: 'first' };
      patch(key, (x) => ({
        ...x,
        posts: [],
        delivery: emptyDelivery(),
        cursor: null,
        asOf: '',
        error: pageError(result.status),
      }));
      setLocked(true);
      return;
    }
    // Keep translation state for stable eligible cards. Locking, failed checks
    // and eligibility changes still remove cards through the existing paths.
    const eligible = new Set(result.data.eligible);
    patch(key, (x) => ({
      ...x,
      posts: x.posts.filter((p) => eligible.has(p.id)),
      delivery: {
        ...x.delivery,
        pages: x.delivery.pages.map((p) => ({
          ...p,
          items: p.items.filter((item) => eligible.has(item.id)),
        })),
      },
      pending: result.data.pending,
      capped: result.data.capped,
      error: '',
    }));
    failed.current = null;
    setLocked(false);
    if (recover) {
      const target = restore.current?.id;
      const fallback = result.data.eligible[0];
      setNotice('Feed continuation refreshed.');
      await load(state.filters, 'first', target && eligible.has(target) ? target : fallback);
      return;
    }
    if (restore.current) {
      const position = restore.current;
      restore.current = null;
      restorePosition(position, request);
    }
  }
  useEffect(() => {
    const check = () => {
      const { view, current } = last.current;
      setAuthorQuery('');
      setAuthors([]);
      setAuthorLabels({});
      void revalidate(view, current, true);
    };
    const interact = () => {
      activity.current = Date.now();
      idle.current = false;
    };
    const interactions = ['wheel', 'pointerdown', 'keydown', 'touchmove'] as const;
    interactions.forEach((event) => window.addEventListener(event, interact, { passive: true }));
    const events = ['focus', 'pageshow', 'online', 'offline'] as const;
    events.forEach((event) => window.addEventListener(event, check));
    document.addEventListener('visibilitychange', check);
    const ticker = window.setInterval(() => {
      const { view, current } = last.current;
      void revalidate(view, current);
    }, 60000);
    let saved: Bookmark | undefined;
    if (resumeKey) {
      try {
        const raw = sessionStorage.getItem(resumeKey);
        const value: Bookmark | undefined = raw ? JSON.parse(raw) : undefined;
        if (value && viewKeys.includes(value.filters.view) && value.position.id) saved = value;
      } catch {
        /* Invalid or unavailable browser storage starts a fresh view. */
      }
    }
    if (saved) {
      restore.current = saved.position;
      setView(saved.filters.view);
      setTyped(saved.filters.query);
      patch(saved.filters.view, (state) => ({ ...state, filters: saved.filters }));
      void load(
        saved.filters,
        'first',
        saved.position.id,
        !feedIsIdle(saved.at, Date.now()) ? (saved.via ?? undefined) : undefined,
      );
    } else void load(defaultFilters('recommended'));
    let bookmarkTimer: ReturnType<typeof setTimeout> | undefined;
    const savePosition = () => {
      if (!resumeKey || !feedRoot.current) return;
      const position = capturePosition(),
        { current } = last.current;
      const via =
        current.delivery.pages.find((p) => p.items.some((item) => item.id === position.id))?.via ??
        null;
      if (!position.id) return;
      try {
        const value: Bookmark = { at: activity.current, position, via, filters: current.filters };
        sessionStorage.setItem(resumeKey, JSON.stringify(value));
      } catch {
        /* Reading state still works without browser storage. */
      }
    };
    const scheduleBookmark = () => {
      if (bookmarkTimer) clearTimeout(bookmarkTimer);
      bookmarkTimer = setTimeout(savePosition, 150);
    };
    window.addEventListener('scroll', scheduleBookmark, { passive: true });
    window.addEventListener('pagehide', savePosition);
    feedRoot.current?.addEventListener('click', savePosition, true);
    const root = feedRoot.current;
    const revision = ++allowSettings.current;
    void discoveryApi.settings().then((r) => {
      if (allowSettings.current === revision) setSettings(r);
    });
    return () => {
      events.forEach((event) => window.removeEventListener(event, check));
      interactions.forEach((event) => window.removeEventListener(event, interact));
      document.removeEventListener('visibilitychange', check);
      window.clearInterval(ticker);
      window.removeEventListener('scroll', scheduleBookmark);
      window.removeEventListener('pagehide', savePosition);
      root?.removeEventListener('click', savePosition, true);
      if (bookmarkTimer) clearTimeout(bookmarkTimer);
    };
  }, []);
  useEffect(() => {
    const request = ++typing.current;
    const q = typed.trim();
    if (q.length < 2) {
      setSuggestions([]);
      return;
    }
    const timer = setTimeout(
      () =>
        void discoveryApi.suggestions({ ...last.current.current.filters, query: q }).then((r) => {
          if (request === typing.current) setSuggestions(r.ok ? r.data.items : []);
        }),
      suggestionDelay,
    );
    return () => {
      typing.current++;
      clearTimeout(timer);
    };
  }, [typed, view, current.filters]);
  useEffect(() => {
    const root = feedRoot.current;
    if (!root) return;
    const onMove = (event: TouchEvent) => {
      const start = touchOrigin.current,
        point = event.touches[0];
      if (!start || !point || !event.cancelable || window.scrollY > 1) return;
      const dx = Math.abs(point.clientX - start.x),
        dy = point.clientY - start.y;
      if (event.touches.length !== 1 || dx > 28 || dy < -10) {
        touchOrigin.current = null;
      } else if (dy > 12 && dy > dx * 2) {
        event.preventDefault();
        start.consumed = true;
      }
    };
    root.addEventListener('touchmove', onMove, { passive: false });
    return () => root.removeEventListener('touchmove', onMove);
  }, []);
  useEffect(() => {
    const query = authorQuery.trim();
    setAuthors([]);
    if (query.length < 2) return;
    let canceled = false;
    const timer = setTimeout(() => {
      const { filters } = last.current.current;
      void discoveryApi.suggestions({ ...filters, authors: [], query }).then((r) => {
        if (!canceled && r.ok) setAuthors(r.data.authors ?? []);
      });
    }, suggestionDelay);
    return () => {
      canceled = true;
      clearTimeout(timer);
    };
  }, [authorQuery, view, current.filters]);
  useEffect(() => {
    const target = marker.current;
    if (!target || locked || busy || !current.cursor || typeof IntersectionObserver === 'undefined')
      return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (
          entry?.isIntersecting &&
          running.current === null &&
          !feedbackPending.current &&
          attempted.current !== current.cursor
        ) {
          attempted.current = current.cursor;
          void load(current.filters, 'next');
        }
      },
      { rootMargin: '240px' },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [view, current.cursor, current.posts.length, busy, locked]);
  useEffect(() => {
    if (!undo) return;
    const timer = setTimeout(() => setUndo(null), 15000);
    return () => clearTimeout(timer);
  }, [undo]);
  function switchTo(next: DiscoveryView) {
    if (next === view) {
      if (window.scrollY > 0) window.scrollTo(0, 0);
      else void load(current.filters);
      return;
    }
    const position = capturePosition();
    patch(view, (x) => ({ ...x, scroll: position }));
    active.current++;
    typing.current++;
    running.current = null;
    attempted.current = null;
    setBusy(false);
    setRefreshing(false);
    setLocked(true);
    setSuggestions([]);
    setAuthorQuery('');
    setFilterInputs({ topics: '', technologies: '' });
    setView(next);
    setTyped(states[next].filters.query);
    const nextState = states[next];
    last.current = { view: next, current: nextState };
    restore.current = nextState.scroll;
    if (nextState.asOf) void revalidate(next, nextState);
    else void load(nextState.filters);
  }
  function apply(next: DiscoveryFilters) {
    patch(view, (x) => ({
      ...x,
      filters: next,
      posts: [],
      delivery: emptyDelivery(),
      asOf: '',
      cursor: null,
      pending: 0,
    }));
    void load(next);
  }
  async function control(command: DiscoveryControl) {
    const selected = view;
    if (feedbackPending.current) return;
    const mutatesCards =
      command.action === 'undo' || (command.action === 'feedback' && command.kind === 'hide');
    if (mutatesCards) {
      feedbackPending.current = true;
      active.current++;
      running.current = null;
      setBusy(false);
      setRefreshing(false);
      attempted.current = null;
    }
    const response = await discoveryApi.controls(command);
    if (mutatesCards) feedbackPending.current = false;
    if (response.ok && command.action === 'feedback' && command.kind === 'hide') {
      const id = command.post;
      const resident = last.current.current.delivery.pages.find((p) =>
        p.items.some((item) => item.id === id),
      );
      if (resident)
        hiddenBookmark.current = {
          request: command.request,
          id,
          view: selected,
          via: resident.via,
          index: resident.items.findIndex((item) => item.id === id),
        };
      setStates(
        (all) =>
          Object.fromEntries(
            views.map((key): [DiscoveryView, ViewState] => {
              const state = all[key];
              return [
                key,
                {
                  ...state,
                  posts: state.posts.filter((p) => p.id !== id),
                  delivery: {
                    ...state.delivery,
                    pages: state.delivery.pages.map((p) => ({
                      ...p,
                      items: p.items.filter((item) => item.id !== id),
                    })),
                  },
                },
              ];
            }),
          ) as Record<DiscoveryView, ViewState>,
      );
    }
    if (last.current.view !== selected) {
      const target = last.current.current;
      if (mutatesCards && !target.asOf) void load(target.filters);
      return;
    }
    if (!response.ok) {
      setNotice('Could not apply the change.');
      if ([401, 403].includes(response.status))
        void revalidate(selected, last.current.current, true);
      return;
    }
    if ('preferences' in response.data)
      setSettings(response as Awaited<ReturnType<typeof discoveryApi.settings>>);
    if ('undo' in response.data && response.data.undo && response.data.request)
      setUndo(response.data.request);
    if (command.action === 'undo') {
      setUndo(null);
      setNotice('Feedback undone.');
      const saved = hiddenBookmark.current;
      hiddenBookmark.current = null;
      if (saved?.request === command.request && saved.view === selected && saved.via) {
        const revision = active.current;
        const previous = await discoveryApi.page(last.current.current.filters, saved.via);
        if (previous.ok && revision === active.current && last.current.view === selected) {
          const post = previous.data.items.find((item) => item.id === saved.id);
          if (post)
            patch(selected, (state) => {
              if (
                state.posts.length >= pageLimit ||
                state.posts.some((item) => item.id === post.id)
              )
                return state;
              const pages = state.delivery.pages.map((p) =>
                p.via !== saved.via
                  ? p
                  : {
                      ...p,
                      items: [
                        ...p.items.slice(0, saved.index),
                        post,
                        ...p.items.slice(saved.index),
                      ],
                    },
              );
              return {
                ...state,
                delivery: { ...state.delivery, pages },
                posts: pages.flatMap((p) => p.items),
              };
            });
        }
      }
    }
    if (command.action === 'feedback') {
      setNotice(
        command.kind === 'hide'
          ? 'Post hidden.'
          : 'Preference recorded. Refresh to see the updated ranking.',
      );
    }
  }
  function goToBeginning() {
    restore.current = null;
    window.scrollTo(0, 0);
    void load(current.filters);
  }
  const filters = current.filters;
  const update = (patch: Partial<DiscoveryFilters>) => apply({ ...filters, ...patch });
  const selectMultiple = (
    label: string,
    values: string[],
    key: 'types' | 'authorKinds' | 'formats',
  ) => (
    <details>
      <summary>
        {label} ({filters[key].length})
      </summary>
      {values.map((value) => (
        <label key={value}>
          <input
            type="checkbox"
            checked={filters[key].includes(value)}
            onChange={(e) =>
              update({
                [key]: e.target.checked
                  ? [...filters[key], value]
                  : filters[key].filter((x) => x !== value),
              })
            }
          />
          {value}
        </label>
      ))}
    </details>
  );
  return (
    <div
      className={s.center}
      ref={feedRoot}
      aria-label="Server Feed"
      onWheel={(event) => {
        if (
          event.deltaY >= 0 ||
          locked ||
          running.current !== null ||
          !current.delivery.earlier.length
        )
          return;
        const first = feedRoot.current?.querySelector('[data-feed-post]');
        if (first && first.getBoundingClientRect().top >= -120) void load(filters, 'previous');
      }}
      onTouchStart={(event) => {
        const touch = event.touches[0];
        touchOrigin.current =
          touch &&
          event.touches.length === 1 &&
          window.scrollY <= 1 &&
          !(
            event.target instanceof Element &&
            event.target.closest('button,input,textarea,video,a,[role="slider"]')
          )
            ? { x: touch.clientX, y: touch.clientY, consumed: false }
            : null;
      }}
      onTouchCancel={() => {
        touchOrigin.current = null;
      }}
      onTouchEnd={(event) => {
        const start = touchOrigin.current,
          touch = event.changedTouches[0];
        touchOrigin.current = null;
        if (
          start &&
          touch &&
          !running.current &&
          !feedbackPending.current &&
          !locked &&
          window.scrollY <= 1 &&
          start.consumed &&
          touch.clientY - start.y > 80 &&
          Math.abs(touch.clientX - start.x) < 35
        )
          void load(filters);
      }}
    >
      <button
        disabled={busy || locked}
        onClick={() => {
          if (running.current === null) {
            if (window.scrollY > 0) void revalidate(view, current);
            else void load(filters);
          }
        }}
      >
        Refresh Feed
      </button>
      <nav className={s.row} aria-label="Server Feed views">
        {views.map((v) => (
          <button key={v} aria-pressed={view === v} onClick={() => switchTo(v)}>
            {names[v]}
          </button>
        ))}
      </nav>
      <form
        className={s.row}
        onSubmit={(event) => {
          event.preventDefault();
          const query = typed.trim();
          setSuggestions([]);
          typing.current++;
          apply({ ...filters, query });
          if (query) void control({ action: 'search', term: query });
        }}
      >
        <input
          aria-label="Search server Feed"
          maxLength={200}
          value={typed}
          onChange={(event) => {
            typing.current++;
            setSuggestions([]);
            setTyped(event.target.value);
          }}
        />
        <button>Search</button>
      </form>
      {!!suggestions.length && (
        <div className={s.row} aria-label="Topic suggestions">
          {suggestions.map((topic) => (
            <button
              key={topic}
              onClick={() => {
                setTyped('#' + topic);
                setSuggestions([]);
                typing.current++;
                apply({ ...filters, query: '#' + topic });
                void control({ action: 'search', term: '#' + topic });
              }}
            >
              #{topic}
            </button>
          ))}
        </div>
      )}
      <details>
        <summary>Filters and sorting</summary>
        {selectMultiple('Post type', types, 'types')}
        {selectMultiple('Author type', ['person', 'office'], 'authorKinds')}
        {selectMultiple('Media', ['text', 'image', 'video', 'combined'], 'formats')}
        <details>
          <summary>Authors ({filters.authors.length})</summary>
          <label>
            Find eligible authors by name
            <input
              value={authorQuery}
              maxLength={100}
              onChange={(event) => setAuthorQuery(event.target.value)}
            />
          </label>
          {authors.map(({ id, name }) => (
            <button
              key={id}
              disabled={filters.authors.includes(id) || filters.authors.length >= 20}
              onClick={() => {
                setAuthorLabels((labels) => ({ ...labels, [id]: name }));
                update({ authors: [...filters.authors, id] });
              }}
            >
              Add {name}
            </button>
          ))}
          {authorQuery.trim().length >= 2 && !authors.length && <p>No eligible author matches.</p>}
          {filters.authors.map((id, index) => (
            <button
              key={id}
              onClick={() => update({ authors: filters.authors.filter((value) => value !== id) })}
            >
              Remove {authorLabels[id] ?? 'author ' + (index + 1)}
            </button>
          ))}
        </details>
        {(['topics', 'technologies'] as const).map((key) => (
          <details key={key}>
            <summary>
              {key === 'topics' ? 'Topics' : 'Technologies'} ({filters[key].length})
            </summary>
            <div className={s.row}>
              <input
                aria-label={key === 'topics' ? 'Topic to add' : 'Technology to add'}
                maxLength={100}
                value={filterInputs[key]}
                onChange={(event) => setFilterInputs((x) => ({ ...x, [key]: event.target.value }))}
              />
              <button
                disabled={!filterInputs[key].trim() || filters[key].length >= 12}
                onClick={() => {
                  const field = filterInputs[key]
                    .trim()
                    .replace(key === 'topics' ? /^#/ : /^$/, '');
                  if (field && !filters[key].includes(field))
                    update({ [key]: [...filters[key], field] });
                  setFilterInputs((x) => ({ ...x, [key]: '' }));
                }}
              >
                {key === 'topics' ? 'Add topic' : 'Add technology'}
              </button>
            </div>
            {filters[key].map((value) => (
              <button
                key={value}
                onClick={() => update({ [key]: filters[key].filter((item) => item !== value) })}
              >
                Remove {value}
              </button>
            ))}
          </details>
        ))}
        <details>
          <summary>Languages ({filters.languages.length})</summary>
          {Object.entries({ hy: 'Armenian', en: 'English', ru: 'Russian' }).map(([code, name]) => (
            <label key={code}>
              <input
                type="checkbox"
                checked={filters.languages.includes(code)}
                onChange={(event) =>
                  update({
                    languages: event.target.checked
                      ? [...filters.languages, code]
                      : filters.languages.filter((x) => x !== code),
                  })
                }
              />
              {name}
            </label>
          ))}
        </details>
        <label>
          Date{' '}
          <select
            aria-label="Date range"
            key={view + filters.from}
            defaultValue=""
            onChange={(e) => {
              if (!e.target.value) {
                const { from, to, ...rest } = filters;
                void from;
                void to;
                apply(rest);
                return;
              }
              const date = new Date();
              if (e.target.value === 'today') date.setHours(0, 0, 0, 0);
              else date.setDate(date.getDate() - Number(e.target.value));
              const { to, ...rest } = filters;
              void to;
              apply({ ...rest, from: date.toISOString() });
            }}
          >
            <option value="">Any date</option>
            <option value="today">Today</option>
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="365">Last year</option>
          </select>
        </label>
        {(['from', 'to'] as const).map((k) => (
          <label key={view + k + filters[k]}>
            {k === 'from' ? 'From date' : 'Through date'}
            <input
              type="date"
              defaultValue={filters[k] ? localDate(new Date(filters[k]!), k === 'to') : ''}
              onChange={(e) => {
                if (!e.target.value) {
                  const next = { ...filters };
                  delete next[k];
                  apply(next);
                  return;
                }
                const d = new Date(e.target.value + 'T00:00:00');
                if (k === 'to') d.setDate(d.getDate() + 1);
                if (Number.isFinite(+d)) update({ [k]: d.toISOString() });
              }}
            />
          </label>
        ))}
        <label>
          Sort{' '}
          <select
            value={filters.sort}
            onChange={(e) => update({ sort: e.target.value as DiscoveryFilters['sort'] })}
          >
            <option value="relevant">Most relevant</option>
            <option value="latest">Latest</option>
            <option value="reactions">Most reactions</option>
            <option value="discussed">Most discussed</option>
          </select>
        </label>
        <button
          onClick={() => {
            setTyped('');
            setSuggestions([]);
            apply(defaultFilters(view));
          }}
        >
          Reset Filters
        </button>
      </details>
      <details>
        <summary>How Feed Works</summary>
        <p>
          Recommended uses lightweight rules for relevant and fresh content, with room for related
          topics and discovery. Latest uses publication time. Following and Projects use only
          eligible followed or owned content. Reset clears personal Feed preferences and learned
          signals.
        </p>
      </details>
      {settings?.ok && (
        <details>
          <summary>Manage Feed preferences and history</summary>
          <label>
            Preference category{' '}
            <select
              value={settingKind}
              onChange={(e) => setSettingKind(e.target.value as 'type' | 'topic')}
            >
              <option value="topic">Topic</option>
              <option value="type">Content type</option>
            </select>
          </label>
          {settingKind === 'topic' ? (
            <input
              maxLength={100}
              aria-label="Preference topic"
              value={settingSubject}
              onChange={(e) => setSettingSubject(e.target.value)}
            />
          ) : (
            <select
              aria-label="Preference content type"
              value={settingSubject}
              onChange={(e) => setSettingSubject(e.target.value)}
            >
              <option value="">Choose type</option>
              {types.map((type) => (
                <option key={type}>{type}</option>
              ))}
            </select>
          )}
          <select
            aria-label="Preference strength"
            value={settingWeight}
            onChange={(e) => setSettingWeight(Number(e.target.value) as -1 | 0 | 1)}
          >
            <option value="1">See More</option>
            <option value="0">Default</option>
            <option value="-1">See Less</option>
          </select>
          <button
            disabled={!settingSubject.trim()}
            onClick={() =>
              void control({
                action: 'preference',
                kind: settingKind,
                subject: settingSubject,
                weight: settingWeight,
              })
            }
          >
            Save preference
          </button>
          {settings.data.preferences.map((p) => (
            <p key={p.kind + p.subject}>
              {p.subject} · {p.weight > 0 ? 'See More' : 'See Less'}
            </p>
          ))}
          <button onClick={() => void control({ action: 'reset' })}>Reset Preferences</button>
          <label>
            <input
              type="checkbox"
              checked={settings.data.enabled}
              onChange={(e) => void control({ action: 'history', enabled: e.target.checked })}
            />
            Remember searches
          </label>
          {settings.data.history.map((h) => (
            <div className={s.row} key={h.term}>
              <button
                onClick={() => {
                  setTyped(h.term);
                  apply({ ...filters, query: h.term });
                }}
              >
                {h.term}
              </button>
              <button onClick={() => void control({ action: 'forget', term: h.term })}>
                Forget search
              </button>
            </div>
          ))}
          <button onClick={() => void control({ action: 'clear-history' })}>
            Clear search history
          </button>
        </details>
      )}
      <p role="status">
        {notice}
        {undo && (
          <button onClick={() => void control({ action: 'undo', request: undo })}>Undo</button>
        )}
      </p>
      {!locked && current.pending > 0 && (
        <button
          className={s.newPosts}
          onClick={() => {
            restore.current = null;
            window.scrollTo(0, 0);
            void load(filters);
          }}
        >
          ↑ {current.pending}
          {current.capped ? '+' : ''} New Posts
        </button>
      )}
      {current.error && (
        <div className={s.card} role="alert">
          {current.error}
          <button
            onClick={() => {
              const operation = failed.current;
              void load(operation?.filters ?? filters, operation?.direction ?? 'first');
            }}
          >
            Retry
          </button>
        </div>
      )}
      {locked && (!current.error || accessStatus === 'offline') && (
        <p role="status">
          {accessStatus === 'offline'
            ? 'You are offline. Reconnect to view posts.'
            : accessStatus === 'idle'
              ? 'Refreshing Feed after inactivity…'
              : 'Checking Feed access…'}
        </p>
      )}
      {!locked && refreshing && <p role="status">Refreshing Feed…</p>}
      {!locked && busy && !current.posts.length && (
        <div className={s.card} role="status">
          Loading Feed…
        </div>
      )}
      {!locked && (current.delivery.truncated || !!current.delivery.earlier.length) && (
        <button type="button" disabled={busy} onClick={goToBeginning}>
          Return to Feed beginning
        </button>
      )}
      {!locked && !!current.delivery.earlier.length && (
        <button disabled={busy} onClick={() => void load(filters, 'previous')}>
          Load previous posts
        </button>
      )}
      {!locked &&
        current.posts.map((p, i) => {
          const scope =
            p.state === 'active' && p.visibility === 'Public' && p.text.trim()
              ? translation?.accessFor(p)
              : undefined;
          return (
            <article className={s.card} key={p.id} data-feed-post={p.id}>
              {i === current.posts.length - 3 && <div ref={marker} />}
              <AuthorByline author={p.author} card={cards.get(p.author.id)} />
              <TranslatedText
                original={p.text}
                resource={{
                  module: 'network.feed',
                  type: 'post',
                  id: p.id,
                  field: 'text',
                  contentVersion: p.contentVersion,
                }}
                activation={
                  translation && scope
                    ? {
                        client: translation.client,
                        targetLanguage: translation.targetLanguage,
                        scope,
                      }
                    : undefined
                }
                lifecycle={view + ':' + translationEpoch}
                onAccessRejected={() => {
                  const latest = last.current;
                  void revalidate(latest.view, latest.current, true);
                }}
              />
              <Link href={'/network#' + p.id}>Open post</Link>
              {p.state === 'active' && p.visibility !== 'Only Me' && <ShareButton postId={p.id} />}
              {!!p.reasons.length && (
                <details>
                  <summary>Why am I seeing this post?</summary>
                  <ul>
                    {p.reasons.map((r) => (
                      <li key={r}>{r}</li>
                    ))}
                  </ul>
                </details>
              )}
              <div className={s.row}>
                {(['more', 'less', 'uninterested', 'hide'] as const).map((kind, i) => (
                  <button
                    key={kind}
                    onClick={() =>
                      void control({
                        action: 'feedback',
                        kind,
                        post: p.id,
                        request: crypto.randomUUID(),
                      })
                    }
                  >
                    {
                      [
                        'Show More Like This',
                        'Show Less Like This',
                        'Not Interested',
                        'Hide This Post',
                      ][i]
                    }
                  </button>
                ))}
              </div>
            </article>
          );
        })}
      {!locked && !busy && !current.posts.length && !current.error && (
        <div className={s.card}>
          {filters.query
            ? 'No matching posts.'
            : view === 'following'
              ? 'Follow people and projects to see their posts.'
              : view === 'projects'
                ? 'Follow eligible projects to see their updates.'
                : 'No eligible posts.'}{' '}
          <Link href="/network/discover">Discover people and projects</Link>
        </div>
      )}
      {!locked && !current.cursor && !!current.posts.length && !current.error && (
        <p role="status">End of Feed</p>
      )}
      {!locked && current.cursor && (
        <button disabled={busy} onClick={() => void load(filters, 'next')}>
          {busy ? 'Loading more…' : 'Load More'}
        </button>
      )}
    </div>
  );
}
