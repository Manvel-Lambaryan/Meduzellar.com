'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { api, type AccountStatus } from '../../(auth)/api';
import { useTheme } from '../../../components/theme/theme';
import { Dialog, Tabs } from '../../../components/shell/ui';
import { network, posts, mustPerson, projectById } from '../../../demo/network';
import { me } from '../../../demo/people';
import { NetworkFrame } from './frame';
import { Composer } from './_feed/composer';
import { ServerFeed } from './_feed/server-feed';
import { ProtectedPost } from './_feed/protected-post';
import { PostCard, Rail } from './_feed/cards';
import { day, type Reaction } from './_feed/rules';
import {
  streams,
  historyFor,
  inStream,
  initialQuery,
  select,
  type Query,
  type Stream,
  type Signals,
} from './_feed/streams';
import s from './_feed/feed.module.css';

const tabs = ['For You', 'Following', 'Projects'] as const;
const types = ['Update', 'Project', 'Repository', 'Article', 'Poll', 'Achievement', 'Repost'];
function freshViews() {
  const connection = (
    navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }
  ).connection;
  const limit = connection?.saveData || connection?.effectiveType?.includes('2g') ? 5 : 10;
  const view = () => ({ query: initialQuery(), input: '', limit, scroll: 0 });
  return { Recommended: view(), Latest: view(), Following: view(), Projects: view() };
}
type Snapshot = {
  stream: Stream;
  mode: 'Recommended' | 'Latest';
  views: ReturnType<typeof freshViews>;
  at: number;
};
function restore(key: string, now: number) {
  const fallback: Snapshot = {
    stream: 'Recommended',
    mode: 'Recommended',
    views: freshViews(),
    at: now,
  };
  if (location.hash) return fallback;
  try {
    const parsed: Snapshot = JSON.parse(sessionStorage.getItem(key) ?? 'null');
    if (
      !parsed ||
      !streams.includes(parsed.stream) ||
      !['Recommended', 'Latest'].includes(parsed.mode) ||
      !(now >= parsed.at && now - parsed.at < 1800000)
    )
      return fallback;
    for (const name of streams) {
      const v = parsed.views[name];
      if (
        !Number.isFinite(v.scroll) ||
        v.scroll < 0 ||
        typeof v.input !== 'string' ||
        v.input.length > 200 ||
        !Number.isInteger(v.limit) ||
        v.limit < 1 ||
        v.limit > 100
      )
        return fallback;
      for (const field of Object.keys(initialQuery()) as (keyof Query)[]) {
        const value = v.query[field];
        if (
          Array.isArray(initialQuery()[field])
            ? !(Array.isArray(value) && value.every((x) => typeof x === 'string'))
            : typeof value !== 'string'
        )
          return fallback;
      }
    }
    return parsed;
  } catch {
    return fallback;
  }
}
const distinct = (values: string[]) => Array.from(new Set(values));
function samples(now: number) {
  return posts.map((post) => {
    const person = mustPerson(post.author),
      project = post.project ? projectById(post.project) : undefined;
    return {
      post,
      id: post.id,
      author: person.id,
      office: false,
      name: person.name,
      username: person.id,
      title: project?.name ?? '',
      text: post.text,
      topic: distinct([...(post.tags ?? []), ...(project?.topics ?? []), ...person.tags]),
      skills: person.tags,
      technology: project ? [project.language] : [],
      project: post.project,
      owner: project?.owner,
      created: now - parseInt(post.when, 10) * (post.when.endsWith('h') ? day / 24 : day),
      likes: post.likes,
      comments: post.comments.length,
      types: [project ? 'Project' : 'Update'],
      format: project ? 'Combined' : 'Text only',
      language: 'English',
    };
  });
}
function Workspace({ storage }: { storage: string }) {
  const state = network.use();
  const [server, setServer] = useState(false);
  useEffect(() => {
    try {
      setServer(sessionStorage.getItem(storage + ':server-mode') === '1');
    } catch {
      /* The server view remains available in this mount. */
    }
  }, [storage]);
  function openServer(value: boolean) {
    setServer(value);
    try {
      sessionStorage.setItem(storage + ':server-mode', value ? '1' : '0');
    } catch {
      /* The mode remains available in this mount. */
    }
  }
  const [now] = useState(Date.now);
  const [entries] = useState(() => samples(now));
  const key = storage + ':views';
  const [initial] = useState(() => restore(key, now));
  const [mode, setMode] = useState(initial.mode);
  const [stream, setStream] = useState<Stream>(initial.stream);
  const [views, setViews] = useState(initial.views);
  const current = views[stream],
    { input, query } = current;
  const [choices, setChoices] = useState<Record<string, Reaction | undefined>>({});
  const [history, setHistory] = useState<ReturnType<typeof historyFor>>([]);
  const [remember, setRemember] = useState(() => {
    try {
      return sessionStorage.getItem(storage + ':history-disabled') !== '1';
    } catch {
      return false;
    }
  });
  function rememberSearches(value: boolean) {
    setRemember(value);
    setHistory([]);
    try {
      sessionStorage.setItem(storage + ':history-disabled', value ? '0' : '1');
      if (!value) sessionStorage.removeItem(key);
    } catch {
      /* The in-memory preference still applies. */
    }
  }
  const [prefs, setPrefs] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [weights, setWeights] = useState<Record<string, number>>({});
  const [hidden, setHidden] = useState<string[]>([]);
  const [undo, setUndo] = useState<{
    weights: typeof weights;
    hidden: string[];
    label: string;
  } | null>(null);
  const [actions, setActions] = useState<Signals['actions']>([]);
  const scroll = useRef<number | null>(current.scroll || null);
  const position = useRef(current.scroll);
  const latest = useRef({ views, mode, stream, remember });
  useEffect(() => {
    latest.current = { views, mode, stream, remember };
  }, [views, mode, stream, remember]);
  useEffect(() => {
    const track = () => {
      if (!document.hidden) position.current = window.scrollY;
    };
    function persist() {
      const { views, mode, stream, remember } = latest.current;
      try {
        if (!remember) {
          sessionStorage.removeItem(key);
          return;
        }
        sessionStorage.setItem(
          key,
          JSON.stringify({
            views: { ...views, [stream]: { ...views[stream], scroll: position.current } },
            mode,
            stream,
            at: Date.now(),
          }),
        );
      } catch {
        /* Optional position recovery. Navigation remains usable. */
      }
    }
    window.addEventListener('scroll', track, { passive: true });
    window.addEventListener('pagehide', persist);
    return () => {
      window.removeEventListener('scroll', track);
      window.removeEventListener('pagehide', persist);
      persist();
    };
  }, [key]);
  const signals: Signals = {
    me: me.id,
    following: state.following,
    connected: state.connections,
    skills: me.tags,
    interests: [],
    hidden,
    weights,
    actions,
  };
  const source = entries.filter((e) => inStream(e, stream, signals));
  const topics = distinct(source.flatMap((e) => e.topic));
  const ranked = select(source, stream, query, signals, now);
  const change = (patch: Partial<Query>) =>
    setViews((prev) => ({
      ...prev,
      [stream]: {
        ...prev[stream],
        limit: freshViews()[stream].limit,
        query: { ...prev[stream].query, ...patch },
      },
    }));
  const search = (value: string) =>
    setViews((prev) => ({ ...prev, [stream]: { ...prev[stream], input: value } }));
  function switchView(next: Stream) {
    if (next === stream) return;
    const y = window.scrollY;
    scroll.current = views[next].scroll;
    position.current = scroll.current;
    setViews((prev) => ({ ...prev, [stream]: { ...prev[stream], scroll: y } }));
    setStream(next);
  }
  useEffect(() => {
    if (scroll.current !== null) {
      window.scrollTo(0, scroll.current);
      scroll.current = null;
    }
  }, [stream]);
  useEffect(() => {
    const hash = location.hash.slice(1);
    if (posts.some((p) => p.id === hash)) document.getElementById(hash)?.scrollIntoView();
  }, []);
  useEffect(() => {
    const timer = setTimeout(
      () =>
        setViews((prev) => ({
          ...prev,
          [stream]: {
            ...prev[stream],
            limit: prev[stream].query.q === input ? prev[stream].limit : freshViews()[stream].limit,
            query: { ...prev[stream].query, q: input },
          },
        })),
      300,
    );
    return () => clearTimeout(timer);
  }, [stream, input]);
  useEffect(() => {
    if (undo) {
      const timer = setTimeout(() => setUndo(null), 15000);
      return () => clearTimeout(timer);
    }
  }, [undo]);
  const dropdown = (
    key: 'author' | 'people' | 'range' | 'topic' | 'technology' | 'language' | 'sort',
    label: string,
    options: string[],
  ) => (
    <label>
      {label}
      <select value={query[key]} onChange={(e) => change({ [key]: e.target.value })}>
        <option value="">{key === 'sort' ? (query.q ? 'Most relevant' : 'Default') : 'All'}</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {key === 'author' ? mustPerson(o).name : key === 'range' && Number(o) ? o + ' days' : o}
          </option>
        ))}
      </select>
    </label>
  );
  const multiple = (key: 'types' | 'format', label: string, options: string[]) => (
    <details>
      <summary>
        {label} ({query[key].length})
      </summary>
      {options.map((o) => (
        <label key={o}>
          <input
            type="checkbox"
            checked={query[key].includes(o)}
            onChange={(e) =>
              change({
                [key]: e.target.checked ? [...query[key], o] : query[key].filter((v) => v !== o),
              })
            }
          />
          {o}
        </label>
      ))}
    </details>
  );
  const reset = () => {
    search('');
    change(initialQuery());
  };
  if (server) {
    return (
      <div className={s.serverLayout}>
        <div className={s.center}>
          <button onClick={() => openServer(false)}>Open Network preview</button>
          <Composer storage={storage} />
          <ProtectedPost />
          <ServerFeed resumeKey={storage + ':server-position'} />
        </div>
      </div>
    );
  }
  return (
    <div className={s.layout}>
      <button
        className={s.collapse}
        aria-controls="feed-controls"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        Search &amp; feed controls
      </button>
      <aside
        className={s.controls}
        id="feed-controls"
        data-expanded={expanded}
        aria-label="Feed controls"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (remember) setHistory(historyFor(history, Date.now(), input));
          }}
        >
          <input
            type="search"
            aria-label="Search this feed"
            placeholder="Search this feed"
            maxLength={200}
            list="feed-suggestions"
            value={input}
            onChange={(e) => search(e.target.value)}
          />
          <datalist id="feed-suggestions">
            {input.trim().length >= 2 &&
              input === query.q &&
              distinct([...topics, ...source.flatMap((e) => [e.name, e.title, ...e.technology])])
                .filter((t) => t.toLowerCase().includes(input.trim().toLowerCase()))
                .slice(0, 8)
                .map((t) => <option key={t}>{t}</option>)}
          </datalist>
        </form>
        <details>
          <summary>Filters &amp; sorting</summary>
          {multiple('types', 'Post type', types)}
          {dropdown('people', 'Posted by', ['People', 'Offices'])}
          {dropdown('author', 'Author', distinct(source.map((e) => e.author)))}
          {dropdown('range', 'Date', ['today', '7', '30', '365', 'custom'])}
          {query.range === 'custom' && (
            <>
              <label>
                From
                <input
                  type="date"
                  value={query.from}
                  max={query.to}
                  onChange={(e) => change({ from: e.target.value })}
                />
              </label>
              <label>
                To
                <input
                  type="date"
                  min={query.from}
                  value={query.to}
                  onChange={(e) => change({ to: e.target.value })}
                />
              </label>
            </>
          )}
          {multiple('format', 'Format', ['Text only', 'Images', 'Videos', 'Combined'])}
          {dropdown('topic', 'Topic', topics)}
          {dropdown('technology', 'Technology', distinct(source.flatMap((e) => e.technology)))}
          {dropdown('language', 'Language', distinct(source.map((e) => e.language)))}
          {dropdown('sort', 'Sort by', [
            'Most relevant',
            'Latest',
            'Most reactions',
            'Most discussed',
          ])}
          <button onClick={reset}>Reset filters</button>
        </details>
        <details>
          <summary>Recent searches</summary>
          <label>
            <input
              type="checkbox"
              checked={remember}
              onChange={(e) => {
                rememberSearches(e.target.checked);
              }}
            />
            Remember this session
          </label>
          {history.map((h) => (
            <div className={s.row} key={h.text}>
              <button onClick={() => search(h.text)}>{h.text}</button>
              <button
                aria-label={'Forget ' + h.text}
                onClick={() => setHistory(history.filter((item) => item !== h))}
              >
                ×
              </button>
            </div>
          ))}
          {!!history.length && <button onClick={() => setHistory([])}>Clear all</button>}
        </details>
        <button onClick={() => setPrefs(true)}>Feed preferences</button>
        <div className={s.shortcuts}>
          <Link href="/network/connections">
            Invitations ({state.requests.length}) &amp; people
          </Link>
          <Link href="/network/discover">Discover projects</Link>
        </div>
      </aside>
      <div className={s.center}>
        <div className={s.row}>
          <p className={s.note}>Network preview · Sample posts and interactions.</p>
          <button onClick={() => openServer(true)}>Open server Feed</button>
        </div>
        <Composer storage={storage} />
        <ProtectedPost />
        <Tabs
          label="Feed"
          tabs={tabs}
          value={stream === 'Following' || stream === 'Projects' ? stream : 'For You'}
          onChange={(v) => switchView(v === 'For You' ? mode : v)}
        />
        <div className={s.meta}>
          {stream === mode && (
            <select
              aria-label="For You order"
              value={mode}
              onChange={(e) => {
                const v = e.target.value === 'Latest' ? 'Latest' : 'Recommended';
                setMode(v);
                switchView(v);
              }}
            >
              <option>Recommended</option>
              <option>Latest</option>
            </select>
          )}
          <small role="status">{input !== query.q ? 'Searching…' : ranked.length + ' posts'}</small>
          {JSON.stringify(query) !== JSON.stringify(initialQuery()) && (
            <button onClick={reset}>Reset filters</button>
          )}
        </div>
        {undo && (
          <div role="status" className={s.row}>
            {undo.label}
            <button
              onClick={() => {
                setWeights(undo.weights);
                setHidden(undo.hidden);
                setUndo(null);
              }}
            >
              Undo
            </button>
          </div>
        )}
        {!ranked.length && (
          <section className={s.card}>
            <h2>
              {source.length
                ? 'No matching posts'
                : stream === 'Following'
                  ? 'Follow accounts to see their posts'
                  : stream === 'Projects'
                    ? 'Follow projects to see updates'
                    : 'No posts to show'}
            </h2>
            {source.length ? (
              <button onClick={reset}>Reset filters</button>
            ) : (
              <Link href="/network/discover">Discover people and projects</Link>
            )}
            {hidden.length > 0 && (
              <button
                onClick={() => {
                  setHidden([]);
                  setUndo(null);
                }}
              >
                Show hidden posts
              </button>
            )}
          </section>
        )}
        {ranked.slice(0, current.limit).map(({ item, reasons }) => (
          <PostCard
            key={item.id}
            post={item.post}
            why={reasons}
            storage={storage}
            topic={(topic) => {
              search('');
              change({ topic });
            }}
            preferences={() => setPrefs(true)}
            choices={choices}
            choose={(id, next) => {
              setChoices({ ...choices, [id]: next });
              if (next && item.topic[0])
                setActions([
                  ...actions.slice(-99),
                  { at: Date.now(), topic: item.topic[0], kind: 'react' },
                ]);
            }}
            feedback={(label) => {
              setUndo({ weights, hidden, label });
              if (label === 'Hide post' || label === 'Not interested')
                setHidden([...hidden, item.id]);
              if (label !== 'Hide post')
                setWeights({
                  ...weights,
                  ...Object.fromEntries(item.topic.map((t) => [t, label === 'Show more' ? 1 : -1])),
                });
            }}
          />
        ))}
        {ranked.length > 0 && ranked.length <= current.limit && <small>End of feed</small>}
        {ranked.length > current.limit && (
          <button
            onClick={() =>
              setViews({
                ...views,
                [stream]: { ...current, limit: current.limit + freshViews()[stream].limit },
              })
            }
          >
            Load more
          </button>
        )}
      </div>
      <Rail />
      <Dialog
        className={s.sheet}
        title="Feed preferences"
        open={prefs}
        onClose={() => setPrefs(false)}
      >
        <div className={s.stack}>
          <h3>How Feed works</h3>
          <p>
            Recommended balances recent posts, connections, follows, skills, reactions and new
            authors. Latest is chronological. Search and followed streams ignore preference scores.
            Reset keeps follows, reactions and hidden posts.
          </p>
          {distinct([...entries.flatMap((e) => e.topic), ...types]).map((t) => (
            <label key={t}>
              {t}
              <select
                value={weights[t] ?? 0}
                onChange={(e) => {
                  setUndo(null);
                  setWeights({ ...weights, [t]: Number(e.target.value) });
                }}
              >
                <option value={1}>See more</option>
                <option value={0}>Default</option>
                <option value={-1}>See less</option>
              </select>
            </label>
          ))}
          <button
            onClick={() => {
              setWeights({});
              setActions([]);
              setUndo(null);
            }}
          >
            Reset preferences
          </button>
        </div>
      </Dialog>
    </div>
  );
}

