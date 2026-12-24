'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Stages } from '../../../components/shell/stages';
import { toast } from '../../../components/shell/toast';
import {
  Area,
  Avatar,
  Button,
  Count,
  Dialog,
  Empty,
  LinkButton,
  PageHead,
  Tabs,
  Tag,
  cx,
  ui,
  type Tone,
} from '../../../components/shell/ui';
import {
  jobById,
  jobFace,
  jobs,
  slots,
  useJobList,
  type Application,
  type ApplicationStatus,
  type Job,
} from '../../../demo/jobs';
import { JobsFrame } from './frame';
import styles from './jobs.module.css';

const tones: Record<ApplicationStatus, Tone> = {
  Sent: 'blue',
  'In review': 'warn',
  Interview: 'ok',
  Offer: 'ok',
  Withdrawn: 'plain',
};
const steps: ApplicationStatus[] = ['Sent', 'In review', 'Interview', 'Offer'];
const closed = (item: Application) => item.status === 'Withdrawn';
const recruiter = '/chat/leo-kim';

function Invitation() {
  const router = useRouter();
  const { invitation, slot, slotPicked } = jobs.use();
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState('');
  const job = jobById('mobile-developer')!;
  if (invitation === 'cancelled') return null;
  const chosen = slots.find((own) => own.id === slot)!;
  return (
    <section className={styles.invitation} aria-labelledby="invitation">
      <Avatar face={jobFace(job)} square />
      <div>
        <h2 id="invitation">
          {invitation === 'confirmed'
            ? 'Your interview with Lumen Labs is confirmed'
            : 'Lumen Labs invited you to an interview'}
        </h2>
        <p>
          {invitation === 'confirmed'
            ? `${job.title}, ${chosen.long}`
            : `${job.title}, 45 minute video call with Leo Kim`}
        </p>
      </div>
      <LinkButton kind="link" icon="chats" href={recruiter} className={ui.deskOnly}>
        Message recruiter
      </LinkButton>
      {invitation === 'pending' ? (
        <div className={styles.slots}>
          <div role="group" aria-label="Offered times" data-picked={slotPicked || undefined}>
            {slots.map((own) => (
              <button
                key={own.id}
                type="button"
                className={ui.chip}
                aria-pressed={slot === own.id}
                onClick={() => jobs.set({ slot: own.id, slotPicked: true })}
              >
                {own.short}
              </button>
            ))}
          </div>
          <Button
            kind="primary"
            onClick={() => {
              jobs.set({ invitation: 'confirmed' });
              toast(`Interview confirmed: ${chosen.short}.`);
              router.push('/jobs/applications/interview');
            }}
          >
            Accept time
          </Button>
          <Button kind="link" onClick={() => setAsking(true)}>
            Suggest another time
          </Button>
          <LinkButton kind="link" href={recruiter} className={ui.phoneOnly}>
            Message recruiter
          </LinkButton>
        </div>
      ) : (
        <div className={styles.slots}>
          {invitation === 'confirmed' ? (
            <LinkButton kind="primary" href="/jobs/applications/interview">
              Open interview
            </LinkButton>
          ) : (
            <>
              <p>You asked for another time. Lumen Labs answers in Messages.</p>
              <Button kind="link" onClick={() => jobs.set({ invitation: 'pending' })}>
                Show the offered times
              </Button>
            </>
          )}
          <LinkButton kind="link" href={recruiter} className={ui.phoneOnly}>
            Message recruiter
          </LinkButton>
        </div>
      )}
      <Dialog
        open={asking}
        onClose={() => setAsking(false)}
        title="Suggest another time"
        footer={
          <>
            <Button onClick={() => setAsking(false)}>Cancel</Button>
            <Button
              kind="primary"
              disabled={!note.trim()}
              onClick={() => {
                setAsking(false);
                jobs.set({ invitation: 'asked' });
                toast('Your suggestion was saved in this preview.');
              }}
            >
              Send suggestion
            </Button>
          </>
        }
      >
        <Area
          label="Times that work for you"
          placeholder="Monday after 15:00, or any time on Tuesday"
          rows={3}
          value={note}
          maxLength={300}
          onChange={(event) => setNote(event.target.value)}
        />
      </Dialog>
    </section>
  );
}

