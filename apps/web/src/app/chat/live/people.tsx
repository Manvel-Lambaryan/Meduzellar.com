'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { Avatar, toneOf } from '../avatar';
import { Icon } from '../icons';
import styles from '../chat.module.css';
import { usernamePattern, type PersonView } from './api';
import { useMessenger } from './messenger-state';

/**
 * The messaging profile: the only details other people can find (username and display
 * name). Email and phone are never part of it.
 */
export function ProfileSetup({ onDone }: { onDone?: () => void }) {
  const { saveProfile } = useMessenger();
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const usernameId = useId();
  const nameId = useId();
  const hintId = useId();
  const errorId = useId();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const handle = username.trim().replace(/^@/, '').toLowerCase();
    if (!usernamePattern.test(handle)) {
      setProblem('Use 3–32 characters: lowercase letters, numbers and _, starting with a letter.');
      return;
    }
    if (!displayName.trim()) {
      setProblem('Enter the name people will see.');
      return;
    }
    setBusy(true);
    setProblem(null);
    const result = await saveProfile({ username: handle, displayName: displayName.trim() });
    setBusy(false);
    if (result.ok) {
      onDone?.();
      return;
    }
    setProblem(
      result.error.reason === 'USERNAME_TAKEN'
        ? 'That username is taken. Try another.'
        : result.status === 429
          ? 'Too many attempts. Wait a minute and try again.'
          : result.status === 400
            ? 'Check the username and name, then try again.'
            : 'Your profile wasn’t saved. Try again.',
    );
  }

  return (
    <form className={styles.profileForm} onSubmit={(event) => void submit(event)} noValidate>
      <h2>Choose how people find you</h2>
      <p>
        People can search for your username or name to start a private chat. Your email and phone
        number are never shown.
      </p>
      <label htmlFor={usernameId}>Username</label>
      <div className={styles.handleField}>
        <span aria-hidden="true">@</span>
        <input
          id={usernameId}
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={33}
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          aria-describedby={`${hintId}${problem ? ` ${errorId}` : ''}`}
          aria-invalid={problem ? true : undefined}
          required
        />
      </div>
      <p id={hintId} className={styles.fieldHint}>
        3–32 characters: lowercase letters, numbers and _.
      </p>
      <label htmlFor={nameId}>Display name</label>
      <input
        id={nameId}
        name="displayName"
        autoComplete="name"
        maxLength={64}
        value={displayName}
        onChange={(event) => setDisplayName(event.target.value)}
        required
      />
      {problem ? (
        <p id={errorId} className={styles.fieldError} role="alert">
          {problem}
        </p>
      ) : null}
      <button type="submit" className={styles.primaryButton} aria-disabled={busy || undefined}>
        {busy ? 'Saving…' : 'Save and continue'}
      </button>
    </form>
  );
}

/** "New chat": find a person by username or name and open the private conversation. */
export function NewChatDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return open ? <ModalDialog onClose={onClose} /> : null;
}

/** Only in the page while open; closing it returns focus to the New chat button. */
function ModalDialog({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { phase } = useMessenger();
  const titleId = useId();

  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.showModal();
    element.querySelector<HTMLInputElement>('input')?.focus();
    return () => {
      if (element.open) element.close();
    };
  }, []);

  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className={styles.dialogBody}>
        <header className={styles.dialogHeader}>
          <h2 id={titleId}>New chat</h2>
          <button
            type="button"
            className={styles.actionButton}
            aria-label="Close"
            onClick={onClose}
          >
            <Icon name="close" />
          </button>
        </header>
        {phase === 'needs-profile' ? (
          <ProfileSetup />
        ) : phase === 'ready' ? (
          <PeopleSearch onOpened={onClose} />
        ) : (
          <p className={styles.dialogNote}>
            Private messaging isn’t available right now. Try again in a moment.
          </p>
        )}
      </div>
    </dialog>
  );
}

function PeopleSearch({ onOpened }: { onOpened: () => void }) {
  const router = useRouter();
  const { searchPeople, openWith } = useMessenger();
  const [query, setQuery] = useState('');
  const [state, setState] = useState<
    | { kind: 'idle' }
    | { kind: 'loading' }
    | { kind: 'error'; text: string }
    | { kind: 'results'; items: PersonView[]; nextCursor: string | null; q: string }
  >({ kind: 'idle' });
  const [opening, setOpening] = useState<string | null>(null);
  const fieldId = useId();
  const hintId = useId();
  const term = query.trim().replace(/^@/, '');

  useEffect(() => {
    if (term.length < 3) {
      setState({ kind: 'idle' });
      return;
    }
    let cancelled = false;
    setState({ kind: 'loading' });
    const timer = window.setTimeout(() => {
      void searchPeople(term).then((result) => {
        if (cancelled) return;
        if (result.ok)
          setState({
            kind: 'results',
            items: result.data.items,
            nextCursor: result.data.nextCursor,
            q: term,
          });
        else
          setState({
            kind: 'error',
            text:
              result.status === 429
                ? 'Too many searches. Wait a minute and try again.'
                : 'Search isn’t working right now. Try again.',
          });
      });
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [term, searchPeople]);

  async function more() {
    if (state.kind !== 'results' || !state.nextCursor) return;
    const result = await searchPeople(state.q, state.nextCursor);
    if (result.ok)
      setState({
        ...state,
        items: [...state.items, ...result.data.items],
        nextCursor: result.data.nextCursor,
      });
  }

  async function open(person: PersonView) {
    setOpening(person.accountId);
    const result = await openWith(person.accountId);
    setOpening(null);
    if (result.ok) {
      onOpened();
      router.push(`/chat/${result.data.conversation.id}`);
    } else
      setState({
        kind: 'error',
        text:
          result.error.reason === 'PROFILE_REQUIRED'
            ? 'Set up your profile first.'
            : 'You can’t start a chat with this person.',
      });
  }

  return (
    <div className={styles.peopleSearch}>
      <label htmlFor={fieldId} className={styles.visuallyHidden}>
        Search people
      </label>
      <div className={styles.sidebarSearch}>
        <Icon name="search" />
        <input
          id={fieldId}
          type="search"
          placeholder="Search by username or name"
          autoComplete="off"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          aria-describedby={hintId}
        />
      </div>
      <p id={hintId} className={styles.fieldHint}>
        Type at least 3 characters. Only people who chose to be found appear here.
      </p>
      <div role="status" aria-live="polite" className={styles.peopleState}>
        {state.kind === 'loading'
          ? 'Searching…'
          : state.kind === 'error'
            ? state.text
            : state.kind === 'results' && !state.items.length
              ? 'No one found. Check the spelling, or try their username.'
              : state.kind === 'results'
                ? `${state.items.length}${state.nextCursor ? '+' : ''} found`
                : ''}
      </div>
      {state.kind === 'results' && state.items.length ? (
        <ul className={styles.people}>
          {state.items.map((person) => (
            <li key={person.accountId}>
              <Avatar name={person.displayName} tone={toneOf(person.displayName)} />
              <span className={styles.personText}>
                <span className={styles.itemName}>{person.displayName}</span>
                <span className={styles.username}>@{person.username}</span>
              </span>
              <button
                type="button"
                className={styles.primaryButton}
                aria-label={`Message ${person.displayName}`}
                aria-disabled={opening !== null || undefined}
                onClick={() => opening === null && void open(person)}
              >
                {opening === person.accountId ? 'Opening…' : 'Message'}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {state.kind === 'results' && state.nextCursor ? (
        <button type="button" className={styles.loadOlder} onClick={() => void more()}>
          Show more
        </button>
      ) : null}
    </div>
  );
}
