'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Icon, type IconName } from '../../../components/shell/icons';
import { saveFile } from '../../../components/shell/save-file';
import { toast } from '../../../components/shell/toast';
import {
  Avatar,
  BottomBar,
  Button,
  Crumbs,
  Dialog,
  LinkButton,
  Tag,
  cx,
  ui,
} from '../../../components/shell/ui';
import { jobById, jobFace, jobs, slots } from '../../../demo/jobs';
import { toggled } from '../../../demo/store';
import { JobsFrame } from './frame';
import styles from './jobs.module.css';

const steps = [
  { id: 'read', label: 'Read the role again and note two projects to mention' },
  { id: 'questions', label: 'Prepare three questions about the mobile team' },
  { id: 'devices', label: 'Check your camera and microphone' },
];

const days: Record<string, [string, string]> = {
  thu: ['20261224T070000Z', '20261224T074500Z'],
  fri: ['20261225T100000Z', '20261225T104500Z'],
};

export function InterviewPage() {
  const router = useRouter();
  const { invitation, slot, prepared } = jobs.use();
  const [leaving, setLeaving] = useState(false);
  const job = jobById('mobile-developer')!;
  const time = slots.find((own) => own.id === slot)!;
  const confirmed = invitation === 'confirmed';
  const facts: [IconName, IconName, string, string][] = [
    ['calendar', 'calendar', 'When', `${time.long} (Yerevan time)`],
    ['video', 'calls', 'Format', 'Video call in Meduzellar'],
    ['people', 'people', 'With', 'Leo Kim, frontend engineer at Lumen Labs'],
  ];

  const addToCalendar = () => {
    const [start, end] = days[time.id]!;
    saveFile(
      'interview-lumen-labs.ics',
      'text/calendar',
      [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Meduzellar//Interview//EN',
        'BEGIN:VEVENT',
        `UID:interview-${time.id}@meduzellar`,
        `DTSTAMP:${start}`,
        `DTSTART:${start}`,
        `DTEND:${end}`,
        'SUMMARY:Interview for Mobile Developer\\, Lumen Labs',
        'LOCATION:Video call in Meduzellar',
        'END:VEVENT',
        'END:VCALENDAR',
      ].join('\r\n'),
    );
    toast('Calendar file saved.');
  };

  return (
    <JobsFrame title="Interview" ownHeading back="/jobs/applications" bare mascot>
      <div className={cx(styles.page, styles.interview)}>
        <Crumbs
          items={[
            { label: 'Jobs', href: '/jobs' },
            { label: 'My applications', href: '/jobs/applications' },
            { label: 'Interview' },
          ]}
        />
        <header>
          <Avatar face={jobFace(job)} size={56} square />
          <div>
            <h1>Interview for Mobile Developer</h1>
            <p>Lumen Labs</p>
          </div>
          {confirmed ? (
            <Tag tone="ok">Confirmed</Tag>
          ) : (
            <Tag tone="warn">
              {invitation === 'cancelled' ? 'Cancelled' : 'Waiting for your answer'}
            </Tag>
          )}
        </header>
        <div className={styles.meetingGrid}>
          <div>
            <dl className={styles.when}>
              {facts.map(([icon, phoneIcon, label, value]) => (
                <div key={label}>
                  <Icon name={icon} size={20} className={ui.deskOnly} />
                  <span className={ui.phoneOnly}>
                    <Icon name={phoneIcon} size={16} />
                  </span>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
            <section className={styles.prepare}>
              <h2>Prepare</h2>
              {steps.map((step) => (
                <label key={step.id} className={styles.check}>
                  <input
                    type="checkbox"
                    checked={prepared.includes(step.id)}
                    onChange={() => jobs.set({ prepared: toggled(prepared, step.id) })}
                  />
                  {step.label}
                </label>
              ))}
              <LinkButton size="lg" icon="jellyfish" href="/ai?start=interview">
                Practise questions with AI Assistant
              </LinkButton>
            </section>
          </div>
          <aside aria-label="Interview actions">
            <div className={styles.card}>
              {confirmed ? (
                <>
                  <Button
                    kind="primary"
                    size="lg"
                    icon="video"
                    disabled
                    className={ui.deskOnly}
                    aria-describedby="opens"
                  >
                    Join call
                  </Button>
                  <p id="opens" className={ui.deskOnly}>
                    Opens 10 minutes before the start.
                  </p>
                  <Button size="lg" icon="calendar" onClick={addToCalendar}>
                    Add to calendar
                  </Button>
                </>
              ) : (
                <LinkButton kind="primary" size="lg" href="/jobs/applications">
                  {invitation === 'cancelled' ? 'My applications' : 'Choose a time'}
                </LinkButton>
              )}
              <LinkButton
                kind="link"
                size="lg"
                icon="chats"
                href="/chat/leo-kim"
                className={styles.messageLine}
              >
                Message Lumen Labs
              </LinkButton>
            </div>
            {invitation === 'cancelled' ? null : (
              <button type="button" className={styles.cancel} onClick={() => setLeaving(true)}>
                Cancel interview
              </button>
            )}
          </aside>
        </div>
        {confirmed ? (
          <BottomBar note="Opens 10 minutes before the start.">
            <Button kind="primary" size="lg" icon="calls" disabled>
              Join call
            </Button>
          </BottomBar>
        ) : null}
        <Dialog
          open={leaving}
          onClose={() => setLeaving(false)}
          title="Cancel this interview?"
          footer={
            <>
              <Button onClick={() => setLeaving(false)}>Keep interview</Button>
              <Button
                kind="danger"
                onClick={() => {
                  setLeaving(false);
                  jobs.set(({ applications }) => ({
                    invitation: 'cancelled',
                    applications: applications.map((item) =>
                      item.jobId === job.id ? { ...item, status: 'In review' } : item,
                    ),
                  }));
                  toast('Interview cancelled.');
                  router.push('/jobs/applications');
                }}
              >
                Cancel interview
              </Button>
            </>
          }
        >
          <p>Lumen Labs would see that you can’t come. Your application stays in review.</p>
        </Dialog>
      </div>
    </JobsFrame>
  );
}
