'use client';

/** Reporting an answer (MA-DEC-044): the person chooses to send it to the team. */
import { useState } from 'react';
import { toast } from '../../../components/shell/toast';
import { Area, Button, Chips, Dialog } from '../../../components/shell/ui';
import { sendFeedback, type FeedbackKind } from './api';
import { markFeedback, type Turn } from './conversations';
import styles from './assistant.module.css';

export type Rated = { conversationId: string; turn: Turn; question: string };

export async function rate(
  { conversationId, turn, question }: Rated,
  kind: FeedbackKind,
  comment = '',
): Promise<boolean> {
  const result = await sendFeedback({
    kind,
    question,
    answer: turn.text,
    comment,
    ...(turn.sources ? { sources: turn.sources } : {}),
  });
  if (result.ok) {
    markFeedback(conversationId, turn.id, kind);
    toast('Thanks. The question and answer were sent to the Meduzellar team.');
  } else {
    toast(
      result.status === 429
        ? 'You’ve sent a lot of feedback. Try again later.'
        : 'Your feedback couldn’t be sent. Try again.',
    );
  }
  return result.ok;
}

export function ReportDialog({ rated, onClose }: { rated: Rated | null; onClose: () => void }) {
  const [kind, setKind] = useState<Exclude<FeedbackKind, 'up'>>('down');
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const close = () => {
    setKind('down');
    setComment('');
    onClose();
  };
  return (
    <Dialog
      open={rated !== null}
      onClose={close}
      title="Report this answer"
      footer={
        <>
          <Button onClick={close}>Cancel</Button>
          <Button
            kind="primary"
            disabled={busy}
            onClick={() => {
              if (!rated) return;
              setBusy(true);
              void rate(rated, kind, comment.trim()).then((sent) => {
                setBusy(false);
                if (sent) close();
              });
            }}
          >
            Send report
          </Button>
        </>
      }
    >
      <div className={styles.report}>
        <Chips
          label="What was wrong"
          options={[
            { id: 'down', label: 'Not helpful' },
            { id: 'incorrect', label: 'Incorrect' },
            { id: 'poor', label: 'Poor quality' },
          ]}
          value={kind}
          onChange={setKind}
        />
        <Area
          label="What should it have said? (optional)"
          maxLength={1000}
          rows={3}
          value={comment}
          onChange={(event) => setComment(event.target.value)}
        />
        <p>
          Your question, this answer and your note are sent to the Meduzellar team, who read them to
          improve the assistant. Nothing is used to train a model.
        </p>
      </div>
    </Dialog>
  );
}
