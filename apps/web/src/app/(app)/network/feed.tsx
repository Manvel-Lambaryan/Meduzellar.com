'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { Icon } from '../../../components/shell/icons';
import { copyLink, toast } from '../../../components/shell/toast';
import {
  Avatar,
  Button,
  Dialog,
  LinkButton,
  MoreMenu,
  Tabs,
  Tag,
  cx,
  ui,
} from '../../../components/shell/ui';
import {
  answerRequest,
  connectLabel,
  mustPerson,
  network,
  posts as samplePosts,
  projectById,
  projects,
  toggleConnect,
  toggleFollow,
  toggleSaved,
  type Post,
} from '../../../demo/network';
import { me, people } from '../../../demo/people';
import { toggled } from '../../../demo/store';
import { NetworkFrame } from './frame';
import styles from './network.module.css';

const feeds = ['For you', 'Following', 'Projects', 'Collaboration'] as const;
type Feed = (typeof feeds)[number];
type Attachment = 'photo' | 'project' | 'repository';

export function NetworkFeed() {
  const state = network.use();
  const [feed, setFeed] = useState<Feed>('For you');
  const all = [...state.posts, ...samplePosts];
  const shown = all.filter((post) =>
    feed === 'Following'
      ? state.following.includes(post.author) || state.connections.includes(post.author)
      : feed === 'Projects'
        ? Boolean(post.project)
        : feed === 'Collaboration'
          ? post.tags?.includes('Collaboration')
          : true,
  );
  return (
    <NetworkFrame tab="feed" title="Network" chips mascot>
      <div className={styles.columns}>
        <div>
          <h1 className={cx(styles.unseen, ui.deskOnly)}>Network feed</h1>
          <Composer />
          <Tabs
            label="Feed"
            tabs={feeds}
            value={feed}
            onChange={setFeed}
            className={cx(styles.feedTabs, ui.deskOnly)}
          />
          {shown.map((post, index) => (
            <PostCard
              key={post.id}
              post={post}
              open={index === 0 && feed === 'For you'}
              rest={post.id === 'resilient-apis'}
            />
          ))}
        </div>
        <Rail />
      </div>
    </NetworkFrame>
  );
}

function Composer() {
  const [text, setText] = useState('');
  const [attached, setAttached] = useState<Attachment | null>(null);
  const [picking, setPicking] = useState<Attachment | null>(null);
  const ready = text.trim().length > 0;

  function publish(event: FormEvent) {
    event.preventDefault();
    if (!ready) return;
    const post: Post = {
      id: `mine-${Date.now()}`,
      author: me.id,
      when: 'now',
      text: text.trim(),
      likes: 0,
      comments: [],
      ...(attached === 'project' || attached === 'repository' ? { project: 'relay-kit' } : {}),
    };
    network.set(({ posts }) => ({ posts: [post, ...posts] }));
    setText('');
    setAttached(null);
    toast('Posted to your connections.');
  }
  const options: [Attachment, 'image' | 'layers' | 'branch', string][] = [
    ['photo', 'image', 'Photo'],
    ['project', 'layers', 'Project'],
    ['repository', 'branch', 'Repository'],
  ];
  return (
    <form className={styles.composer} onSubmit={publish} aria-label="Share an update">
      <div className={styles.write}>
        <Avatar face={me} className={styles.composerAvatar} />
        <textarea
          className={ui.deskOnly}
          aria-label="Share an update, a project or a question"
          placeholder="Share an update, a project or a question"
          value={text}
          rows={2}
          onChange={(event) => setText(event.target.value)}
        />
        <input
          className={ui.phoneOnly}
          aria-label="Share an update"
          placeholder="Share an update"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <button type="submit" className={cx(styles.phonePost, ui.phoneOnly)} disabled={!ready}>
          Post
        </button>
      </div>
      {attached ? (
        <p className={styles.attached}>
          {attached === 'photo' ? 'Sample photo attached' : 'relay-kit attached'}
          <button type="button" aria-label="Remove attachment" onClick={() => setAttached(null)}>
            <Icon name="close" size={14} />
          </button>
        </p>
      ) : null}
      <div className={cx(styles.composerFoot, ui.deskOnly)}>
        {options.map(([id, icon, label]) => (
          <Button key={id} kind="text" icon={icon} onClick={() => setPicking(id)}>
            {label}
          </Button>
        ))}
        <span className={styles.audience}>Visible to your connections</span>
        <Button type="submit" kind="primary" disabled={!ready}>
          Post
        </Button>
      </div>
      <Dialog
        open={picking !== null}
        onClose={() => setPicking(null)}
        title={picking === 'photo' ? 'Add a photo' : 'Add a project'}
        footer={
          <Button
            kind="primary"
            size="lg"
            onClick={() => {
              setAttached(picking);
              setPicking(null);
            }}
          >
            {picking === 'photo' ? 'Attach sample photo' : 'Attach relay-kit'}
          </Button>
        }
      >
        <p>Uploads are simulated in this concept. No file is read or sent.</p>
      </Dialog>
    </form>
  );
}

