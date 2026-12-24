'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useId, useState, type ReactNode } from 'react';
import { Icon } from '../../../components/shell/icons';
import { copyLink, toast } from '../../../components/shell/toast';
import {
  Avatar,
  Button,
  Empty,
  IconButton,
  LinkButton,
  MoreMenu,
  Tabs,
  Tag,
  cx,
  ui,
} from '../../../components/shell/ui';
import { openCallSetup } from '../../../demo/calls';
import {
  connectLabel,
  mustPerson,
  network,
  posts,
  projects,
  toggleConnect,
  toggleFollow,
  toggleSaved,
  type Project,
} from '../../../demo/network';
import type { Person } from '../../../demo/people';
import {
  detailsOf,
  myInsights,
  myProfile,
  myRepositories,
  phoneSample,
  sampleProfile,
  type Experience,
} from '../../../demo/profiles';
import { OpenBadge } from './discover';
import { NetworkFrame } from './frame';
import styles from './profile.module.css';

const tabs = ['Overview', 'Experience', 'Portfolio', 'GitHub', 'Activity'] as const;
type Tab = (typeof tabs)[number];

function Section({
  title,
  end,
  extra,
  children,
  className,
}: {
  title: string;
  /** Next to the title. */
  extra?: ReactNode;
  /** At the end of the title row. */
  end?: ReactNode;
  children: ReactNode;
  className?: string | undefined;
}) {
  const id = useId();
  return (
    <section className={cx(styles.section, className)} aria-labelledby={id}>
      <header>
        <h2 id={id}>{title}</h2>
        {extra}
        {end ? <div>{end}</div> : null}
      </header>
      {children}
    </section>
  );
}

const Timeline = ({ items }: { items: Experience[] }) => (
  <ol className={styles.timeline}>
    {items.map((item) => (
      <li key={item.id}>
        <h3>{item.title}</h3>
        <p>
          {item.company}, {item.years}
        </p>
        {item.text ? <p>{item.text}</p> : null}
      </li>
    ))}
  </ol>
);

const Works = ({ items }: { items: Project[] }) => (
  <ul className={styles.works}>
    {items.map((project) => (
      <li key={project.id}>
        <h3>
          <Icon name="branch" size={14} />
          {project.name}
        </h3>
        <p>{project.text}</p>
        <p className={styles.workMeta}>
          <span>
            <i style={{ background: project.dot }} aria-hidden="true" />
            {project.language}
          </span>
          <span>★ {project.stars}</span>
          <span>{project.forks} forks</span>
          <Link
            href={`/network/projects/${project.id}`}
            aria-label={`View repository: ${project.name}`}
          >
            View repository
          </Link>
        </p>
      </li>
    ))}
  </ul>
);

const Skills = ({ items }: { items: string[] }) => (
  <p className={styles.topics}>
    {items.map((skill) => (
      <Tag key={skill}>{skill}</Tag>
    ))}
  </p>
);

function Activity({ person }: { person: Person }) {
  const own = posts.filter((post) => post.author === person.id);
  if (!own.length) return <Empty title="No recent activity" />;
  return (
    <ul className={styles.activity}>
      {own.map((post) => (
        <li key={post.id}>
          <Link href={`/network#${post.id}`}>{post.text}</Link>
          <p>
            {post.when} ago, {post.likes} reactions
          </p>
        </li>
      ))}
    </ul>
  );
}

