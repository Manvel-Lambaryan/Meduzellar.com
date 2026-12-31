'use client';

import Link from 'next/link';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Avatar } from '../avatar';
import { Icon } from '../icons';
import styles from '../chat.module.css';
import { call, type PersonCard, type PersonView } from './api';
import { useUploads } from './media';
import { presenceText } from './thread';

type CardState =
  | { kind: 'loading' }
  | { kind: 'ready'; person: PersonCard }
  | { kind: 'missing' }
  | { kind: 'error'; text: string };

const accountTypes = { INDIVIDUAL: 'Individual', OFFICE: 'Organization' } as const;

/**
 * Another person's Messenger profile (MA-DEC-034), read from the server each time it opens:
 * their name, username, account type, presence when they are a contact, and the professional
 * details they chose to share. Nothing is invented for missing details.
 */
export function PersonProfileDialog({
  person,
  onClose,
  onMessage,
}: {
  /** What the opener already knows, shown while the card loads. */
  person: PersonView;
  onClose: () => void;
  /** Offered when there is no conversation yet; opens or creates it. */
  onMessage?: ((person: PersonView) => void) | undefined;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  // Leaving Chat would stop files that are still on their way, so the profile opens beside it.
  const sending = useUploads().some((item) => !item.messageId);
  const [state, setState] = useState<CardState>({ kind: 'loading' });

  const load = useCallback(
    (signal?: AbortSignal) => {
      setState({ kind: 'loading' });
      void call<{ person: PersonCard }>(
        `messenger/people/${encodeURIComponent(person.accountId)}`,
        signal ? { signal } : {},
      ).then((result) => {
        if (signal?.aborted) return;
        if (result.ok) setState({ kind: 'ready', person: result.data.person });
        else if (result.status === 404) setState({ kind: 'missing' });
        else
          setState({
            kind: 'error',
            text:
              result.status === 429
                ? 'Too many requests. Wait a moment and try again.'
                : 'This profile didn’t load.',
          });
      });
    },
    [person.accountId],
  );

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (!element.open) element.showModal();
    return () => {
      if (element.open) element.close();
    };
  }, []);

  const shown = state.kind === 'ready' ? state.person : person;

  return (
    <dialog
      ref={dialog}
      className={`${styles.dialog} ${styles.personDialog}`}
      aria-labelledby={titleId}
      aria-busy={state.kind === 'loading' || undefined}
      data-testid="person-profile"
      // React's development double mount closes and reopens the dialog; the close event it
      // queued arrives after the reopen. Only a dialog that is really closed closes the panel.
      onClose={(event) => {
        if (!event.currentTarget.open) onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className={styles.dialogBody}>
        <header className={styles.dialogHeader}>
          <span />
          <button
            type="button"
            className={styles.actionButton}
            aria-label="Close"
            onClick={onClose}
          >
            <Icon name="close" />
          </button>
        </header>
        <div className={styles.personHero}>
          <Avatar
            name={shown.displayName}
            size="large"
            online={state.kind === 'ready' && state.person.presence?.online}
          />
          <h2 id={titleId}>{shown.displayName}</h2>
          <p className={styles.username}>@{shown.username}</p>
          {state.kind === 'ready' ? <PersonFacts person={state.person} /> : null}
        </div>

        {state.kind === 'loading' ? (
          <p className={styles.dialogNote} role="status">
            Loading profile…
          </p>
        ) : state.kind === 'missing' ? (
          <p className={styles.dialogNote} role="status">
            This profile isn’t available. The person may have hidden it or left Meduzellar.
          </p>
        ) : state.kind === 'error' ? (
          <div className={styles.personError} role="alert">
            <p className={styles.dialogNote}>{state.text}</p>
            <button type="button" className={styles.loadOlder} onClick={() => load()}>
              Try again
            </button>
          </div>
        ) : (
          <Professional person={state.person} />
        )}

        {state.kind === 'ready' ? (
          <div className={styles.personActions}>
            <Link
              href={`/network/profiles/${state.person.accountId}`}
              className={styles.loadOlder}
              target={sending ? '_blank' : undefined}
              data-testid="network-profile-link"
            >
              View Network profile
            </Link>
            {state.person.conversationId ? (
              <Link
                href={`/chat/${state.person.conversationId}`}
                className={styles.primaryButton}
                onClick={onClose}
              >
                Open chat
              </Link>
            ) : onMessage ? (
              <button
                type="button"
                className={styles.primaryButton}
                onClick={() => onMessage(state.person)}
              >
                Message
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </dialog>
  );
}

function PersonFacts({ person }: { person: PersonCard }) {
  const facts: string[] = [];
  if (person.accountType) facts.push(accountTypes[person.accountType]);
  if (person.presence)
    facts.push(
      presenceText({
        ...person,
        online: person.presence.online,
        lastSeenAt: person.presence.lastSeenAt,
      }),
    );
  if (person.blockedByMe) facts.push('Blocked');
  return (
    <>
      {facts.length ? (
        <p className={styles.personFacts} data-testid="person-facts">
          {person.presence ? (
            <span
              className={styles.statusDot}
              data-online={person.presence.online || undefined}
              aria-hidden="true"
            />
          ) : null}
          {facts.join(' · ')}
        </p>
      ) : null}
      {person.presence ? null : (
        <p className={styles.fieldHint}>Online status is shown to people you chat with.</p>
      )}
    </>
  );
}

function Professional({ person }: { person: PersonCard }) {
  const shared = person.professional;
  const hasAny = shared && (shared.status || shared.specializations.length || shared.skills.length);
  return (
    <section className={styles.personSection} aria-label="Professional details">
      <h3>Professional</h3>
      {hasAny ? (
        <dl className={styles.personDetails}>
          {shared.status ? (
            <div>
              <dt>Status</dt>
              <dd>{shared.status.label}</dd>
            </div>
          ) : null}
          {shared.specializations.length ? (
            <div>
              <dt>Specializations</dt>
              <dd>
                <ul className={styles.personChips}>
                  {shared.specializations.map((item) => (
                    <li key={item.code} data-primary={item.primary || undefined}>
                      {item.label}
                      {item.level ? ` · ${item.level.label}` : ''}
                    </li>
                  ))}
                </ul>
              </dd>
            </div>
          ) : null}
          {shared.skills.length ? (
            <div>
              <dt>Skills</dt>
              <dd>
                <ul className={styles.personChips}>
                  {shared.skills.map((item) => (
                    <li key={item.code}>{item.label}</li>
                  ))}
                </ul>
              </dd>
            </div>
          ) : null}
        </dl>
      ) : (
        <p className={styles.dialogNote}>No professional details shared.</p>
      )}
    </section>
  );
}