export function NetworkFeed() {
  const { theme } = useTheme();
  const [account, setAccount] = useState<string | null>(null);
  const [attempt, retry] = useState(0);
  const [checking, setChecking] = useState(true);
  const [failure, setFailure] = useState('');
  const workspace = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (failure)
      workspace.current
        ?.querySelectorAll<HTMLDialogElement>('dialog[open]')
        .forEach((dialog) => dialog.close());
  }, [failure]);
  useEffect(() => {
    let version = 0;
    function verify() {
      const request = ++version;
      setChecking(true);
      if (document.hidden) return;
      function unavailable() {
        if (request !== version) return;
        setFailure(
          navigator.onLine
            ? 'Unable to verify your account.'
            : 'Offline. Reconnect to verify access.',
        );
        setChecking(false);
      }
      if (!navigator.onLine) {
        unavailable();
        return;
      }
      void api<AccountStatus>('account')
        .then((r) => {
          if (request !== version) return;
          if (!r.ok && r.status !== 401 && r.status !== 403) {
            unavailable();
            return;
          }
          const id =
            r.ok && r.data.state === 'ACTIVE' && r.data.requirements?.length === 0
              ? r.data.accountId
              : '';
          setAccount(id);
          setChecking(false);
          setFailure(id ? '' : 'An active account is required.');
        })
        .catch(unavailable);
    }
    verify();
    const events = ['online', 'offline', 'focus', 'pageshow'];
    events.forEach((event) => window.addEventListener(event, verify));
    document.addEventListener('visibilitychange', verify);
    return () => {
      version++;
      events.forEach((event) => window.removeEventListener(event, verify));
      document.removeEventListener('visibilitychange', verify);
    };
  }, [attempt]);
  return (
    <NetworkFrame tab="feed" title="Network" chips mascot className={s.root}>
      <div className={s.surface} data-mode={theme}>
        {checking ? (
          <div role="status" className={s.loading}>
            Checking Feed access…
          </div>
        ) : failure ? (
          <div role="alert">
            {failure} <button onClick={() => retry(attempt + 1)}>Retry</button>
          </div>
        ) : null}
        {account && (
          <div
            ref={workspace}
            className={checking || failure ? s.locked : undefined}
            inert={checking || !!failure}
          >
            <Workspace
              key={account}
              storage={'mdz-feed:v1:' + encodeURIComponent(account) + ':personal'}
            />
          </div>
        )}
      </div>
    </NetworkFrame>
  );
}
