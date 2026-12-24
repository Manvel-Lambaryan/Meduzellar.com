'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { toast } from '../../../components/shell/toast';
import {
  Area,
  Avatar,
  BottomBar,
  Button,
  Chips,
  Crumbs,
  Field,
  Switch,
  Tag,
  cx,
  ui,
} from '../../../components/shell/ui';
import { companyById } from '../../../demo/companies';
import { formOf, jobFromForm, type JobMode, type JobType } from '../../../demo/jobs';
import { emptyForm, recruiting, saveRole, type JobForm } from '../../../demo/recruiting';
import { JobsFrame } from './frame';
import styles from './jobs.module.css';

const modes: JobMode[] = ['Remote', 'Hybrid', 'On-site'];
const types: JobType[] = ['Full-time', 'Part-time', 'Contract', 'Freelance', 'Internship'];

/** Create job continues the open draft; Edit opens the chosen role. */
export function JobFormPage({ roleId }: { roleId: string | null }) {
  const { company, roles } = recruiting.use();
  const draft = roles.find((role) => role.company === company && role.status === 'Draft');
  const id = roleId ?? draft?.id ?? null;
  return <JobEditor key={id ?? company} id={id} />;
}

function JobEditor({ id }: { id: string | null }) {
  const router = useRouter();
  const { company, roles } = recruiting.use();
  const [form, setForm] = useState<JobForm>(() => (id && formOf(id)) || emptyForm(company));
  const [state, setState] = useState<'saved' | 'changed' | 'new'>(id ? 'saved' : 'new');
  const [tried, setTried] = useState(false);
  const fields = useRef<HTMLDivElement>(null);
  const own = useRef(id);
  const status = roles.find((role) => role.id === id)?.status;
  const title = status && status !== 'Draft' ? 'Edit job' : 'Create job';
  const job = jobFromForm('preview', form);
  const studio = companyById(form.company)!;

  const change = (next: Partial<JobForm>) => {
    setForm((value) => ({ ...value, ...next }));
    setState('changed');
  };
  const missing = (value: string, text: string) => (tried && !value.trim() ? text : null);

  function save(publish: boolean) {
    const complete = form.title.trim() && form.place.trim() && form.summary.trim();
    if (publish && !complete) {
      setTried(true);
      toast('Add a title, a location and a summary before publishing.');
      window.setTimeout(
        () => fields.current?.querySelector<HTMLElement>('[aria-invalid]')?.focus(),
        0,
      );
      return;
    }
    own.current = saveRole(own.current, form, publish);
    setState('saved');
    toast(
      publish
        ? `${form.title.trim()} is published in this preview.`
        : 'Draft saved in this preview.',
    );
    if (publish) router.push('/jobs/recruiting');
  }

  const note = state === 'saved' ? 'Draft saved' : state === 'changed' ? 'Unsaved changes' : '';
  const actions = (
    <>
      <Button size="lg" onClick={() => save(false)}>
        Save draft
      </Button>
      <Button kind="primary" size="lg" onClick={() => save(true)}>
        Publish job
      </Button>
    </>
  );

  return (
    <JobsFrame
      title={title}
      ownHeading
      back="/jobs/recruiting"
      bare
      mascot
      phoneEnd={<p className={styles.draftNote}>{note}</p>}
    >
      <div className={cx(styles.page, styles.form)}>
        <Crumbs items={[{ label: 'Recruiting', href: '/jobs/recruiting' }, { label: title }]} />
        <header>
          <h1>{title}</h1>
          <div className={ui.deskOnly}>
            <p role="status">{note}</p>
            {actions}
          </div>
        </header>
        <div className={styles.formGrid}>
          <div ref={fields} className={styles.fields}>
            <Field
              label="Job title"
              value={form.title}
              maxLength={80}
              error={missing(form.title, 'Add a job title.')}
              onChange={(event) => change({ title: event.target.value })}
            />
            <Field
              label="Location"
              value={form.place}
              maxLength={60}
              error={missing(form.place, 'Add a city, or Remote.')}
              onChange={(event) => change({ place: event.target.value })}
            />
            <div className={styles.choice}>
              <span>Work mode</span>
              <Chips
                label="Work mode"
                options={modes}
                value={form.mode}
                onChange={(mode) => change({ mode })}
              />
            </div>
            <div className={styles.choice}>
              <span>Employment type</span>
              <Chips
                label="Employment type"
                options={types}
                value={form.type}
                onChange={(type) => change({ type })}
              />
            </div>
            <Field
              label="Salary range (shown to candidates)"
              value={form.salary}
              maxLength={60}
              onChange={(event) => change({ salary: event.target.value })}
            />
            <Field
              label="Skills, separated by commas"
              value={form.skills}
              maxLength={160}
              onChange={(event) => change({ skills: event.target.value })}
            />
            <Area
              label="Summary"
              rows={1}
              value={form.summary}
              maxLength={300}
              className={styles.short}
              error={missing(form.summary, 'Say in one or two sentences what the job is.')}
              onChange={(event) => change({ summary: event.target.value })}
            />
            <Area
              label="Requirements, one per line"
              rows={4}
              value={form.requirements}
              maxLength={1200}
              className={styles.tall}
              onChange={(event) => change({ requirements: event.target.value })}
            />
            <div className={styles.ask}>
              <Switch
                label="Ask candidates for a portfolio link"
                checked={form.portfolio}
                onChange={(portfolio) => change({ portfolio })}
              />
              <span aria-hidden="true">Ask candidates for a portfolio link</span>
            </div>
          </div>
          <aside className={ui.deskOnly} aria-label="Preview">
            <p>Preview, as candidates see it</p>
            <div className={styles.card}>
              <header>
                <Avatar face={studio} square />
                <div>
                  <h2>{job.title}</h2>
                  <p>{[studio.name, job.place].filter(Boolean).join(', ')}</p>
                </div>
              </header>
              <p className={styles.tags}>
                <Tag>{job.mode}</Tag>
                <Tag>{job.type}</Tag>
                {job.salary ? <Tag tone="blue">{job.salary}</Tag> : null}
              </p>
              {job.summary ? <p className={styles.lead}>{job.summary}</p> : null}
              {job.requirements.length ? (
                <ul>
                  {job.requirements.map((line, index) => (
                    <li key={`${index}-${line}`}>{line}</li>
                  ))}
                </ul>
              ) : null}
              {job.tags.length ? (
                <p className={styles.tags}>
                  {job.tags.map((tag, index) => (
                    <Tag key={`${index}-${tag}`}>{tag}</Tag>
                  ))}
                </p>
              ) : null}
            </div>
          </aside>
        </div>
        <BottomBar>{actions}</BottomBar>
      </div>
    </JobsFrame>
  );
}