function Row({ item, job }: { item: Application; job: Job }) {
  const { invitation } = jobs.use();
  // The reference opens the application that waits for an answer.
  const [open, setOpen] = useState(item.status === 'Interview');
  const [leaving, setLeaving] = useState(false);
  const at = steps.indexOf(item.status);
  const more = `application-${item.jobId}`;
  const toggle = () => setOpen((value) => !value);
  return (
    <li>
      <div className={styles.appRow}>
        <Avatar face={jobFace(job)} square />
        <div>
          <Link href={`/jobs/${job.id}`} className={ui.deskOnly}>
            {job.title}
          </Link>
          <button
            type="button"
            className={ui.phoneOnly}
            aria-expanded={open}
            aria-controls={more}
            onClick={toggle}
          >
            {job.title}
          </button>
          <p className={ui.phoneOnly}>
            {job.company.name}, sent {item.date === 'Today' ? 'today' : item.date}
          </p>
        </div>
        <p className={ui.deskOnly}>{job.company.name}</p>
        <p className={ui.deskOnly}>{item.date}</p>
        <div>
          <Tag tone={tones[item.status]}>{item.status}</Tag>
        </div>
        <Button
          className={ui.deskOnly}
          aria-expanded={open}
          aria-controls={more}
          aria-label={`${open ? 'Hide' : 'Details'}: ${job.title}`}
          onClick={toggle}
        >
          {open ? 'Hide' : 'Details'}
        </Button>
      </div>
      <div id={more} hidden={!open} className={styles.progress}>
        <Stages
          label="Progress"
          items={steps.map((step, index) => ({
            label: step,
            state: index < at ? 'done' : index === at ? 'now' : 'next',
          }))}
        />
        <div>
          <LinkButton kind="link" icon="chats" href={recruiter}>
            Message recruiter
          </LinkButton>
          {closed(item) ? null : (
            <Button kind="link" onClick={() => setLeaving(true)}>
              Withdraw
            </Button>
          )}
        </div>
      </div>
      <Dialog
        open={leaving}
        onClose={() => setLeaving(false)}
        title="Withdraw this application?"
        footer={
          <>
            <Button onClick={() => setLeaving(false)}>Keep it</Button>
            <Button
              kind="danger"
              onClick={() => {
                setLeaving(false);
                jobs.set(({ applications, applied }) => ({
                  applications: applications.map((own) =>
                    own.jobId === item.jobId ? { ...own, status: 'Withdrawn' } : own,
                  ),
                  applied: applied.filter((id) => id !== item.jobId),
                  ...(item.jobId === 'mobile-developer' && invitation !== 'cancelled'
                    ? { invitation: 'cancelled' as const }
                    : {}),
                }));
                toast('Application withdrawn.');
              }}
            >
              Withdraw
            </Button>
          </>
        }
      >
        <p>
          {job.company.name} no longer sees your CV and answers for {job.title}. You can apply again
          while the job is open.
        </p>
      </Dialog>
    </li>
  );
}

export function ApplicationsPage() {
  const { applications } = jobs.use();
  const listed = useJobList();
  const [tab, setTab] = useState<'All' | 'Active' | 'Closed'>('All');
  const groups = {
    All: applications,
    Active: applications.filter((item) => !closed(item)),
    Closed: applications.filter(closed),
  };
  // An application keeps its row after the employer closed the job.
  const jobOf = (id: string) => listed.find((job) => job.id === id) ?? jobById(id);
  return (
    <JobsFrame
      tab="applications"
      title="My applications"
      back="/jobs"
      mascot
      phoneEnd={
        <LinkButton kind="link" href="/jobs/recruiting">
          Recruiting
        </LinkButton>
      }
      bare
    >
      <div className={cx(styles.page, styles.applications)}>
        <PageHead
          title={<span className={ui.deskOnly}>My applications</span>}
          text="Track every application you have sent and respond to interview invitations."
        />
        <Invitation />
        <Tabs
          label="Applications"
          value={tab}
          onChange={setTab}
          panelId="applications"
          tabs={(['All', 'Active', 'Closed'] as const).map((id) => ({
            id,
            label: (
              <>
                {id} <Count>{groups[id].length}</Count>
              </>
            ),
          }))}
        />
        <div id="applications" role="tabpanel" aria-label={tab}>
          {groups[tab].length ? (
            <>
              <p className={cx(styles.columnsHead, ui.deskOnly)} aria-hidden="true">
                <span>Job</span>
                <span>Company</span>
                <span>Sent</span>
                <span>Status</span>
              </p>
              <ul className={styles.rows}>
                {groups[tab].flatMap((item) => {
                  const job = jobOf(item.jobId);
                  return job ? [<Row key={item.jobId} item={item} job={job} />] : [];
                })}
              </ul>
            </>
          ) : (
            <Empty title="Nothing here" text="Applications you close or withdraw appear here." />
          )}
        </div>
      </div>
    </JobsFrame>
  );
}