function PostCard({
  post,
  open: startOpen,
  rest,
}: {
  post: Post;
  open: boolean;
  /** Left out of the phone feed. */
  rest: boolean;
}) {
  const state = network.use();
  const author = mustPerson(post.author);
  const project = post.project ? projectById(post.project) : undefined;
  const comments = [...post.comments, ...(state.comments[post.id] ?? [])];
  const liked = state.liked.includes(post.id);
  const savedId = `post:${post.id}`;
  const saved = state.saved.some((item) => item.id === savedId);
  const [open, setOpen] = useState(startOpen);
  const [reply, setReply] = useState('');
  const interested = state.interested.includes(post.id);
  const profile = author.id === me.id ? '/network/me' : `/network/profiles/${author.id}`;

  function comment(event: FormEvent) {
    event.preventDefault();
    if (!reply.trim()) return;
    network.set(({ comments: all }) => ({
      comments: {
        ...all,
        [post.id]: [...(all[post.id] ?? []), { author: me.id, text: reply.trim() }],
      },
    }));
    setReply('');
  }
  function share() {
    copyLink(`/network#${post.id}`);
  }
  return (
    <article
      id={post.id}
      className={styles.post}
      data-rest={rest || undefined}
      aria-label={`Post by ${author.name}`}
    >
      <header>
        <Avatar face={author} />
        <div className={styles.byline}>
          <Link href={profile}>{author.name}</Link>
          <p>{author.headline}</p>
        </div>
        <time>{post.when}</time>
        <MoreMenu
          className={ui.deskOnly}
          label={`More about the post by ${author.name}`}
          items={[
            { label: 'Copy link', icon: 'link', onSelect: share },
            {
              label: state.following.includes(author.id)
                ? `Unfollow ${author.name}`
                : `Follow ${author.name}`,
              icon: 'person',
              onSelect: () => toggleFollow(author.id),
            },
            {
              label: 'Report post',
              icon: 'flag',
              onSelect: () => toast('Thanks. In this concept nothing is sent.'),
            },
          ]}
        />
      </header>
      {post.phoneText ? (
        <>
          <p className={cx(styles.text, ui.deskOnly)}>{post.text}</p>
          <p className={cx(styles.text, ui.phoneOnly)}>{post.phoneText}</p>
        </>
      ) : (
        <p className={styles.text}>{post.text}</p>
      )}
      {project ? (
        <Link href={`/network/projects/${project.id}`} className={styles.repo}>
          <Icon name="branch" size={20} />
          <span>
            <strong>{project.name}</strong>
            <span className={ui.deskOnly}>{project.text}</span>
            <span className={ui.phoneOnly}>
              {project.language}, {project.stars} stars, {project.forks} forks
            </span>
          </span>
          <span className={cx(styles.repoMeta, ui.deskOnly)}>
            <span>{project.language}</span>
            <span>★ {project.stars}</span>
            <span>{project.forks} forks</span>
          </span>
        </Link>
      ) : null}
      {post.tags ? (
        <div className={styles.tagRow}>
          <span>
            {post.tags.map((tag, index) => (
              <Tag key={tag} tone={index === 0 ? 'blue' : 'plain'}>
                {tag}
              </Tag>
            ))}
          </span>
          <Button
            aria-pressed={interested}
            onClick={() =>
              network.set(({ interested: list }) => ({ interested: toggled(list, post.id) }))
            }
          >
            {interested ? 'Interest sent' : 'I am interested'}
          </Button>
        </div>
      ) : null}
      <footer className={styles.actions}>
        <button
          type="button"
          aria-pressed={liked}
          aria-label={`Like, ${post.likes + (liked ? 1 : 0)}`}
          onClick={() => network.set(({ liked: list }) => ({ liked: toggled(list, post.id) }))}
        >
          <Icon name="like" size={16} />
          {post.likes + (liked ? 1 : 0)}
        </button>
        <button
          type="button"
          aria-expanded={open}
          aria-label={`Comments, ${comments.length}`}
          onClick={() => setOpen((value) => !value)}
        >
          <Icon name="comment" size={16} />
          {comments.length}
        </button>
        <button type="button" className={ui.deskOnly} onClick={share}>
          <Icon name="share" size={16} />
          Share
        </button>
        <button type="button" aria-pressed={saved} onClick={() => toggleSaved(savedId)}>
          <Icon name="bookmark" size={16} />
          Save
        </button>
      </footer>
      {open ? (
        <section
          className={cx(styles.comments, startOpen && styles.autoOpen)}
          aria-label="Comments"
        >
          {comments.map((item, index) => {
            const person = mustPerson(item.author);
            return (
              <div key={index} className={styles.comment}>
                <Avatar face={person} size={32} />
                <div>
                  <strong>{person.name}</strong>
                  <p>{item.text}</p>
                </div>
              </div>
            );
          })}
          <form className={styles.reply} onSubmit={comment}>
            <Avatar face={me} size={32} />
            <input
              aria-label="Write a comment"
              placeholder="Write a comment"
              value={reply}
              onChange={(event) => setReply(event.target.value)}
            />
            <Button type="submit">Comment</Button>
          </form>
        </section>
      ) : null}
    </article>
  );
}

