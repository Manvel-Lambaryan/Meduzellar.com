'use client';

/** Meetings (PDF 7.11): what is happening, what is coming and what has passed. */
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { usePhone } from '../../../components/shell/account-menu';
import { AppShell } from '../../../components/shell/app-shell';
import { SectionRail } from '../../../components/shell/section-rail';
import { toast } from '../../../components/shell/toast';
import {
  Avatar,
  Button,
  Dialog,
  IconButton,
  LinkButton,
  PageHead,
  Tag,
  type Tone,
} from '../../../components/shell/ui';
import {
  contactById,
  contactOrder,
  liveMeeting,
  type Meeting,
  type MeetingStatus,
} from '../../../demo/call-data';
import { cancelMeeting, invite, useMeetings } from '../../../demo/meetings';
import { me } from '../../../demo/people';
import { LiveCard } from './live-card';
import { NewMeeting } from './new-meeting';
import styles from './calls.module.css';

const tones: Record<MeetingStatus, Tone> = {
  Accepted: 'ok',
  'Awaiting reply': 'warn',
  Attended: 'plain',
  Missed: 'bad',
  Cancelled: 'plain',
};

const live: Meeting = {
  id: liveMeeting.id,
  title: liveMeeting.title,
  when: 'Today',
  day: '22',
  month: 'Dec',
  time: 'Now',
  minutes: 30,
  detail: 'Happening now',
  status: 'Accepted',
  agenda: 'Progress since last week and what comes next.',
  people: liveMeeting.people,
};

function Details({
  meeting,
  onInvite,
  onCancel,
}: {
  meeting: Meeting;
  onInvite: () => void;
  onCancel: () => void;
}) {
  const copy = () => {
    const link = `${window.location.origin}/calls/join?meeting=${meeting.id}`;
    void navigator.clipboard?.writeText(link).then(
      () => toast('Link copied.'),
      () => toast(link),
    );
  };
  return (
    <>
      <Tag tone={tones[meeting.status]}>{meeting.status}</Tag>
      <h2 className={styles.detailTitle}>{meeting.title}</h2>
      <p className={styles.when}>
        {meeting.when}, {meeting.minutes} minutes
      </p>
      <p className={styles.sub}>{meeting.detail}</p>
      <div className={styles.actions}>
        <Button size="lg" icon="link" onClick={copy}>
          Copy link
        </Button>
        <Button size="lg" icon="personAdd" onClick={onInvite} disabled={meeting.past}>
          Invite
        </Button>
      </div>
      <h3>Agenda</h3>
      <p className={styles.agenda}>{meeting.agenda}</p>
      <h3>People</h3>
      <ul className={styles.people}>
        {meeting.people.map((id) => {
          const person = contactById(id);
          return (
            <li key={id}>
              <Avatar face={person} size={32} />
              <span>{person.name}</span>
              <span>{meeting.status === 'Awaiting reply' ? 'Invited' : 'Accepted'}</span>
            </li>
          );
        })}
        <li>
          <Avatar face={me} size={32} />
          <span>You</span>
          <span>Accepted</span>
        </li>
      </ul>
      {meeting.past || meeting.status === 'Cancelled' ? null : (
        <button type="button" className={styles.cancelMeeting} onClick={onCancel}>
          Cancel meeting
        </button>
      )}
    </>
  );
}

function Rows({
  meetings,
  selected,
  onSelect,
  phone,
}: {
  meetings: Meeting[];
  selected: string;
  onSelect: (id: string) => void;
  phone: boolean;
}) {
  return (
    <ul className={styles.meetingList}>
      {meetings.map((meeting) => (
        <li key={meeting.id}>
          <button
            type="button"
            className={styles.meetingRow}
            aria-pressed={!phone && selected === meeting.id}
            onClick={() => onSelect(meeting.id)}
          >
            {phone ? null : <span className={styles.meetingWhen}>{meeting.when}</span>}
            <span className={styles.meetingText}>
              <strong>{meeting.title}</strong>
              <span>{meeting.detail}</span>
              {phone ? (
                <span className={styles.meetingMeta}>
                  {meeting.when}, {meeting.minutes} minutes
                </span>
              ) : null}
            </span>
            <Tag tone={tones[meeting.status]} className={styles.status}>
              {meeting.status}
            </Tag>
          </button>
        </li>
      ))}
    </ul>
  );
}

