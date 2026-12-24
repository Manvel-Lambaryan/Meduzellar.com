'use client';

/** "Ready to join?" (PDF 7.12): a simulated preview; no camera or microphone is asked for. */
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { AppShell } from '../../../../components/shell/app-shell';
import { Icon } from '../../../../components/shell/icons';
import { Avatar, Button, Crumbs } from '../../../../components/shell/ui';
import { joinMeeting, openingRoute } from '../../../../demo/calls';
import { liveMeeting } from '../../../../demo/call-data';
import { useMeetings } from '../../../../demo/meetings';
import { me } from '../../../../demo/people';
import styles from '../calls.module.css';

export function JoinMeeting() {
  const router = useRouter();
  const asked = useSearchParams().get('meeting');
  const meetings = useMeetings();
  const [microphone, setMicrophone] = useState(true);
  const [camera, setCamera] = useState(false);
  const meeting = meetings.find((entry) => entry.id === asked);
  const sync = asked === liveMeeting.id;
  const summary = sync
    ? `${liveMeeting.title}, happening now`
    : meeting
      ? `${meeting.title}, ${meeting.when}`
      : 'Interview with Lumen Labs, Thursday 10:30';
  const join = () => {
    openingRoute('/calls');
    joinMeeting(
      sync ? liveMeeting.title : (meeting?.title ?? 'Interview with Lumen Labs'),
      sync ? liveMeeting.people : meeting?.people.length ? meeting.people : ['leo-kim'],
      { muted: !microphone, camera },
    );
    router.push('/calls?view=meetings');
  };
  return (
    <AppShell active="calls" title="Join meeting" back="/calls?view=meetings" bare>
      <div className={styles.join}>
        <Crumbs
          items={[{ label: 'Calls & Meetings', href: '/calls' }, { label: 'Join meeting' }]}
        />
        <div className={styles.preview} data-camera={camera || undefined}>
          <Avatar face={me} size={120} />
          <span>Preview, simulated</span>
          <span>{microphone ? 'Microphone on' : 'Microphone off'}</span>
        </div>
        <div className={styles.ready}>
          <h1>Ready to join?</h1>
          <p>{summary}</p>
          <div className={styles.toggles}>
            <button
              type="button"
              aria-label="Mute microphone"
              aria-pressed={!microphone}
              onClick={() => setMicrophone((on) => !on)}
            >
              <Icon name={microphone ? 'mic' : 'micOff'} size={20} />
            </button>
            <button
              type="button"
              aria-label="Camera"
              aria-pressed={camera}
              onClick={() => setCamera((on) => !on)}
            >
              <Icon name="video" size={20} />
            </button>
          </div>
          <p className={styles.privacy}>
            <Icon name="lock" size={16} />
            This concept never asks for camera or microphone access.
          </p>
          <Button kind="primary" size="lg" wide onClick={join}>
            Join now
          </Button>
          <Link href="/calls?view=meetings" className={styles.backLink}>
            Back to meetings
          </Link>
        </div>
      </div>
    </AppShell>
  );
}
