'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from '../../../../components/shell/toast';
import { Area, Button, Dialog, PageHead, Select, Tag } from '../../../../components/shell/ui';
import { can, problem, studio, type Feedback, type Role, type StudioError } from '../api';
import { date, Panel, Resource, Status, Table } from '../parts';
import { useStudio } from '../shell';
import { useLoad } from '../use-load';
import styles from '../ai-studio.module.css';

const kinds = { up: 'Good', down: 'Not helpful', incorrect: 'Incorrect', poor: 'Poor quality' };

function Review({
  item,
  role,
  onDone,
  onClose,
}: {
  item: Feedback;
  role: Role;
  onDone: () => void;
  onClose: () => void;
}) {
  const router = useRouter();
  const [status, setStatus] = useState<Feedback['status']>(
    item.status === 'new' ? 'reviewing' : item.status,
  );
  const [note, setNote] = useState(item.note);
  const [correction, setCorrection] = useState(item.correction ?? '');
  const [busy, setBusy] = useState(false);
  const editable = can(role, 'editor');

  const save = async (): Promise<boolean> => {
    const result = await studio(`feedback/${item.id}`, {
      method: 'PUT',
      body: { status, note: note.trim(), correction: correction.trim() || null },
    });
    if (!result.ok) toast(problem(result.error as StudioError));
    return result.ok;
  };
  const make = async (target: 'answer' | 'article') => {
    setBusy(true);
    if (await save()) {
      const result = await studio<{ id: string }>(`feedback/${item.id}/${target}`, { body: {} });
      if (result.ok) {
        toast('Draft created. Review it, then publish.');
        router.push(
          `/ai-studio/${target === 'answer' ? 'answers' : 'knowledge'}?id=${result.data.id}`,
        );
      } else toast(problem(result.error as StudioError));
    }
    setBusy(false);
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={`${kinds[item.kind]} · ${date(item.createdAt)}`}
      wide
      footer={
        <>
          <Button onClick={onClose}>Close</Button>
          {editable ? (
            <Button
              kind="primary"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                if (await save()) {
                  toast('Review saved.');
                  onDone();
                  onClose();
                }
                setBusy(false);
              }}
            >
              Save review
            </Button>
          ) : null}
        </>
      }
    >
      <div className={styles.stack}>
        <h3>Question</h3>
        <p className={styles.answerText}>{item.question}</p>
        <h3>Answer</h3>
        <p className={styles.answerText}>{item.answer}</p>
        {item.comment ? (
          <>
            <h3>Their note</h3>
            <p className={styles.answerText}>{item.comment}</p>
          </>
        ) : null}
        {item.sources.length ? (
          <p className={styles.meta}>
            Sources:{' '}
            {item.sources.map((source) => (
              <Link key={source.id} href={`/ai-studio/knowledge?id=${source.id}`}>
                {source.title}
              </Link>
            ))}
          </p>
        ) : null}
        <fieldset className={styles.form} disabled={!editable}>
          <Select
            label="Status"
            value={status}
            options={['new', 'reviewing', 'resolved', 'dismissed'] as const}
            onChange={setStatus}
          />
          <Area
            label="Correct answer"
            rows={4}
            maxLength={8000}
            value={correction}
            onChange={(event) => setCorrection(event.target.value)}
          />
          <Area
            label="Reviewer note"
            rows={2}
            maxLength={1000}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        </fieldset>
        {editable ? (
          <div className={styles.actions}>
            <Button disabled={busy} onClick={() => void make('answer')}>
              Create approved answer
            </Button>
            <Button disabled={busy || !correction.trim()} onClick={() => void make('article')}>
              Create knowledge article
            </Button>
            {item.answerId ? (
              <Link href={`/ai-studio/answers?id=${item.answerId}`}>Open the created answer</Link>
            ) : null}
          </div>
        ) : null}
      </div>
    </Dialog>
  );
}

export function FeedbackCenter() {
  const { role } = useStudio();
  const [status, setStatus] = useState('new');
  const [kind, setKind] = useState('all');
  const [open, setOpen] = useState<Feedback | null>(null);
  const query = new URLSearchParams(
    Object.entries({ status, kind }).filter(([, v]) => v !== 'all'),
  );
  const feedback = useLoad<{ feedback: Feedback[] }>(`feedback${query.size ? `?${query}` : ''}`);
  return (
    <>
      <PageHead
        title="Feedback Center"
        text="What people chose to send. Reviews never train a model; they become answers or articles you publish."
      />
      <Panel>
        <div className={styles.filters}>
          <Select
            label="Status"
            value={status}
            options={['all', 'new', 'reviewing', 'resolved', 'dismissed']}
            onChange={setStatus}
          />
          <Select
            label="Kind"
            value={kind}
            options={[
              { id: 'all', label: 'All' },
              ...Object.entries(kinds).map(([id, label]) => ({ id, label })),
            ]}
            onChange={setKind}
          />
        </div>
        <Resource of={feedback}>
          {(data) => (
            <Table
              label="Feedback"
              rows={data.feedback}
              keyOf={(f) => f.id}
              empty="Nothing here."
              columns={[
                {
                  name: 'Question',
                  wide: true,
                  cell: (f) => (
                    <button type="button" className={styles.linkButton} onClick={() => setOpen(f)}>
                      {f.question.slice(0, 160)}
                    </button>
                  ),
                },
                {
                  name: 'Kind',
                  cell: (f) => <Tag tone={f.kind === 'up' ? 'ok' : 'warn'}>{kinds[f.kind]}</Tag>,
                },
                { name: 'Language', cell: (f) => f.language },
                { name: 'Status', cell: (f) => <Status value={f.status} /> },
                { name: 'Sent', cell: (f) => date(f.createdAt) },
              ]}
            />
          )}
        </Resource>
      </Panel>
      {open ? (
        <Review
          key={open.id}
          item={open}
          role={role}
          onDone={() => void feedback.reload()}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </>
  );
}
