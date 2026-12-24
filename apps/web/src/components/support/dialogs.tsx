'use client';

/** Writing a new case, and reading one. */
import { useState, type FormEvent, type ReactNode } from 'react';
import { Area, Button, Dialog, Field, Select, Tag } from '../shell/ui';
import { toast } from '../shell/toast';
import type { Ticket } from '../../demo/support';
import { topics, type useCases } from './use-cases';
import styles from './support.module.css';

export const stateTone = { Open: 'blue', Answered: 'ok', Closed: 'plain' } as const;

const names = topics.map(([, name], index) => ({ id: String(index), label: name }));

export function NewCase({
  cases,
  open,
  onClose,
  noun = 'case',
}: {
  cases: ReturnType<typeof useCases>;
  open: boolean;
  onClose: () => void;
  noun?: 'case' | 'ticket' | undefined;
}) {
  const [topic, setTopic] = useState('0');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [tried, setTried] = useState(false);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const short = (value: string, least: number) => tried && value.trim().length < least;

  async function send(event: FormEvent) {
    event.preventDefault();
    setTried(true);
    if (subject.trim().length < 3 || body.trim().length < 10 || busy) return;
    setBusy(true);
    const failed = await cases.send(Number(topic), subject.trim(), body.trim());
    setBusy(false);
    if (failed) return setProblem(`Not sent. ${failed}`);
    setSubject('');
    setBody('');
    setTried(false);
    setProblem('');
    onClose();
    toast(cases.live ? `Your ${noun} is recorded.` : 'Added to this preview. Nothing was sent.');
  }

  return (
    <Dialog open={open} onClose={onClose} title={`New ${noun}`}>
      <form className={styles.form} onSubmit={(event) => void send(event)} noValidate>
        <Select label="Topic" value={topic} options={names} onChange={setTopic} />
        <Field
          label="Subject"
          maxLength={120}
          value={subject}
          error={short(subject, 3) ? 'Write a short subject (3+ characters).' : null}
          onChange={(event) => setSubject(event.target.value)}
        />
        <Area
          label="What happened"
          rows={4}
          maxLength={4000}
          value={body}
          error={short(body, 10) ? 'Say a little more (10+ characters).' : null}
          onChange={(event) => setBody(event.target.value)}
        />
        <p className={styles.note}>
          Do not include passwords or codes.{' '}
          {cases.live
            ? `Your ${noun} is stored for the Meduzellar team; replies are not sent from here yet.`
            : 'This preview sends nothing.'}
        </p>
        {problem ? <p role="alert">{problem}</p> : null}
        <Button kind="primary" size="lg" type="submit" disabled={busy}>
          {busy ? 'Sending…' : `Send ${noun}`}
        </Button>
      </form>
    </Dialog>
  );
}

export function CaseDialog({
  ticket,
  onClose,
  children,
}: {
  ticket: Ticket | null;
  onClose: () => void;
  children?: ReactNode;
}) {
  return (
    <Dialog open={ticket !== null} onClose={onClose} title={ticket?.subject ?? 'Case'}>
      {ticket ? (
        <div className={styles.thread}>
          <p className={styles.meta}>
            <span className={styles.id}>{ticket.id}</span>
            {ticket.category}, {ticket.when}
            <Tag tone={stateTone[ticket.state]}>{ticket.state}</Tag>
          </p>
          {ticket.body ? <p>{ticket.body}</p> : null}
          {ticket.reply ? (
            <p className={styles.reply}>
              <strong>Meduzellar support</strong>
              {ticket.reply}
            </p>
          ) : (
            <p className={styles.note}>No reply yet.</p>
          )}
          {children}
        </div>
      ) : null}
    </Dialog>
  );
}
