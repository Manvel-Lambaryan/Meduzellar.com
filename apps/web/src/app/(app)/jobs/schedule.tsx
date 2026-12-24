'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from '../../../components/shell/toast';
import {
  Area,
  Avatar,
  BottomBar,
  Button,
  Chips,
  Crumbs,
  Select,
  cx,
  ui,
} from '../../../components/shell/ui';
import { companyById } from '../../../demo/companies';
import { mustPerson } from '../../../demo/network';
import { me } from '../../../demo/people';
import { inviteCandidate, recruiting } from '../../../demo/recruiting';
import { JobsFrame } from './frame';
import styles from './jobs.module.css';

const days = [
  { id: 'Mon', date: 28 },
  { id: 'Tue', date: 29 },
  { id: 'Wed', date: 30 },
] as const;
const times = ['10:00', '11:30', '14:00', '15:30', '17:00'] as const;
const lengths = ['30 minutes', '45 minutes', '60 minutes'] as const;
const formats = [
  { id: 'video', label: 'Video call in Meduzellar', short: 'video call' },
  { id: 'voice', label: 'Voice call in Meduzellar', short: 'voice call' },
  { id: 'office', label: 'At the office', short: 'at the office' },
] as const;

export function SchedulePage({ roleId, personId }: { roleId: string; personId: string }) {
  const router = useRouter();
  const { roles } = recruiting.use();
  const person = mustPerson(personId);
  const role = roles.find((item) => item.id === roleId) ?? roles[0]!;
  const studio = companyById(role.company)!;
  const first = person.name.split(' ')[0]!;
  const [day, setDay] = useState<(typeof days)[number]['id']>('Tue');
  const [time, setTime] = useState<(typeof times)[number]>('11:30');
  const [length, setLength] = useState<(typeof lengths)[number]>('45 minutes');
  const [format, setFormat] = useState<(typeof formats)[number]['id']>('video');
  const [text, setText] = useState(
    person.id === 'ani-melkonyan'
      ? 'Hi Ani, we enjoyed your portfolio. Could we talk about the marketplace flows you designed?'
      : `Hi ${first}, we enjoyed your application. Could we talk about your recent work?`,
  );
  const date = days.find((item) => item.id === day)!.date;
  const at = `${day}, Dec ${date} at ${time}`;
  const how = formats.find((item) => item.id === format)!.short;
  const board = `/jobs/recruiting/applicants?role=${role.id}`;

  const send = (
    <Button
      kind="primary"
      size="lg"
      icon="send"
      onClick={() => {
        inviteCandidate(role.id, person.id, at);
        toast(`Invitation to ${first} prepared for ${at}. Nothing was sent outside this preview.`);
        router.push(board);
      }}
    >
      Send invitation
    </Button>
  );

  return (
    <JobsFrame title="Schedule interview" ownHeading back={board} bare mascot>
      <div className={cx(styles.page, styles.schedule)}>
        <Crumbs
          items={[
            { label: 'Recruiting', href: '/jobs/recruiting' },
            { label: 'Applicants', href: board },
            { label: 'Schedule interview' },
          ]}
        />
        <h1>Schedule interview</h1>
        <div className={styles.whom}>
          <Avatar face={person} />
          <div>
            <h2>{person.name}</h2>
            <p>
              {person.headline.split(' · ')[0]}, applying for {role.title} at {studio.name}
            </p>
          </div>
        </div>
        <div className={styles.scheduleGrid}>
          <div className={styles.fields}>
            <div className={styles.choice}>
              <span>Day, week of Dec 28</span>
              <div className={styles.days} role="group" aria-label="Day">
                {days.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={day === item.id}
                    aria-label={`${item.id}, Dec ${item.date}`}
                    onClick={() => setDay(item.id)}
                  >
                    {item.id}
                    <strong>{item.date}</strong>
                  </button>
                ))}
              </div>
            </div>
            <div className={styles.choice}>
              <span>Start time, {studio.location}</span>
              <Chips
                label="Start time"
                options={times}
                value={time}
                onChange={setTime}
                className={styles.times}
              />
            </div>
            <div className={styles.two}>
              <Select label="Length" value={length} options={lengths} onChange={setLength} />
              <Select label="Format" value={format} options={formats} onChange={setFormat} />
            </div>
            <Area
              label="Message to the candidate"
              rows={3}
              value={text}
              maxLength={600}
              className={styles.tall}
              onChange={(event) => setText(event.target.value)}
            />
          </div>
          <aside className={cx(styles.card, ui.deskOnly)} aria-label="Invitation">
            <p>Invitation</p>
            <h2>{at}</h2>
            <p>
              {length}, {how}
            </p>
            <div>
              <Avatar face={me} size={32} />
              You ({studio.name})
            </div>
            {send}
          </aside>
        </div>
        <BottomBar note={`${at}, ${length}, ${how}`}>{send}</BottomBar>
      </div>
    </JobsFrame>
  );
}