/** Another person's public professional profile. */
export function ProfilePage({ person }: { person: Person }) {
  const router = useRouter();
  const state = network.use();
  const [tab, setTab] = useState<Tab>('Overview');
  const details = detailsOf(person.id);
  const works = projects.filter((project) => project.owner === person.id);
  const first = person.name.split(' ')[0];
  const connected = state.connections.includes(person.id);
  const connect = connected ? 'Connected' : connectLabel(state, person.id);
  const followed = state.following.includes(person.id);
  const kept = state.saved.some((item) => item.id === `person:${person.id}`);
  const share = () => copyLink(`/network/profiles/${person.id}`);
  const connectButton = (icon: boolean) => (
    <Button
      kind={connect === 'Connect' ? 'primary' : 'outline'}
      size="lg"
      icon={icon ? 'personAdd' : undefined}
      aria-pressed={connect !== 'Connect'}
      disabled={connected}
      onClick={() => toggleConnect(person.id)}
    >
      {connect}
    </Button>
  );
  const message = (
    <LinkButton href={`/chat/${person.id}`} size="lg" icon="chats">
      Message
    </LinkButton>
  );
  const about = details.about ? (
    <Section title="About" className={styles.aboutSection}>
      <p className={styles.about}>{details.about}</p>
    </Section>
  ) : null;
  const experience = details.experience.length ? (
    <Section title="Experience">
      <Timeline items={details.experience} />
    </Section>
  ) : null;
  const skills = (
    <Section title="Skills" className={styles.skillSection}>
      <Skills items={person.tags} />
    </Section>
  );
  const body = {
    Overview: (
      <>
        {about}
        {works.length ? (
          <Section
            title="Featured work"
            className={ui.deskOnly}
            end={
              <button type="button" onClick={() => setTab('Portfolio')}>
                All projects
              </button>
            }
          >
            <Works items={works} />
          </Section>
        ) : null}
        {experience ? <div className={ui.deskOnly}>{experience}</div> : null}
        {skills}
      </>
    ),
    Experience: experience ?? <Empty title="No experience shown" />,
    Portfolio: works.length ? (
      <Section title="Portfolio">
        <Works items={works} />
      </Section>
    ) : (
      <Empty title="No projects shown" />
    ),
    GitHub: works.length ? (
      <Section title="GitHub repositories">
        <Works items={works} />
      </Section>
    ) : (
      <Empty title="No GitHub account displayed." />
    ),
    Activity: <Activity person={person} />,
  }[tab];

  return (
    <NetworkFrame
      tab="discover"
      title={person.name}
      ownHeading
      back="/network/discover"
      mascot
      phoneEnd={<IconButton icon="share" label="Share profile" onClick={share} />}
    >
      <div className={ui.cover} aria-hidden="true" />
      <div className={cx(styles.page, styles.profile)}>
        <header className={styles.profileHead}>
          <Avatar face={person} size={120} className={cx(styles.ring, ui.deskOnly)} />
          <Avatar face={person} size={80} className={cx(styles.ring, ui.phoneOnly)} />
          <div>
            <h1 className={styles.name}>{person.name}</h1>
            {person.open ? <OpenBadge /> : null}
            <p>{person.headline}</p>
            <p className={styles.where}>
              <span>{person.place}</span>
              {person.mutual ? (
                <Link href="/network/connections" className={ui.deskOnly}>
                  {person.mutual} mutual connections
                </Link>
              ) : null}
              {details.handle ? (
                <span className={ui.deskOnly}>
                  <Icon name="branch" size={13} />@{details.handle}
                </span>
              ) : null}
            </p>
          </div>
        </header>
        <div className={cx(styles.profileActions, ui.deskOnly)}>
          {connectButton(true)}
          <Button size="lg" aria-pressed={followed} onClick={() => toggleFollow(person.id)}>
            {followed ? 'Following' : 'Follow'}
          </Button>
          {message}
          <Button size="lg" icon="phone" onClick={() => openCallSetup(person.id)}>
            Call
          </Button>
          {works.length ? (
            <>
              <button type="button" onClick={() => setTab('Portfolio')}>
                View portfolio
              </button>
              <button type="button" onClick={() => setTab('GitHub')}>
                View GitHub
              </button>
            </>
          ) : null}
          <MoreMenu
            label={`More for ${person.name}`}
            className={styles.outlined}
            items={[
              {
                label: kept ? 'Remove from Saved' : 'Save profile',
                icon: 'bookmark',
                onSelect: () => toggleSaved(`person:${person.id}`),
              },
              { label: 'Copy link', icon: 'link', onSelect: share },
              {
                label: 'Block or report',
                icon: 'flag',
                danger: true,
                onSelect: () => router.push('/settings#personal/help'),
              },
            ]}
          />
        </div>
        <div className={cx(styles.phoneActions, ui.phoneOnly)}>
          {connectButton(false)}
          {message}
          <Button
            size="lg"
            icon="phone"
            aria-label={`Call ${person.name}`}
            onClick={() => openCallSetup(person.id)}
          />
        </div>
        <Tabs
          label={`${person.name}’s profile`}
          value={tab}
          onChange={setTab}
          className={styles.tabs}
          tabs={tabs.map((id) => ({
            id,
            label:
              id === 'Overview' ? (
                <>
                  <span className={ui.deskOnly}>Overview</span>
                  <span className={ui.phoneOnly}>About</span>
                </>
              ) : (
                id
              ),
          }))}
        />
        <div className={styles.profileBody}>
          <div>{body}</div>
          <aside className={ui.deskOnly} aria-label={`About ${person.name}`}>
            {details.handle || details.website ? (
              <section>
                <h2>Links</h2>
                <ul className={styles.links}>
                  {details.handle ? (
                    <li>
                      <Icon name="branch" size={14} />
                      <button type="button" onClick={() => setTab('GitHub')}>
                        GitHub portfolio
                      </button>
                    </li>
                  ) : null}
                  {details.website ? (
                    <li>
                      <Icon name="link" size={14} />
                      <button
                        type="button"
                        onClick={() =>
                          toast(
                            `${details.website} is a sample address, so there is no website to open.`,
                          )
                        }
                      >
                        {details.website}
                      </button>
                    </li>
                  ) : null}
                </ul>
              </section>
            ) : null}
            <section>
              <h2>Contact</h2>
              <p className={styles.locked}>
                <Icon name="lock" size={14} />
                Email is visible to {first}’s connections only.
              </p>
            </section>
            {details.mutual.length ? (
              <section>
                <h2>Mutual connections</h2>
                <ul className={styles.mutual}>
                  {details.mutual.map((item) => {
                    const other = mustPerson(item.id);
                    return (
                      <li key={item.id}>
                        <Avatar face={other} size={32} />
                        <div>
                          <Link href={`/network/profiles/${other.id}`}>{other.name}</Link>
                          <p>{item.line}</p>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ) : null}
            <p className={styles.fine}>
              {first}’s CV is private. You see it only if {first} sends it with an application.
            </p>
          </aside>
        </div>
      </div>
    </NetworkFrame>
  );
}

/** One text, or two when the approved phone screen words the untouched sample differently. */
const Either = ({ desk, phone }: { desk: string; phone: string }) =>
  desk === phone ? (
    <>{desk}</>
  ) : (
    <>
      <span className={ui.deskOnly}>{desk}</span>
      <span className={ui.phoneOnly}>{phone}</span>
    </>
  );

type OwnTab = 'About' | 'Experience' | 'GitHub';

/** This person's own profile: editing, private CV and insights, or exactly what visitors see. */
export function MyProfilePage({ visitor }: { visitor: boolean }) {
  const mine = myProfile.use();
  const [tab, setTab] = useState<OwnTab>('About');
  const same = (key: 'headline' | 'about' | 'location' | 'company') =>
    mine[key] === sampleProfile[key];
  const place = `${mine.company ? `${mine.company}, ` : ''}${mine.location}`;
  const headline = (
    <Either desk={mine.headline} phone={same('headline') ? phoneSample.headline : mine.headline} />
  );
  const about = (
    <p className={styles.about}>
      <Either desk={mine.about} phone={same('about') ? phoneSample.about : mine.about} />
    </p>
  );
  const phoneSkills =
    mine.skills.join() === sampleProfile.skills.join() ? phoneSample.skills : mine.skills;
  const shown = mine.repositories ?? [];
  const repositories = shown.length ? (
    <ul className={styles.works}>
      {myRepositories
        .filter((item) => shown.includes(item.name))
        .map((item) => (
          <li key={item.name}>
            <h3>
              <Icon name="branch" size={14} />
              {item.name}
            </h3>
            <p>{item.text}</p>
            <p className={styles.workMeta}>
              <span>{item.language}</span>
            </p>
          </li>
        ))}
    </ul>
  ) : null;
  const edit = (section: string, label = 'Edit', name = label) =>
    visitor ? null : (
      <LinkButton
        href={`/network/me/edit?section=${section}`}
        kind="link"
        icon="edit"
        aria-label={name}
      >
        {label}
      </LinkButton>
    );
  const experience = <Timeline items={mine.experience} />;
  return (
    <NetworkFrame
      tab="me"
      title="My profile"
      ownHeading
      back={visitor ? '/network/me' : '/network'}
      mascot
      phoneEnd={
        <IconButton icon="share" label="Share profile" onClick={() => copyLink('/network/me')} />
      }
    >
      <div className={ui.cover} aria-hidden="true" />
      <div className={cx(styles.page, styles.profile)} data-own="true">
        <header className={styles.profileHead}>
          <Avatar
            face={{ initials: 'MT', tone: 'blue' }}
            size={120}
            className={cx(styles.ring, ui.deskOnly)}
          />
          <Avatar
            face={{ initials: 'MT', tone: 'blue' }}
            size={80}
            className={cx(styles.ring, ui.phoneOnly)}
          />
          <div>
            <h1 className={styles.name}>{mine.name}</h1>
            {mine.open ? <OpenBadge /> : null}
            <p>{headline}</p>
            <p className={styles.where}>
              <Either
                desk={place}
                phone={same('company') && same('location') ? phoneSample.place : place}
              />
            </p>
          </div>
          <div className={cx(styles.ownActions, ui.deskOnly)}>
            {visitor ? (
              <LinkButton href="/network/me" size="lg" icon="back">
                Back to my profile
              </LinkButton>
            ) : (
              <>
                <LinkButton href="/network/me?view=visitor" size="lg" icon="eye">
                  View as visitor
                </LinkButton>
                <LinkButton href="/network/me/edit" kind="primary" size="lg" icon="edit">
                  Edit profile
                </LinkButton>
              </>
            )}
          </div>
        </header>
        <div className={cx(styles.phoneActions, ui.phoneOnly)}>
          {visitor ? (
            <LinkButton href="/network/me" size="lg" icon="back">
              Back to my profile
            </LinkButton>
          ) : (
            <>
              <LinkButton href="/network/me/edit" kind="primary" size="lg" icon="edit">
                Edit profile
              </LinkButton>
              <LinkButton href="/network/me/edit?section=cv" size="lg" icon="download">
                CV (private)
              </LinkButton>
            </>
          )}
        </div>
        <div className={ui.phoneOnly}>
          <Tabs<OwnTab>
            label="My profile"
            value={tab}
            onChange={setTab}
            className={styles.tabs}
            tabs={['About', 'Experience', 'GitHub']}
          />
          <div className={styles.profileBody}>
            {tab === 'About' ? (
              <>
                {about}
                <Skills items={phoneSkills} />
              </>
            ) : tab === 'Experience' ? (
              experience
            ) : (
              (repositories ?? (
                <div className={styles.phoneGithub}>
                  <p>No GitHub account displayed.</p>
                  {visitor ? null : (
                    <LinkButton href="/network/me/github" icon="branch">
                      Connect GitHub
                    </LinkButton>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
        <div className={cx(styles.ownBody, ui.deskOnly)}>
          <div>
            <Section
              title="About"
              className={styles.ownAbout}
              extra={
                visitor ? null : (
                  <span className={styles.public}>
                    <Icon name="eye" size={12} />
                    Public
                  </span>
                )
              }
              end={edit('basic', 'Edit', 'Edit About')}
            >
              {about}
            </Section>
            <Section title="Experience" end={edit('career', 'Edit', 'Edit Experience')}>
              {experience}
            </Section>
            {visitor && !repositories ? null : (
              <Section title="Featured work" end={edit('portfolio', 'Manage')}>
                {repositories ?? (
                  <div className={styles.noProjects}>
                    <h3>No projects shown</h3>
                    <p>Projects will appear here when published.</p>
                    <LinkButton href="/network/me/github" icon="plus">
                      Add project
                    </LinkButton>
                  </div>
                )}
              </Section>
            )}
            <Section title="Skills" end={edit('skills', 'Edit', 'Edit Skills')}>
              <Skills items={mine.skills} />
            </Section>
            <Section
              title="Professional links"
              end={
                visitor ? null : (
                  <LinkButton
                    href={
                      mine.repositories ? '/network/me/edit?section=accounts' : '/network/me/github'
                    }
                    icon="branch"
                  >
                    {mine.repositories ? 'Manage GitHub' : 'Connect GitHub'}
                  </LinkButton>
                )
              }
            >
              <p className={styles.plain}>
                {mine.repositories
                  ? 'Sample GitHub account connected.'
                  : 'No GitHub account displayed.'}
              </p>
            </Section>
          </div>
          {visitor ? null : (
            <aside aria-label="Private to you">
              <section className={styles.private}>
                <h2>
                  <Icon name="lock" size={16} />
                  Only you can see this
                </h2>
                <div className={styles.cv}>
                  <Icon name="file" size={22} />
                  <div>
                    <strong>{mine.cv}</strong>
                    <p>Private CV, never public</p>
                  </div>
                </div>
                <LinkButton href="/network/me/edit?section=cv" wide>
                  Manage CV
                </LinkButton>
                <dl>
                  <div>
                    <dd>{myInsights.views}</dd>
                    <dt>Profile views</dt>
                  </div>
                  <div>
                    <dd>{myInsights.appearances}</dd>
                    <dt>Search appearances</dt>
                  </div>
                </dl>
                <p className={styles.fine}>Illustrative sample, last 30 days.</p>
              </section>
              <LinkButton href="/settings#personal/account" kind="link" icon="gear">
                Account settings are separate
              </LinkButton>
            </aside>
          )}
        </div>
      </div>
    </NetworkFrame>
  );
}
