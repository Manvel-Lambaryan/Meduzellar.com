'use client';

/** Call history (PDF 7.1). Phones open on what is coming up, with the history one tap away. */
import Link from 'next/link';
import { useState } from 'react';
import { AppShell } from '../../../components/shell/app-shell';
import { SectionRail } from '../../../components/shell/section-rail';
import { Icon, type IconName } from '../../../components/shell/icons';
import {
  Avatar,
  Button,
  Chips,
  Empty,
  Field,
  LinkButton,
  PageHead,
} from '../../../components/shell/ui';
import { usePhone } from '../../../components/shell/account-menu';
import { callLog, openCallSetup, startCall } from '../../../demo/calls';
import {
  callHistory,
  callSummary,
  contactById,
  contactOrder,
  phoneUpcoming,
  type CallRecord,
} from '../../../demo/call-data';
import { useMeetings } from '../../../demo/meetings';
import { NewMeeting } from './new-meeting';
import { LiveCard } from './live-card';
import styles from './calls.module.css';

type Filter = 'All' | 'Incoming' | 'Outgoing' | 'Missed' | 'Standard' | 'AI calls';

const filters: Filter[] = ['All', 'Incoming', 'Outgoing', 'Missed', 'Standard', 'AI calls'];

const matches: Record<Filter, (record: CallRecord) => boolean> = {
  All: () => true,
  Incoming: (record) => record.direction === 'incoming',
  Outgoing: (record) => record.direction === 'outgoing',
  Missed: (record) => record.direction === 'missed',
  Standard: (record) => record.kind === 'voice',
  'AI calls': (record) => record.kind === 'ai',
};

const directionIcon: Record<CallRecord['direction'], IconName> = {
  incoming: 'phoneIn',
  outgoing: 'phoneOut',
  missed: 'phoneMissed',
};

function History({
  records,
  selected,
  onSelect,
}: {
  records: CallRecord[];
  selected: string;
  onSelect: (id: string) => void;
}) {
  const days = [...new Set(records.map((record) => record.day))];
  if (!records.length) return <Empty title="No calls found" text="Try another name or filter." />;
  return (
    <>
      {days.map((day) => (
        <section key={day} className={styles.day} aria-label={day}>
          <h2>{day}</h2>
          <ul>
            {records
              .filter((record) => record.day === day)
              .map((record) => {
                const person = contactById(record.personId);
                return (
                  <li
                    key={record.id}
                    className={styles.row}
                    data-selected={selected === record.id || undefined}
                  >
                    <button
                      type="button"
                      className={styles.rowMain}
                      aria-pressed={selected === record.id}
                      onClick={() => onSelect(record.id)}
                    >
                      <Avatar face={person} size={40} />
                      <span>
                        <strong>{person.name}</strong>
                        <span data-missed={record.direction === 'missed' || undefined}>
                          <Icon name={directionIcon[record.direction]} size={14} />
                          {callSummary(record)}
                        </span>
                      </span>
                      <time>{record.time}</time>
                    </button>
                    <Link
                      href="/chat"
                      className={styles.round}
                      aria-label={`Message ${person.name}`}
                    >
                      <Icon name="chats" size={16} />
                    </Link>
                    <button
                      type="button"
                      className={styles.round}
                      aria-label={`Call ${person.name}`}
                      onClick={() => startCall(record.personId, record.kind)}
                    >
                      <Icon name="phone" size={16} />
                    </button>
                  </li>
                );
              })}
          </ul>
        </section>
      ))}
    </>
  );
}

