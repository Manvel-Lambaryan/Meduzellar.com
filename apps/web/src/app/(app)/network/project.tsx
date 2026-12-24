'use client';

import Link from 'next/link';
import { Icon } from '../../../components/shell/icons';
import { copyLink, toast } from '../../../components/shell/toast';
import { Avatar, Button, Crumbs, Tag, cx, ui } from '../../../components/shell/ui';
import { mustPerson, network, posts, toggleSaved, type Project } from '../../../demo/network';
import { NetworkFrame } from './frame';
import styles from './profile.module.css';

const longWhen = (when: string) => {
  const count = Number.parseInt(when, 10);
  const unit = when.endsWith('w') ? 'week' : 'day';
  return `${count} ${unit}${count === 1 ? '' : 's'} ago`;
};

export function ProjectPage({ project }: { project: Project }) {
  const { saved, liked } = network.use();
  const owner = mustPerson(project.owner);
  const kept = saved.some((item) => item.id === `project:${project.id}`);
  const post = posts.find((item) => item.project === project.id);
  return (
    <NetworkFrame
      tab="discover"
      plain
      ownHeading
      title={project.name}
      back={`/network/profiles/${owner.id}`}
    >
      <div className={cx(styles.page, styles.project)}>
        <Crumbs
          items={[
            { label: 'Discover', href: '/network/discover' },
            { label: owner.name, href: `/network/profiles/${owner.id}` },
            { label: project.name },
          ]}
        />
        <header className={styles.projectHead}>
          <span className={styles.projectTile}>
            <Icon name="branch" size={22} />
          </span>
          <div>
            <h1 className={styles.name}>{project.name}</h1>
            <p>{project.text}</p>
          </div>
          <div className={styles.projectActions}>
            <Button
              size="lg"
              icon="bookmark"
              aria-pressed={kept}
              onClick={() => {
                toggleSaved(`project:${project.id}`);
                toast(kept ? 'Removed from Saved.' : 'Saved. Only you can see it.');
              }}
            >
              Save
            </Button>
            <Button
              size="lg"
              icon="share"
              onClick={() => copyLink(`/network/projects/${project.id}`)}
            >
              Share
            </Button>
            <Button
              kind="primary"
              size="lg"
              icon="external"
              onClick={() =>
                toast('This is a GitHub sample, so there is no real repository to open.')
              }
            >
              Open on GitHub
            </Button>
          </div>
        </header>
        <p className={styles.projectMeta}>
          <span>
            <i style={{ background: project.dot }} aria-hidden="true" />
            {project.language}
          </span>
          <span>
            <span aria-hidden="true">★</span> <span className={styles.unseen}>Stars: </span>
            {project.stars}
          </span>
          <span>{project.forks} forks</span>
          <Tag>Public repository</Tag>
        </p>
        <div className={styles.projectBody}>
          <div>
            <section className={styles.files} aria-label="Files">
              <header>
                <Avatar face={owner} size={24} />
                <p>
                  <strong>{owner.name}</strong> {project.update}
                </p>
                <span className={ui.deskOnly}>{longWhen(project.files[0]!.when)}</span>
                <span className={ui.phoneOnly}>{project.files[0]!.when}</span>
              </header>
              <ul>
                {project.files.map((file) => (
                  <li key={file.name}>
                    <Icon name={file.folder ? 'folder' : 'file'} size={14} />
                    <code>{file.name}</code>
                    <p className={ui.deskOnly}>{file.text}</p>
                    <span>{file.when} ago</span>
                  </li>
                ))}
              </ul>
            </section>
            <section className={styles.readme} aria-label="README">
              <h2>{project.name}</h2>
              <p>{project.readme.intro}</p>
              {project.readme.sections.map(([title, text]) => (
                <div key={title}>
                  <h3>{title}</h3>
                  <p>{text}</p>
                </div>
              ))}
            </section>
          </div>
          <aside aria-label="About this project">
            <section>
              <h2>Maintainer</h2>
              <div className={styles.maintainer}>
                <Avatar face={owner} />
                <div>
                  <Link href={`/network/profiles/${owner.id}`}>{owner.name}</Link>
                  <p>{owner.place}</p>
                </div>
              </div>
            </section>
            <section>
              <h2>Topics</h2>
              <p className={styles.topics}>
                {project.topics.map((topic) => (
                  <Tag key={topic}>{topic}</Tag>
                ))}
              </p>
            </section>
            {project.shared && post ? (
              <section>
                <h2>Shared in the network</h2>
                <Link href={`/network#${post.id}`} className={styles.quote}>
                  <span>{project.shared}</span>
                  <small>
                    {owner.name}, {post.likes + (liked.includes(post.id) ? 1 : 0)} reactions
                  </small>
                </Link>
              </section>
            ) : null}
            <p className={styles.fine}>
              Public details from a GitHub sample. Nothing is fetched in this concept.
            </p>
          </aside>
        </div>
      </div>
    </NetworkFrame>
  );
}