function Meetings() {
  const phone = usePhone();
  const asked = useSearchParams().get('meeting');
  const meetings = useMeetings();
  const [picked, setPicked] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [inviting, setInviting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const selectedId = picked ?? asked ?? 'interview';
  const selected =
    selectedId === live.id
      ? live
      : (meetings.find((meeting) => meeting.id === selectedId) ?? meetings[1]!);
  // On phones the details open over the list, when a row is chosen.
  const sheet = phone && (picked !== null || asked !== null);
  const invitees = contactOrder.filter((id) => !selected.people.includes(id));
  const details = (
    <Details
      meeting={selected}
      onInvite={() => setInviting(true)}
      onCancel={() => setCancelling(true)}
    />
  );

  return (
    <AppShell
      active="calls"
      title="Meetings"
      back="/calls"
      fit
      frame
      phoneEnd={
        <IconButton icon="plus" label="New meeting" size={22} onClick={() => setCreating(true)} />
      }
    >
      <div className={styles.layout} data-view="meetings">
        <SectionRail current="meetings" />
        <main className={styles.main} id="meetings-main" tabIndex={-1}>
          {phone ? null : (
            <PageHead
              title="Meetings"
              text="Plan, join and review calls with several people."
              className={styles.head}
            >
              <LinkButton href="/calls" size="lg" icon="history">
                Call history
              </LinkButton>
              <Button kind="primary" size="lg" icon="plus" onClick={() => setCreating(true)}>
                New meeting
              </Button>
            </PageHead>
          )}
          <LiveCard short={phone} onDetails={phone ? undefined : () => setPicked(live.id)} />
          <section aria-labelledby="upcoming">
            <h2 id="upcoming">Upcoming</h2>
            <Rows
              meetings={meetings.filter((meeting) => !meeting.past)}
              selected={selected.id}
              onSelect={setPicked}
              phone={phone}
            />
          </section>
          <section aria-labelledby="earlier">
            <h2 id="earlier">Earlier</h2>
            <Rows
              meetings={meetings.filter((meeting) => meeting.past)}
              selected={selected.id}
              onSelect={setPicked}
              phone={phone}
            />
          </section>
        </main>
        {phone ? null : (
          <aside className={styles.details} data-meeting aria-label="Meeting details">
            {details}
          </aside>
        )}
      </div>
      {phone ? (
        <Dialog
          open={sheet}
          onClose={() => {
            setPicked(null);
            window.history.replaceState(null, '', '/calls?view=meetings');
          }}
          title="Meeting details"
        >
          <div className={styles.sheet}>{details}</div>
        </Dialog>
      ) : null}
      <NewMeeting open={creating} onClose={() => setCreating(false)} />
      <Dialog open={inviting} onClose={() => setInviting(false)} title="Invite">
        {invitees.length ? (
          <ul className={styles.people}>
            {invitees.map((id) => {
              const person = contactById(id);
              return (
                <li key={id}>
                  <Avatar face={person} size={32} />
                  <span>{person.name}</span>
                  <Button
                    aria-label={`Invite ${person.name}`}
                    onClick={() => {
                      invite(selected.id, id);
                      setInviting(false);
                      toast(`Invitation to ${person.name} is simulated.`);
                    }}
                  >
                    Invite
                  </Button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p>Everyone is already invited.</p>
        )}
      </Dialog>
      <Dialog
        open={cancelling}
        onClose={() => setCancelling(false)}
        title="Cancel meeting?"
        footer={
          <>
            <Button size="md" onClick={() => setCancelling(false)}>
              Keep meeting
            </Button>
            <Button
              kind="danger"
              size="md"
              onClick={() => {
                cancelMeeting(selected.id);
                setCancelling(false);
              }}
            >
              Cancel meeting
            </Button>
          </>
        }
      >
        <p>
          {selected.title}, {selected.when}
        </p>
      </Dialog>
    </AppShell>
  );
}

export function MeetingsPage() {
  return (
    <Suspense>
      <Meetings />
    </Suspense>
  );
}
