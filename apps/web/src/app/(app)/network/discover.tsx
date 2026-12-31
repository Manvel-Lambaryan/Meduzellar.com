'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Icon } from '../../../components/shell/icons';
import { Avatar, Button, Dialog, IconButton, Tag, cx, ui } from '../../../components/shell/ui';
import { companies } from '../../../demo/companies';
import {
  connectLabel,
  discoverable,
  mustPerson,
  network,
  projects,
  toggleConnect,
} from '../../../demo/network';
import type { Person } from '../../../demo/people';
import { toggled } from '../../../demo/store';
import { MemberSearch } from './_people/member-search';
import { NetworkFrame } from './frame';
import styles from './network.module.css';

const filters: { label: string; test: (person: Person) => boolean }[] = [
  { label: 'Open to opportunities', test: (person) => Boolean(person.open) },
  { label: 'Mutual connections', test: (person) => person.mutual > 0 },
  { label: 'Design', test: (person) => /design/i.test(person.headline + person.tags.join(' ')) },
  { label: 'Engineering', test: (person) => /engineer|developer/i.test(person.headline) },
  { label: 'Yerevan', test: (person) => person.place.includes('Yerevan') },
  { label: 'Remote', test: (person) => ['david-chen', 'nora-bell'].includes(person.id) },
];
const companyList = [companies.lumen, companies.northline, companies.kestrel, companies.orbit];
const orders = ['Most relevant', 'Most mutual connections', 'Name'] as const;

export const OpenBadge = ({ className }: { className?: string | undefined }) => (
  <Tag tone="ok" className={cx(styles.openBadge, className)}>
    <i aria-hidden="true" />
    Open to opportunities
  </Tag>
);