export function CallsPage() {
  const phone = usePhone();
  const { added } = callLog.use();
  const records = [...added, ...callHistory];
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('All');
  const [selectedId, setSelected] = useState('c1');
  const [tab, setTab] = useState<'Upcoming' | 'History'>('Upcoming');
  const [creating, setCreating] = useState(false);
  const meetings = useMeetings();
  const shown = records.filter(
    (record) =>
      matches[filter](record) &&
      contactById(record.personId).name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const selected = records.find((record) => record.id === selectedId) ?? records[0]!;
  const person = contactById(selected.personId);

  const search = (
    <>
      <Field
        label="Search by name"
        quiet
        icon="search"
        type="search"
        placeholder="Search by name"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        className={styles.search}
      />
      <Chips label="Filter calls" options={filters} value={filter} onChange={setFilter} />
    </>
  );

  return (
    <AppShell active="calls" title="Calls" fit frame>
      <div className={styles.layout}>
        <SectionRail current="calls" />
        <main className={styles.main} id="calls-main" tabIndex={-1}>
          {phone ? (
            <>
              <LiveCard compact />
              <Chips
                label="Calls and meetings"
                options={['Upcoming', 'History'] as const}
                value={tab}
                onChange={setTab}
                className={styles.phoneTabs}
              />
              {tab === 'Upcoming' ? (
                <>
                  <ul className={styles.upcoming}>
                    {phoneUpcoming
                      .map((id) => meetings.find((meeting) => meeting.id === id)!)
                      .filter((meeting) => meeting.status !== 'Cancelled')
                      .concat(meetings.filter((meeting) => meeting.id.startsWith('new-')))
                      .map((meeting) => (
                        <li key={meeting.id}>
                          <Link href={`/calls?view=meetings&meeting=${meeting.id}`}>
                            <span className={styles.date}>
                              <strong>{meeting.day}</strong>
                              <span>{meeting.month}</span>
                            </span>
                            <span>
                              <strong>{meeting.title}</strong>
                              <span>
                                {meeting.time},{' '}
                                {meeting.id === 'interview'
                                  ? 'Lumen Labs with Leo Kim'
                                  : meeting.detail.charAt(0).toLowerCase() +
                                    meeting.detail.slice(1)}
                              </span>
                            </span>
                          </Link>
                        </li>
                      ))}
                  </ul>
                  <Button
                    size="lg"
                    icon="plus"
                    wide
                    className={styles.newMeeting}
                    onClick={() => setCreating(true)}
                  >
                    New meeting
                  </Button>
                </>
              ) : (
                <>
                  <div className={styles.phoneSearch}>{search}</div>
                  <History records={shown} selected="" onSelect={setSelected} />
                </>
              )}
            </>
          ) : (
            <>
              <PageHead
                title="Calls"
                text="Voice and AI-translated calls with people in Messenger. Calls here are simulated: no camera or microphone is used."
                className={styles.head}
              />
              {search}
              <History records={shown} selected={selected.id} onSelect={setSelected} />
            </>
          )}
        </main>
        {phone ? null : (
          <aside className={styles.details} aria-label="Call details">
            <h2>Call details</h2>
            <div className={styles.who}>
              <Avatar face={person} size={56} />
              <span>
                <strong>{person.name}</strong>
                <span>{callSummary(selected)}</span>
                <span>
                  {selected.day}, {selected.time}
                </span>
              </span>
            </div>
            <div className={styles.actions}>
              <Button
                kind="primary"
                size="sm"
                icon="phone"
                onClick={() => startCall(selected.personId, selected.kind)}
              >
                Call back
              </Button>
              <LinkButton href="/chat" size="sm" icon="chats">
                Message
              </LinkButton>
            </div>
            <h2>Start a call</h2>
            <ul className={styles.start}>
              {contactOrder.map((id) => {
                const contact = contactById(id);
                return (
                  <li key={id}>
                    <Avatar face={contact} size={32} />
                    <span>{contact.name}</span>
                    <button
                      type="button"
                      className={styles.round}
                      aria-label={`AI translation call with ${contact.name}`}
                      onClick={() => openCallSetup(id)}
                    >
                      <Icon name="translate" size={16} />
                    </button>
                    <button
                      type="button"
                      className={styles.round}
                      aria-label={`Start a call with ${contact.name}`}
                      onClick={() => startCall(id)}
                    >
                      <Icon name="phone" size={16} />
                    </button>
                  </li>
                );
              })}
            </ul>
          </aside>
        )}
      </div>
      <NewMeeting open={creating} onClose={() => setCreating(false)} />
    </AppShell>
  );
}
