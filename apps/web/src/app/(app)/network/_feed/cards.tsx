import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { Avatar, MoreMenu, Dialog } from '../../../../components/shell/ui';
import { Icon } from '../../../../components/shell/icons';
import { me, people, type Person } from '../../../../demo/people';
import {
  answerRequest,
  network,
  toggleConnect,
  toggleFollow,
  toggleSaved,
  projects,
  mustPerson,
  savable,
  type Post,
} from '../../../../demo/network';
import { Body, Project } from './content';
import { reactions, commentError, type Reaction } from './rules';
import { reaction } from './rules';
import { readNotes, saveComment } from './drafts';
import s from './feed.module.css';

type State = ReturnType<typeof network.get>;
const fmt = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
const profile = (p: Person) => (p.id === me.id ? '/network/me' : '/network/profiles/' + p.id);
export function Relations({ p, state }: { p: Person; state: State }) {
  if (p.id === me.id) return null;
  const following = state.following.includes(p.id);
  return (
    <div className={s.row}>
      <button aria-pressed={following} onClick={() => toggleFollow(p.id)}>
        {following ? 'Following' : 'Follow'}
      </button>
      {state.connections.includes(p.id) ? (
        <small>Connected</small>
      ) : state.requests.includes(p.id) || state.sent.includes(p.id) ? (
        <Link href="/network/connections">Pending</Link>
      ) : (
        <button
          onClick={() => {
            if (!network.get().sent.includes(p.id)) toggleConnect(p.id);
          }}
        >
          Connect
        </button>
      )}
    </div>
  );
}
function useReveal(delay: number) {
  const [open, setOpen] = useState(false);
  const held = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  const clear = () => window.clearTimeout(timer.current);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const show = (value: boolean) => {
    clear();
    setOpen(value);
  };
  function schedule(value: boolean, ms: number) {
    clear();
    timer.current = window.setTimeout(() => show(value), ms);
  }
  return {
    open,
    show,
    events: {
      onPointerEnter: (e: React.PointerEvent) => {
        if (e.pointerType === 'mouse' && matchMedia('(hover:hover)').matches) schedule(true, delay);
      },
      onPointerLeave: (e: React.PointerEvent) => {
        if (e.pointerType === 'mouse' && !e.currentTarget.contains(document.activeElement))
          schedule(false, 150);
        else clear();
      },
      onPointerDown: (e: React.PointerEvent) => {
        held.current = false;
        if (e.pointerType === 'touch') {
          clear();
          timer.current = window.setTimeout(() => {
            held.current = true;
            show(true);
          }, 500);
        }
      },
      onPointerMove: (e: React.PointerEvent) => {
        if (e.pointerType === 'touch') clear();
      },
      onClickCapture: (e: React.MouseEvent) => {
        if (held.current && e.detail) {
          e.preventDefault();
          e.stopPropagation();
          held.current = false;
        }
      },
      onPointerUp: clear,
      onPointerCancel: clear,
      onBlur: (e: React.FocusEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget)) schedule(false, 150);
      },
      onKeyDown: (e: React.KeyboardEvent) => {
        if (e.key === 'Escape' && open) {
          e.stopPropagation();
          show(false);
          e.currentTarget.querySelector('button')?.focus();
        }
      },
    },
  };
}
function PersonHeader({ p, state }: { p: Person; state: State }) {
  const menu = useReveal(500);
  const mutual = state.connections.includes(p.id) || me.id === p.id ? 0 : p.mutual;
  return (
    <div className={s.person} {...menu.events}>
      <button
        className={s.face}
        aria-label={'Preview ' + p.name}
        aria-expanded={menu.open}
        onClick={() => menu.show(!menu.open)}
      >
        <Avatar face={p} />
      </button>
      <div>
        <Link href={profile(p)}>
          <strong>{p.name}</strong>
        </Link>
        <p className={s.two}>{p.headline}</p>
        {mutual > 0 && <small>{mutual} mutual connections</small>}
      </div>
      {menu.open && (
        <section aria-label="Profile preview" className={s.pop}>
          <button aria-label="Close preview" onClick={() => menu.show(false)}>
            <Icon name="close" />
          </button>
          <Avatar face={p} size={48} />
          <h3>{p.name}</h3>
          <p>{p.headline}</p>
          <small>{p.place}</small>
          <p>{p.tags.slice(0, 3).join(' · ')}</p>
          <Relations p={p} state={state} />
          <Link href={profile(p)}>View profile</Link>
        </section>
      )}
    </div>
  );
}
type Pick = { value: Reaction | undefined; change: (next: Reaction | undefined) => void };
function Picker({ value, change }: Pick) {
  const menu = useReveal(350);
  const hit = (next: Reaction) => {
    change(reaction(value, next));
    menu.show(false);
  };
  return (
    <div className={s.picker} {...menu.events}>
      <button
        aria-pressed={!!value}
        aria-label={value ?? 'Like'}
        onClick={() => hit(value ?? 'Like')}
      >
        {value ? reactions[value] : <Icon name="like" size={18} />}
        <span>{value ?? 'Like'}</span>
      </button>
      <button
        aria-label="Choose reaction"
        aria-expanded={menu.open}
        onClick={() => menu.show(!menu.open)}
      >
        <Icon name="chevronUp" size={15} />
      </button>
      {menu.open && (
        <div className={s.choices} role="group" aria-label="Reactions">
          {(Object.keys(reactions) as Reaction[]).map((r) => (
            <button
              key={r}
              title={r}
              aria-label={r}
              aria-pressed={value === r}
              onClick={() => hit(r)}
            >
              {reactions[r]}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
function CommentBox({
  storage,
  id,
  recipient,
}: {
  storage: string;
  id: string;
  recipient: string;
}) {
  const [text, setText] = useState(''),
    [code, setCode] = useState(''),
    [coding, setCoding] = useState(false),
    [dirty, setDirty] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => {
    try {
      const entry = readNotes(storage, Date.now()).comments.find((x) => x.id === id);
      if (entry) {
        setText(entry.text);
        setCode(entry.code);
        setCoding(!!entry.code);
      }
    } catch {
      setMessage('Local recovery unavailable.');
    }
  }, [id, storage]);
  const error = commentError(text, code, 0);
  function save() {
    try {
      if (!saveComment(storage, id, text, code)) {
        setMessage('20 comment drafts already saved.');
        return;
      }
      setMessage(
        text.trim() || code.trim() ? 'Draft saved in this tab for 24 hours.' : 'Draft cleared.',
      );
      setDirty(false);
    } catch {
      setMessage('Could not save locally.');
    }
  }
  const latest = useRef(() => {});
  useEffect(() => {
    latest.current = () => {
      if (dirty) save();
    };
  });
  useEffect(() => {
    if (!dirty) return;
    const t = setTimeout(() => latest.current(), 3000);
    return () => clearTimeout(t);
  }, [text, code, dirty]);
  useEffect(() => () => latest.current(), []);
  return (
    <section className={s.stack}>
      <small>{recipient} · Draft only. Comments cannot be sent yet.</small>
      <textarea
        rows={2}
        maxLength={2000}
        aria-label={recipient}
        placeholder={recipient}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setDirty(true);
        }}
      />
      {coding && (
        <textarea
          rows={4}
          aria-label="Code snippet"
          maxLength={5000}
          value={code}
          onChange={(e) => {
            setCode(e.target.value);
            setDirty(true);
          }}
        />
      )}
      <div className={s.row}>
        <button onClick={() => setCoding(!coding)}>
          {coding ? 'Hide code editor' : 'Add code'}
        </button>
        <button disabled={!dirty || !!error} onClick={save}>
          Save comment draft
        </button>
        {code && (
          <button
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(code);
                setMessage('Code copied.');
              } catch {
                setMessage('Copy failed.');
              }
            }}
          >
            Copy code
          </button>
        )}
      </div>
      {code && (
        <details>
          <summary>Code preview</summary>
          <pre>
            <code>{code}</code>
          </pre>
        </details>
      )}
      <small role="status">
        {dirty ? (text || code ? (error ?? 'Unsaved draft') : '') : message}
      </small>
    </section>
  );
}
type Props = {
  post: Post;
  storage: string;
  why: string[];
  topic: (tag: string) => void;
  feedback: (kind: 'Hide post' | 'Not interested' | 'Show less' | 'Show more') => void;
  preferences: () => void;
  choices: Record<string, Reaction | undefined>;
  choose: (id: string, next: Reaction | undefined) => void;
};
export function PostCard({
  post,
  why,
  storage,
  topic,
  feedback,
  preferences,
  choices,
  choose,
}: Props) {
  const state = network.use();
  const p = mustPerson(post.author);
  const savedId = 'post:' + post.id;
  const saved = state.saved.some((item) => item.id === savedId);
  const [open, setOpen] = useState(false),
    [modal, setModal] = useState<'why' | 'discussion' | 'share' | null>(null);
  const [reply, setReply] = useState<number | null>(null);
  const [status, setStatus] = useState('');
  const [count, setCount] = useState(20);
  const [sort, setSort] = useState('Most relevant');
  const selection = choices[post.id];
  const total = post.likes + Number(!!selection);
  const comments = post.comments.map((c, index) => ({ ...c, index }));
  if (sort === 'Most recent') comments.reverse();
  if (sort === 'Top reactions')
    comments.sort(
      (a, b) =>
        Number(!!choices[post.id + ':' + b.index]) - Number(!!choices[post.id + ':' + a.index]),
    );
  async function copy() {
    try {
      await navigator.clipboard.writeText(
        new URL('/network#' + encodeURIComponent(post.id), location.href).href,
      );
      setStatus('Link copied. Network sign-in required.');
      setModal(null);
    } catch {
      setStatus('Link could not be copied.');
      setModal(null);
    }
  }
  const discussion = (full: boolean) => (
    <div className={s.stack}>
      {full && (
        <select aria-label="Comment order" value={sort} onChange={(e) => setSort(e.target.value)}>
          {['Most relevant', 'Most recent', 'Top reactions'].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      )}
      {comments.slice(0, full ? count : 3).map((c) => {
        const author = mustPerson(c.author),
          id = post.id + ':' + c.index;
        return (
          <section className={s.comment} key={id}>
            <Link className={s.line} href={profile(author)}>
              <Avatar face={author} size={32} />
              <strong>{author.name}</strong>
            </Link>
            <Body text={c.text} onTopic={topic} />
            <div className={s.row}>
              {author.id !== me.id && <Picker value={choices[id]} change={(r) => choose(id, r)} />}
              <button
                aria-pressed={reply === c.index}
                onClick={() => setReply(reply === c.index ? null : c.index)}
              >
                Reply
              </button>
            </div>
          </section>
        );
      })}
      {full && comments.length > count && (
        <button onClick={() => setCount(count + 20)}>Load more</button>
      )}
      {!full && comments.length > 3 && (
        <button onClick={() => setModal('discussion')}>View discussion</button>
      )}
      <CommentBox
        key={String(reply)}
        storage={storage}
        id={post.id + ':' + (reply ?? 'root')}
        recipient={
          reply === null
            ? 'Write a comment'
            : 'Reply to ' + mustPerson(post.comments[reply]!.author).name
        }
      />
    </div>
  );
  return (
    <article id={post.id} className={s.card} aria-label={'Post by ' + p.name}>
      <header className={s.header}>
        <PersonHeader p={p} state={state} />
        <time>{post.when}</time>
        <MoreMenu
          label={'More about the post by ' + p.name}
          items={[
            { label: saved ? 'Unsave' : 'Save', onSelect: () => toggleSaved(savedId) },
            { label: 'Copy link', onSelect: copy },
            ...(state.following.includes(p.id)
              ? [{ label: 'Unfollow', onSelect: () => toggleFollow(p.id) }]
              : []),
            { label: 'Hide post', onSelect: () => feedback('Hide post') },
            ...(why.length
              ? [
                  { label: 'Why am I seeing this post?', onSelect: () => setModal('why') },
                  ...(['Show more', 'Show less', 'Not interested'] as const).map((kind) => ({
                    label: kind,
                    onSelect: () => feedback(kind),
                  })),
                ]
              : []),
          ]}
        />
      </header>
      <div className={s.meta}>
        <Relations state={state} p={p} />
        {post.project && <small>Project</small>}
      </div>
      <Body text={post.text} attached={!!post.project} onTopic={topic} />
      {post.project && <Project id={post.project} />}
      {post.tags && (
        <div className={s.row}>
          {post.tags.map((t) => (
            <button key={t} onClick={() => topic(t)}>
              #{t}
            </button>
          ))}
        </div>
      )}
      <div className={s.meta}>
        {total > 0 && (
          <span aria-label={total + ' reactions'}>
            {selection && selection !== 'Like' ? reactions[selection] : ''}👍 {fmt.format(total)}
          </span>
        )}
        {comments.length > 0 && (
          <button onClick={() => setModal('discussion')}>
            {fmt.format(comments.length)} {comments.length === 1 ? 'comment' : 'comments'}
          </button>
        )}
      </div>
      <footer className={s.actions}>
        {p.id !== me.id && <Picker value={selection} change={(r) => choose(post.id, r)} />}
        <button aria-expanded={open} aria-label="Comment" onClick={() => setOpen(!open)}>
          <Icon name="comment" size={18} />
          <span>Comment</span>
        </button>
        <button aria-label="Share" onClick={() => setModal('share')}>
          <Icon name="send" size={18} />
          <span>Share</span>
        </button>
        {savable[savedId] && (
          <button
            aria-label={saved ? 'Unsave' : 'Save'}
            aria-pressed={saved}
            onClick={() => toggleSaved(savedId)}
          >
            <Icon name="bookmark" size={18} />
            <span>{saved ? 'Saved' : 'Save'}</span>
          </button>
        )}
      </footer>
      {status && <small role="status">{status}</small>}
      {open && modal !== 'discussion' && discussion(false)}
      <Dialog
        className={s.sheet}
        title={
          modal === 'why'
            ? 'Why am I seeing this post?'
            : modal === 'discussion'
              ? 'Discussion'
              : 'Share'
        }
        open={modal !== null}
        onClose={() => setModal(null)}
      >
        {modal === 'discussion' ? (
          discussion(true)
        ) : modal === 'why' ? (
          <div className={s.stack}>
            {why.map((r) => (
              <p key={r}>{r}</p>
            ))}
            <div className={s.row}>
              {(['Show more', 'Show less', 'Not interested'] as const).map((x) => (
                <button
                  key={x}
                  onClick={() => {
                    setModal(null);
                    feedback(x);
                  }}
                >
                  {x}
                </button>
              ))}
              <button
                onClick={() => {
                  setModal(null);
                  preferences();
                }}
              >
                Manage preferences
              </button>
            </div>
          </div>
        ) : (
          <div className={s.stack}>
            <p>Copy a link to this sample. Recipients need Network access.</p>
            <button onClick={copy}>Copy link</button>
          </div>
        )}
      </Dialog>
    </article>
  );
}

export function Rail() {
  const state = network.use();
  const [dismissed, setDismissed] = useState<string[]>([]);
  const suggestions = [people.daniel, people.yuki, people.maria].filter(
    (p) => ![...state.connections, ...state.requests, ...dismissed].includes(p.id),
  );
  const shown = projects.filter(
    (p) => p.owner !== me.id && !state.following.includes('project:' + p.id),
  );
  return (
    <aside className={s.rail} aria-label="People and projects">
      <section>
        <h2>Invitations</h2>
        {!state.requests.length && <p>No pending invitations.</p>}
        {state.requests.map((id) => {
          const p = mustPerson(id);
          return (
            <div key={id}>
              <Link className={s.line} href={profile(p)}>
                <Avatar face={p} />
                <strong>{p.name}</strong>
              </Link>
              <p>{p.headline}</p>
              {p.mutual > 0 && <small>{p.mutual} mutual connections</small>}
              <div className={s.row}>
                <button className={s.primary} onClick={() => answerRequest(id, true)}>
                  Accept
                </button>
                <button onClick={() => answerRequest(id, false)}>Decline</button>
              </div>
            </div>
          );
        })}
        <Link href="/network/connections?show=requests">See all invitations</Link>
      </section>
      <section>
        <h2>People you may know</h2>
        {suggestions.map((p) => (
          <div key={p.id}>
            <Link className={s.line} href={profile(p)}>
              <Avatar face={p} />
              <strong>{p.name}</strong>
            </Link>
            <p>{p.headline}</p>
            <small>
              {p.mutual ? p.mutual + ' mutual connections · ' : ''}
              {p.tags.slice(0, 3).join(' · ')}
            </small>
            <Relations p={p} state={state} />
            <button
              aria-label={'Dismiss ' + p.name}
              onClick={() => setDismissed((d) => [...d, p.id])}
            >
              Dismiss
            </button>
          </div>
        ))}
        <Link href="/network/connections">My network</Link>
      </section>
      <section>
        <h2>Projects to follow</h2>
        {shown.map((p) => (
          <div key={p.id}>
            <Project id={p.id} />
            <div className={s.meta}>
              <span>{mustPerson(p.owner).name}</span>
              <button onClick={() => toggleFollow('project:' + p.id)}>Follow</button>
            </div>
          </div>
        ))}
        <Link href="/network/discover">Discover projects</Link>
      </section>
    </aside>
  );
}