export function Discover() {
  const router = useRouter();
  const state = network.use();
  const [query, setQuery] = useState('');
  const [on, setOn] = useState<string[]>([]);
  const [order, setOrder] = useState<(typeof orders)[number]>('Most relevant');
  const [all, setAll] = useState(false);
  const words = query.trim().toLowerCase();
  const has = (...parts: string[]) => !words || parts.join(' ').toLowerCase().includes(words);
  const shown = discoverable
    .filter((person) => has(person.name, person.headline, person.place, ...person.tags))
    .filter((person) =>
      filters.every((filter) => !on.includes(filter.label) || filter.test(person)),
    )
    .sort((a, b) =>
      order === 'Name'
        ? a.name.localeCompare(b.name)
        : order === 'Most mutual connections'
          ? b.mutual - a.mutual
          : 0,
    );
  const firms = companyList.filter((company) => has(company.name, company.line));
  const repos = projects.filter((project) => has(project.name, project.text, project.language));
  const chips = (
    <div className={styles.filterRow} role="group" aria-label="Filters">
      {filters.map(({ label }) => (
        <button
          key={label}
          type="button"
          className={ui.chip}
          aria-pressed={on.includes(label)}
          onClick={() => setOn((value) => toggled(value, label))}
        >
          {label}
        </button>
      ))}
    </div>
  );
  return (
    <NetworkFrame tab="discover" title="Find people" back="/network" mascot>
      <div className={styles.wide}>
        <header className={cx(styles.title, ui.deskOnly)}>
          <h1>Find people</h1>
          <p>Search by name, skill, company or project.</p>
        </header>
        <div className={styles.searchBox} role="search">
          <Icon name="search" size={18} />
          <input
            type="search"
            aria-label="Search people, skills, companies and projects"
            placeholder="Search people, skills, companies and projects"
            className={ui.deskOnly}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <input
            type="search"
            aria-label="Name, skill, company or project"
            placeholder="Name, skill, company or project"
            className={ui.phoneOnly}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <Button kind="text" icon="filter" className={ui.deskOnly} onClick={() => setAll(true)}>
            All filters
          </Button>
          <IconButton
            icon="filter"
            size={16}
            label="All filters"
            className={ui.phoneOnly}
            onClick={() => setAll(true)}
          />
        </div>
        {chips}
        <MemberSearch query={query} />
        <div className={styles.discover}>
          <section aria-label="People">
            <header className={styles.countRow}>
              <p aria-live="polite">
                {shown.length} {shown.length === 1 ? 'person' : 'people'}
              </p>
              <button
                type="button"
                onClick={() =>
                  setOrder((value) => orders[(orders.indexOf(value) + 1) % orders.length]!)
                }
              >
                <Icon name="sort" size={16} />
                {order}
              </button>
            </header>
            <ul className={styles.people}>
              {shown.map((person) => (
                <li key={person.id}>
                  <Avatar face={person} size={56} className={ui.deskOnly} />
                  <Avatar face={person} size={40} className={ui.phoneOnly} />
                  <div className={styles.personText}>
                    <p>
                      <Link href={`/network/profiles/${person.id}`}>{person.name}</Link>
                      {person.open ? <OpenBadge className={ui.deskOnly} /> : null}
                    </p>
                    <p>{person.headline}</p>
                    <p>
                      {person.place}. {person.mutual} mutual
                      <span className={ui.deskOnly}> connections</span>
                    </p>
                    <div className={styles.tags}>
                      {person.open ? <OpenBadge className={ui.phoneOnly} /> : null}
                      {person.tags.map((tag, index) => (
                        <Tag
                          key={tag}
                          className={
                            person.open && index === 2 && person.id !== 'david-chen'
                              ? ui.deskOnly
                              : undefined
                          }
                        >
                          {tag}
                        </Tag>
                      ))}
                    </div>
                  </div>
                  <div className={styles.personActions}>
                    <Button
                      className={styles.connect}
                      onClick={() => toggleConnect(person.id)}
                      aria-label={`${connectLabel(state, person.id)}: ${person.name}`}
                    >
                      {connectLabel(state, person.id)}
                    </Button>
                    <button
                      type="button"
                      className={styles.roundMessage}
                      aria-label={`Message ${person.name}`}
                      onClick={() => router.push(`/chat/${person.id}`)}
                    >
                      <Icon name="chats" size={16} />
                      <span className={ui.phoneOnly}>Message</span>
                    </button>
                  </div>
                </li>
              ))}
            </ul>
            {shown.length ? null : (
              <p className={styles.nothing}>No one matches. Try another word or clear a filter.</p>
            )}
          </section>
          <aside className={ui.deskOnly} aria-label="Companies and projects">
            {firms.length ? (
              <section>
                <h2>Companies</h2>
                <ul className={styles.companies}>
                  {firms.map((company) => (
                    <li key={company.id}>
                      <Link href={`/network/companies/${company.id}`}>
                        <Avatar face={company} square />
                        <span>
                          <strong>{company.name}</strong>
                          {company.line}
                        </span>
                        <Icon name="chevronRight" size={16} />
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            {repos.length ? (
              <section>
                <h2>Projects</h2>
                {repos.map((project) => (
                  <Link
                    key={project.id}
                    href={`/network/projects/${project.id}`}
                    className={styles.projectCard}
                  >
                    <strong>{project.name}</strong>
                    <span>{project.text}</span>
                    <small>
                      {project.language}, ★ {project.stars}, by {mustPerson(project.owner).name}
                    </small>
                  </Link>
                ))}
              </section>
            ) : null}
          </aside>
        </div>
      </div>
      <Dialog
        open={all}
        onClose={() => setAll(false)}
        title="All filters"
        footer={
          <>
            <Button size="lg" onClick={() => setOn([])}>
              Clear
            </Button>
            <Button kind="primary" size="lg" onClick={() => setAll(false)}>
              Show {shown.length} {shown.length === 1 ? 'person' : 'people'}
            </Button>
          </>
        }
      >
        <div className={styles.dialogChips}>{chips}</div>
      </Dialog>
    </NetworkFrame>
  );
}
