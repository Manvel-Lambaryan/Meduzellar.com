'use client';

import Link from 'next/link';
import { useId, useState, type MouseEvent } from 'react';
import { phoneQuery } from '../../../components/shell/account-menu';
import { Icon } from '../../../components/shell/icons';
import {
  Avatar,
  Chips,
  Empty,
  Field,
  IconButton,
  LinkButton,
  PageHead,
  Tabs,
  Tag,
  cx,
  ui,
} from '../../../components/shell/ui';
import { ago, jobFace, useJobList, useSavedJobs, type Job } from '../../../demo/jobs';
import { toggleSaved } from '../../../demo/network';
import { createStore } from '../../../demo/store';
import { ApplyButton } from './apply';
import { JobsFrame } from './frame';
import styles from './jobs.module.css';

const filters = [
  'All jobs',
  'Remote',
  'Hybrid',
  'On-site',
  'Freelance',
  'Full-time',
  'Part-time',
  'Contract',
] as const;
type Filter = (typeof filters)[number];

// Kept while a job is open on its own page, so coming back shows the same list.
const view = createStore<{ words: string; filter: Filter; open: string }>('jobs-view', {
  words: '',
  filter: 'All jobs',
  open: 'senior-frontend-engineer',
});

const matches = (job: Job, words: string) =>
  `${job.title} ${job.company.name} ${job.place} ${job.tags.join(' ')}`
    .toLowerCase()
    .includes(words.trim().toLowerCase());

export function SaveJob({ job, className }: { job: Job; className?: string | undefined }) {
  const kept = useSavedJobs().includes(job.id);
  return (
    <IconButton
      icon="bookmark"
      label={kept ? `Remove ${job.title} from Saved` : `Save ${job.title}`}
      aria-pressed={kept}
      className={cx(styles.save, className)}
      onClick={() => toggleSaved(`job:${job.id}`)}
    />
  );
}

export function JobsPage({ saved }: { saved?: boolean }) {
  const { words, filter, open } = view.use();
  const kept = useSavedJobs();
  const all = useJobList();
  const list = all.filter(
    (job) =>
      matches(job, words) &&
      (filter === 'All jobs' || job.mode === filter || job.type === filter) &&
      (!saved || kept.includes(job.id)),
  );
  const shown = list.find((job) => job.id === open) ?? list[0];
  const count = `${list.length} ${list.length === 1 ? 'job' : 'jobs'}`;

  // Desktop shows the job beside the list; phones open it as its own screen.
  const pick = (job: Job) => (event: MouseEvent) => {
    if (event.metaKey || event.ctrlKey || window.matchMedia(phoneQuery).matches) return;
    event.preventDefault();
    view.set({ open: job.id });
  };

  return (
    <JobsFrame tab={saved ? 'saved' : 'find'} title="Jobs" mascot>
      <div className={styles.page}>
        <PageHead
          className={ui.deskOnly}
          title={saved ? 'Saved jobs' : 'Jobs'}
          text="Find work that fits your professional profile. Applications are sent only when you choose to send them."
        />
        <Field
          quiet
          type="search"
          icon="search"
          label="Search jobs, skills or companies"
          placeholder="Search jobs, skills or companies"
          className={styles.search}
          value={words}
          onChange={(event) => view.set({ words: event.target.value })}
        />
        <div className={styles.filters}>
          <Chips
            label="Kind of work"
            options={filters}
            value={filter}
            onChange={(next) => view.set({ filter: next })}
          />
          <p role="status">{count}</p>
        </div>
        <div className={styles.split}>
          {list.length ? (
            <ul className={styles.list}>
              {list.map((job) => (
                <li key={job.id} data-open={shown?.id === job.id || undefined}>
                  <Avatar face={jobFace(job)} square />
                  <div>
                    <Link
                      href={`/jobs/${job.id}`}
                      onClick={pick(job)}
                      aria-current={shown?.id === job.id ? 'true' : undefined}
                    >
                      {job.title}
                    </Link>
                    <p>
                      {job.company.name}, {job.place}
                    </p>
                    <p className={styles.tags}>
                      <Tag>{job.mode}</Tag>
                      <Tag>{job.type}</Tag>
                      <small>{ago(job.posted)}</small>
                    </p>
                  </div>
                  <SaveJob job={job} className={ui.deskOnly} />
                </li>
              ))}
            </ul>
          ) : (
            <Empty
              title={saved && !kept.length ? 'No saved jobs' : 'No jobs found'}
              text={
                saved && !kept.length
                  ? 'Save a job to find it here.'
                  : 'Try another word or another kind of work.'
              }
            />
          )}
          {shown ? <Preview key={shown.id} job={shown} /> : null}
        </div>
      </div>
    </JobsFrame>
  );
}

const parts = ['Overview', 'Requirements', 'Benefits', 'Company'] as const;

function Preview({ job }: { job: Job }) {
  const [part, setPart] = useState<(typeof parts)[number]>('Overview');
  const panel = useId();
  return (
    <section className={cx(styles.preview, ui.deskOnly)} aria-label={job.title}>
      <header>
        <Avatar face={jobFace(job)} size={56} square />
        <div>
          <h2>{job.title}</h2>
          <p>
            {job.company.name}, {job.place}
          </p>
          <p className={styles.tags}>
            <Tag>{job.mode}</Tag>
            <Tag>{job.type}</Tag>
            <Tag tone="blue">{job.salary}</Tag>
          </p>
        </div>
        <SaveJob job={job} className={styles.ringed} />
      </header>
      <Tabs label="About this job" tabs={parts} value={part} onChange={setPart} panelId={panel} />
      <div id={panel} role="tabpanel" aria-label={part} className={styles.part}>
        {part === 'Overview' ? (
          <>
            <p className={styles.lead}>{job.summary}</p>
            <p>{job.about}</p>
            <p className={styles.tags}>
              {job.tags.map((tag) => (
                <Tag key={tag}>{tag}</Tag>
              ))}
            </p>
          </>
        ) : part === 'Company' ? (
          <>
            <p className={styles.lead}>{job.company.about}</p>
            <LinkButton
              kind="link"
              href={`/network/companies/${job.company.id}`}
              className={styles.flush}
              end="arrowRight"
            >
              Open {job.company.name}
            </LinkButton>
          </>
        ) : (
          <ul className={styles.points}>
            {(part === 'Benefits' ? job.benefits : job.requirements).map((line) => (
              <li key={line}>
                <Icon name={part === 'Benefits' ? 'star' : 'check'} size={16} />
                {line}
              </li>
            ))}
          </ul>
        )}
      </div>
      <footer>
        <ApplyButton job={job} />
        <LinkButton size="lg" icon="external" href={`/jobs/${job.id}`}>
          Open full page
        </LinkButton>
        <p>
          Posted {ago(job.posted)}, {job.applicants} applicants
        </p>
      </footer>
    </section>
  );
}
