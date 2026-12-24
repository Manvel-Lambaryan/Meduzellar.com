'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from '../../../components/shell/toast';
import { Area, Button, Dialog, LinkButton } from '../../../components/shell/ui';
import { applyTo, jobs, type Job } from '../../../demo/jobs';
import { myProfile } from '../../../demo/profiles';
import styles from './jobs.module.css';

/** Apply now, with the one step the page promises: nothing is sent before the person sends it. */
export function ApplyButton({ job, size = 'lg' }: { job: Job; size?: 'lg' | undefined }) {
  const router = useRouter();
  const { applied } = jobs.use();
  const { cv } = myProfile.use();
  const [open, setOpen] = useState(false);
  const [withCv, setWithCv] = useState(true);
  const [note, setNote] = useState('');
  const close = () => setOpen(false);
  if (applied.includes(job.id))
    return (
      <LinkButton kind="primary" size={size} href="/jobs/applications">
        View application
      </LinkButton>
    );
  return (
    <>
      <Button kind="primary" size={size} onClick={() => setOpen(true)}>
        Apply now
      </Button>
      <Dialog
        open={open}
        onClose={close}
        title={`Apply for ${job.title}`}
        footer={
          <>
            <Button onClick={close}>Cancel</Button>
            <Button
              kind="primary"
              onClick={() => {
                close();
                applyTo(job.id);
                toast('Application sent. Follow it in My applications.');
                router.push('/jobs/applications');
              }}
            >
              Send application
            </Button>
          </>
        }
      >
        <p>
          {job.company.name} sees only the CV and answers you choose to send. This is a sample, so
          nothing leaves this preview.
        </p>
        <label className={styles.check}>
          <input
            type="checkbox"
            checked={withCv && Boolean(cv)}
            disabled={!cv}
            onChange={(event) => setWithCv(event.target.checked)}
          />
          {cv ? `Send ${cv}` : 'No CV on your profile'}
        </label>
        <Area
          label="Message to the employer (optional)"
          rows={3}
          value={note}
          maxLength={600}
          onChange={(event) => setNote(event.target.value)}
        />
      </Dialog>
    </>
  );
}