const suggestions = [
  { person: people.daniel, line: '4 mutual connections' },
  { person: people.yuki, line: people.yuki.headline },
  { person: people.maria, line: 'UX researcher, Lisbon' },
];

function Rail() {
  const state = network.use();
  return (
    <aside className={cx(styles.rail, ui.deskOnly)} aria-label="People and projects">
      {state.requests.length ? (
        <section>
          <header>
            <h2>Invitations</h2>
            <Link href="/network/connections?show=requests">See all</Link>
          </header>
          {state.requests.map((id) => {
            const person = mustPerson(id);
            return (
              <div key={id} className={styles.invite}>
                <Avatar face={person} />
                <div>
                  <Link href={`/network/profiles/${id}`}>{person.name}</Link>
                  <p>{person.headline}</p>
                  <p>{person.mutual} mutual connections</p>
                  <span>
                    <Button kind="primary" onClick={() => answerRequest(id, true)}>
                      Accept
                    </Button>
                    <Button onClick={() => answerRequest(id, false)}>Ignore</Button>
                  </span>
                </div>
              </div>
            );
          })}
        </section>
      ) : null}
      <section>
        <h2>People you may know</h2>
        <ul className={styles.small}>
          {suggestions.map(({ person, line }) => (
            <li key={person.id}>
              <Avatar face={person} />
              <div>
                <Link href={`/network/profiles/${person.id}`}>{person.name}</Link>
                <p>{line}</p>
              </div>
              <Button onClick={() => toggleConnect(person.id)}>
                {connectLabel(state, person.id)}
              </Button>
            </li>
          ))}
        </ul>
        <LinkButton
          href="/network/discover"
          kind="link"
          end="arrowRight"
          className={styles.moreLink}
        >
          Discover more people
        </LinkButton>
      </section>
      <section>
        <h2>Projects to follow</h2>
        <ul className={cx(styles.small, styles.projects)}>
          {projects.map((project) => (
            <li key={project.id}>
              <Icon name="branch" size={20} className={styles.projectIcon} />
              <div>
                <Link href={`/network/projects/${project.id}`}>{project.name}</Link>
                <p>
                  {project.language}, ★ {project.stars}
                </p>
              </div>
              <Button onClick={() => toggleFollow(`project:${project.id}`)}>
                {state.following.includes(`project:${project.id}`) ? 'Following' : 'Follow'}
              </Button>
            </li>
          ))}
        </ul>
      </section>
    </aside>
  );
}
