'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  applyRegistrationChoice,
  choicePostponed,
  home,
  network,
  onboardingStatus,
  postponeChoice,
  type OnboardingStatus,
} from '../../components/professional-profile';
import { api, generalMessage } from './api';
import styles from './auth.module.css';

/**
 * Optional professional profile offer on an active account (B-03a). Right after activation a
 * new User goes straight to onboarding; everyone else gets a choice that blocks nothing.
 */
export function ProfileInvitation({ justActivated }: { justActivated: boolean }) {
  const router = useRouter();
  const [status, setStatus] = useState<OnboardingStatus | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let current = true;
    void onboardingStatus().then((answer) => {
      if (!current) return;
      // Development: a Google or GitHub sign-in ends on this page; move on to the marketplace.
      const mustChoose = answer?.audience === 'UNDECIDED' && !choicePostponed();
      const firstRun = justActivated && answer?.state === 'NOT_STARTED';
      if (home !== '/' && !mustChoose && !firstRun) return router.replace(home);
      if (!answer) return;
      if (justActivated && answer.audience === 'INDIVIDUAL' && answer.state === 'NOT_STARTED') {
        void applyRegistrationChoice().finally(() => router.replace('/onboarding'));
        return;
      }
      if (answer.audience === 'UNDECIDED' && choicePostponed()) return;
      setStatus(answer);
    });
    return () => {
      current = false;
    };
  }, [justActivated, router]);

  async function choose(intent: 'USER' | 'OFFICE') {
    setBusy(true);
    const result = await api('account/intent', { body: { intent } });
    setBusy(false);
    if (!result.ok) {
      setMessage(generalMessage(result.error));
      return;
    }
    if (intent === 'USER') router.push('/onboarding');
    else setStatus(null);
  }

  async function decline() {
    setBusy(true);
    const result = await api(network('me/profile/onboarding'), { body: { action: 'skip' } });
    setBusy(false);
    if (result.ok) setStatus(null);
    else setMessage(generalMessage(result.error));
  }

  if (!status || status.audience === 'OFFICE') return null;

  if (status.audience === 'UNDECIDED') {
    return (
      <div className={styles.form}>
        <p className={styles.notice}>
          How will you use Meduzellar? This choice can’t be changed later.
        </p>
        <button
          type="button"
          className={styles.primary}
          disabled={busy}
          onClick={() => void choose('USER')}
        >
          As an individual (User)
        </button>
        <button
          type="button"
          className={styles.primary}
          disabled={busy}
          onClick={() => void choose('OFFICE')}
        >
          As an organization (Office)
        </button>
        <button
          type="button"
          className={styles.textButton}
          onClick={() => {
            postponeChoice();
            setStatus(null);
          }}
        >
          Not now
        </button>
        <p className={styles.status} role="status">
          {message}
        </p>
      </div>
    );
  }

  if (status.state === 'NOT_STARTED') {
    return (
      <div className={styles.form}>
        <p className={styles.notice}>
          Define your professional identity: your directions, specializations and skills. It’s
          optional and private.
        </p>
        <Link href="/onboarding" className={styles.inlineLink}>
          Set up professional profile
        </Link>
        <button
          type="button"
          className={styles.textButton}
          disabled={busy}
          onClick={() => void decline()}
        >
          Not now
        </button>
        <p className={styles.status} role="status">
          {message}
        </p>
      </div>
    );
  }

  return (
    <p className={styles.switch}>
      <Link href="/onboarding" className={styles.inlineLink}>
        {status.state === 'IN_PROGRESS'
          ? 'Continue your professional profile'
          : 'Edit professional profile'}
      </Link>
    </p>
  );
}
