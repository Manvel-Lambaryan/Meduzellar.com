'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Icon } from '../../../components/shell/icons';
import { Button, LinkButton, cx, ui } from '../../../components/shell/ui';
import { myProfile, myRepositories } from '../../../demo/profiles';
import { toggled } from '../../../demo/store';
import { NetworkFrame } from './frame';
import styles from './profile.module.css';

type Term = { yes: boolean; title: string; text: string };
type Flow = {
  title: string;
  text: string;
  steps: [string, string, string];
  terms: Term[];
  note: string;
  go: string;
  items: { id: string; text: string }[];
  empty: string;
  finish: string;
  done: { title: string; text: string };
};

const flows: Record<'linkedin' | 'github', Flow> = {
  linkedin: {
    title: 'Import from LinkedIn',
    text: 'Bring your professional details into Meduzellar. You choose what comes across.',
    steps: ['What we read', 'Choose items', 'Done'],
    terms: [
      {
        yes: true,
        title: 'Meduzellar will read',
        text: 'Name, headline, photo, experience, education and skills.',
      },
      {
        yes: false,
        title: 'Meduzellar will not read',
        text: 'Your messages, connections or activity.',
      },
      {
        yes: false,
        title: 'Meduzellar will not post',
        text: 'Nothing is published or sent on your behalf.',
      },
    ],
    note: 'Simulated in this concept. No real LinkedIn account is accessed.',
    go: 'Continue',
    items: [
      { id: 'Headline', text: 'Product designer · marketplaces and creator tools' },
      { id: 'Experience', text: 'Product Designer, Kestrel Studio, 2023 to present' },
      { id: 'Skills', text: 'Figma, Design systems, Research' },
    ],
    empty: 'Choose at least one item.',
    finish: 'Import selected',
    done: {
      title: 'Your details are ready to review',
      text: 'The selected items are on your profile. You can change any of them.',
    },
  },
  github: {
    title: 'Connect GitHub',
    text: 'Show public repositories on your profile.',
    steps: ['Permissions', 'Choose repositories', 'Done'],
    terms: [
      {
        yes: true,
        title: 'Read public repository details',
        text: 'Name, description, language, stars and forks.',
      },
      {
        yes: false,
        title: 'No access to code or private repositories',
        text: 'Meduzellar cannot clone, change or see private work.',
      },
      {
        yes: false,
        title: 'No writing to GitHub',
        text: 'Nothing is pushed, starred or followed.',
      },
    ],
    note: 'Simulated in this concept. No real GitHub account is accessed.',
    go: 'Authorize sample account',
    items: myRepositories.map(({ name, text }) => ({ id: name, text })),
    empty: 'Choose at least one repository.',
    finish: 'Show on my profile',
    done: {
      title: 'GitHub is connected',
      text: 'The repositories you chose are in Featured work on your profile.',
    },
  },
};

/** Three simulated steps: what is read, what comes across, done. */
export function ConnectAccount({ service }: { service: 'linkedin' | 'github' }) {
  const router = useRouter();
  const flow = flows[service];
  const [step, setStep] = useState(0);
  const [chosen, setChosen] = useState(() => flow.items.map((item) => item.id));

  function forward() {
    if (step === 0) setStep(1);
    else if (step === 1) {
      myProfile.set(service === 'github' ? { repositories: chosen } : { linkedin: chosen });
      setStep(2);
    } else router.push('/network/me');
  }

  return (
    <NetworkFrame tab="me" plain title={flow.title} ownHeading back="/network/me" bare>
      <div className={styles.connect}>
        <LinkButton
          href="/network/me"
          kind="link"
          icon="back"
          className={cx(styles.backTo, ui.deskOnly)}
        >
          Back to profile
        </LinkButton>
        <h1>{flow.title}</h1>
        <p>{flow.text}</p>
        <ol className={styles.steps}>
          {flow.steps.map((label, index) => (
            <li
              key={label}
              aria-current={index === step ? 'step' : undefined}
              data-done={index < step || undefined}
            >
              <span>{index + 1}</span>
              {label}
            </li>
          ))}
        </ol>
        {step === 0 ? (
          <ul className={styles.terms}>
            {flow.terms.map((term) => (
              <li key={term.title} data-yes={term.yes || undefined}>
                <Icon name={term.yes ? 'check' : 'close'} size={18} />
                <strong>{term.title}</strong>
                <p>{term.text}</p>
              </li>
            ))}
          </ul>
        ) : step === 1 ? (
          <ul className={styles.terms}>
            {flow.items.map((item) => (
              <li key={item.id}>
                <label>
                  <input
                    type="checkbox"
                    checked={chosen.includes(item.id)}
                    onChange={() => setChosen((value) => toggled(value, item.id))}
                  />
                  <strong>{item.id}</strong>
                  <span>{item.text}</span>
                </label>
              </li>
            ))}
          </ul>
        ) : (
          <ul className={styles.terms} role="status">
            <li data-yes="true">
              <Icon name="check" size={18} />
              <strong>{flow.done.title}</strong>
              <p>{flow.done.text}</p>
            </li>
          </ul>
        )}
        <p className={styles.simulated}>
          <Icon name="info" size={14} className={ui.phoneOnly} />
          {flow.note}
        </p>
        <footer>
          {step < 2 ? (
            <LinkButton href="/network/me" size="lg">
              Cancel
            </LinkButton>
          ) : null}
          <Button
            kind="primary"
            size="lg"
            onClick={forward}
            disabled={step === 1 && !chosen.length}
          >
            {step === 0 ? flow.go : step === 1 ? flow.finish : 'Back to profile'}
          </Button>
        </footer>
      </div>
    </NetworkFrame>
  );
}
