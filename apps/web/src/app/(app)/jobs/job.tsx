'use client';

import Link from 'next/link';
import { Icon } from '../../../components/shell/icons';
import { SystemState } from '../../../components/shell/system-state';
import { Avatar, BottomBar, Button, Crumbs, Tag, cx, ui } from '../../../components/shell/ui';
import { ago, jobFace, useJobList, useSavedJobs } from '../../../demo/jobs';
import { toggleSaved } from '../../../demo/network';
import { ApplyButton } from './apply';
import { JobsFrame } from './frame';
import { SaveJob } from './jobs';
import styles from './jobs.module.css';

export function JobPage({ id }: { id: string }) {
  const all = useJobList();
  const kept = useSavedJobs().includes(id);
  const job = all.find((item) => item.id === id);
  if (!job) return <SystemState kind="missing" />;
  const { company } = job;
  const similar = all.filter((item) => item.id !== id).slice(0, 3);
  const [, ...more] = job.about.split(/(?<=\.) /);
  return (
    <JobsFrame title="Job" ownHeading back="/jobs" bare mascot phoneEnd={<SaveJob job={job} />}>
      <article className={cx(styles.page, styles.job)}>
        <Crumbs
          items={[
            { label: 'Jobs', href: '/jobs' },
            { label: company.name, href: `/network/companies/${company.id}` },
            { label: job.title },
          ]}
        />
        <div className={styles.columns}>
          <div className={styles.about}>
            <header>
              <Avatar face={jobFace(job)} size={64} square />
              <div>
                <h1>{job.title}</h1>
                <p>
                  <Link href={`/network/companies/${company.id}`}>{company.name}</Link>, {job.place}
                </p>
              </div>
            </header>
            <p className={styles.tags}>
              <Tag>{job.mode}</Tag>
              <Tag>{job.type}</Tag>
              <Tag tone="blue">{job.salary}</Tag>
              {job.tags.map((tag) => (
                <Tag key={tag} className={ui.deskOnly}>
                  {tag}
                </Tag>
              ))}
            </p>
            <p className={cx(styles.bigLead, ui.deskOnly)}>{job.summary}</p>
            <section>
              <h2>About the role</h2>
              <p className={ui.deskOnly}>{job.about}</p>
              <p className={ui.phoneOnly}>{[job.summary, ...more].join(' ')}</p>
            </section>
            <section>
              <h2>Requirements</h2>
              <ul className={styles.points}>
                {job.requirements.map((line) => (
                  <li key={line}>
                    <Icon name="check" size={16} />
                    {line}
                  </li>
                ))}
              </ul>
            </section>
            <section className={ui.deskOnly}>
              <h2>Benefits</h2>
              <ul className={cx(styles.points, styles.pairs)}>
                {job.benefits.map((line) => (
                  <li key={line}>
                    <Icon name="star" size={16} />
                    {line}
                  </li>
                ))}
              </ul>
            </section>
            <section className={ui.deskOnly}>
              <h2>Hiring process</h2>
              <p className={styles.quiet}>{job.process}</p>
            </section>
            <p className={cx(styles.fine, ui.phoneOnly)}>
              Posted {ago(job.posted)}. Your CV is sent only with this application.
            </p>
          </div>
          <aside className={cx(styles.side, ui.deskOnly)} aria-label="Application">
            <div className={styles.card}>
              <ApplyButton job={job} />
              <Button
                kind="link"
                size="lg"
                icon="bookmark"
                aria-pressed={kept}
                className={styles.saveLine}
                onClick={() => toggleSaved(`job:${job.id}`)}
              >
                {kept ? 'Saved' : 'Save job'}
              </Button>
              <p>
                <span>Posted {ago(job.posted)}</span>
                <span>{job.applicants} applicants</span>
              </p>
            </div>
            <p className={styles.lock}>
              <Icon name="lock" size={16} />
              The employer sees only the CV and answers you choose to send. Your public profile
              never shows your CV.
            </p>
            <section>
              <h2>Similar jobs</h2>
              <ul>
                {similar.map((item) => (
                  <li key={item.id}>
                    <Avatar face={jobFace(item)} square />
                    <div>
                      <Link href={`/jobs/${item.id}`}>{item.title}</Link>
                      <p>{item.company.name}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          </aside>
        </div>
        <BottomBar>
          <ApplyButton job={job} />
        </BottomBar>
      </article>
    </JobsFrame>
  );
}
