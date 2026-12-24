'use client';

/** Help & support: answers, and the caller's support tickets. */
import { useState } from 'react';
import { Icon, type IconName } from '../../components/shell/icons';
import { BottomBar, Button, Field, Tag, type Tone } from '../../components/shell/ui';
import { CaseDialog, NewCase } from '../../components/support/dialogs';
import { useCases } from '../../components/support/use-cases';
import type { Ticket } from '../../demo/support';
import { PanelHead } from './panel';
import { Loading } from './parts';
import s from './settings.module.css';

const questions = [
  [
    'How do I download a product I bought?',
    'Open Library, choose the purchase and use Download. Access is granted only after the payment is confirmed.',
  ],
  [
    'How do I change my email?',
    'In Settings, under Personal info, choose Change next to your email and confirm the new address with the code we send.',
  ],
  [
    'How does publishing a shop work?',
    'You edit and save drafts in Shop Studio. Visitors see your changes only after you choose Publish.',
  ],
  ['Who can see my CV?', 'Only an employer you apply to, and only the version you choose.'],
  [
    'Can I use AI translation in calls today?',
    'Not yet. Translated calls are a preview: the simulated call shows how consent and captions will work.',
  ],
] as const;

const look: Record<Ticket['state'], { tone: Tone; icon: IconName }> = {
  Open: { tone: 'warn', icon: 'clock' },
  Answered: { tone: 'ok', icon: 'check' },
  Closed: { tone: 'plain', icon: 'lock' },
};

/** "11 Dec" reads "Dec 11" here; relative times stay as they are. */
const day = (value: string) => value.replace(/^(\d{1,2}) ([A-Z][a-z]{2})$/, '$2 $1');

export function Help() {
  const cases = useCases();
  const [query, setQuery] = useState('');
  const [writing, setWriting] = useState(false);
  const [reading, setReading] = useState<Ticket | null>(null);
  const words = query.trim().toLowerCase();
  const found = questions.filter(([q, a]) => `${q} ${a}`.toLowerCase().includes(words));
  const newTicket = (
    <Button kind="primary" icon="plus" onClick={() => setWriting(true)}>
      New ticket
    </Button>
  );
  return (
    <>
      <PanelHead
        title="Help & support"
        text="Answers to common questions, and your support tickets."
      />
      <Field
        className={s.helpSearch}
        label="Search help"
        quiet
        icon="search"
        type="search"
        placeholder="Search help"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <div className={s.help}>
        <section aria-labelledby="questions">
          <h2 id="questions">Common questions</h2>
          {found.length ? (
            found.map(([question, answer], index) => (
              <details key={question} open={index === 0}>
                <summary>
                  {question}
                  <Icon name="chevronDown" size={16} />
                </summary>
                <p>{answer}</p>
              </details>
            ))
          ) : (
            <p className={s.partNote}>No matching questions.</p>
          )}
        </section>
        <section aria-labelledby="tickets">
          <div className={s.ticketsHead}>
            <h2 id="tickets">Your tickets</h2>
            <span className={s.deskOnly}>{newTicket}</span>
          </div>
          {cases.state === 'loading' ? (
            <Loading />
          ) : cases.state === 'error' ? (
            <p className={s.liveProblem} role="alert">
              <Icon name="info" />
              <span>{cases.message}</span>
              <button type="button" onClick={() => void cases.retry()}>
                Try again
              </button>
            </p>
          ) : cases.tickets.length ? (
            <ul className={s.tickets} aria-label="Your support tickets">
              {cases.tickets.map((ticket) => (
                <li key={ticket.id}>
                  <span className={s.ticketId}>{ticket.id}</span>
                  <strong>{ticket.subject}</strong>
                  <span className={s.ticketMeta}>
                    {ticket.category}, <span className={s.deskOnly}>updated </span>
                    {day(ticket.when)}
                  </span>
                  <Tag tone={look[ticket.state].tone} className={s.ticketState}>
                    <Icon name={look[ticket.state].icon} size={14} />
                    {ticket.state}
                  </Tag>
                  <Button kind="link" onClick={() => setReading(ticket)}>
                    View
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className={s.partNote}>You have no support tickets.</p>
          )}
          <p className={s.ticketNote}>
            {cases.live
              ? 'Tickets are stored for the Meduzellar team; replies are not sent from here yet.'
              : 'Tickets are sample data. Nothing is sent from this concept.'}
          </p>
        </section>
      </div>
      <BottomBar>
        <Button kind="primary" size="lg" icon="plus" onClick={() => setWriting(true)}>
          New ticket
        </Button>
      </BottomBar>
      <NewCase cases={cases} noun="ticket" open={writing} onClose={() => setWriting(false)} />
      <CaseDialog ticket={reading} onClose={() => setReading(null)} />
    </>
  );
}
