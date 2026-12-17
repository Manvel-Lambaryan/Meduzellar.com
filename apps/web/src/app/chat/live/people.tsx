'use client';

import { useRouter } from 'next/navigation';
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { Avatar, toneOf } from '../avatar';
import { Icon } from '../icons';
import styles from '../chat.module.css';
import { usernamePattern, type PersonView, type Result } from './api';
import { PersonProfileDialog } from './person-profile';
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
    if (!element.open) element.showModal();
    return () => {
      if (element.open) element.close();
    };
  }, []);

  // Also when the field appears after the dialog: opened before messaging had loaded.
  useLayoutEffect(() => {
    dialog.current?.querySelector<HTMLInputElement>('input')?.focus();
  }, [phase]);

  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby={titleId}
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
            {phase === 'loading'
              ? 'Loading…'
              : 'Private messaging isn’t available right now. Try again in a moment.'}
          </p>
        )}
      </div>
    </dialog>
  );
}

export type PeopleSearchState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'error'; text: string }
  | { kind: 'results'; items: PersonView[]; nextCursor: string | null; q: string };

/** What is sent: trimmed, single spaces, without a leading "@" (the server lowercases). */
export const searchTerm = (query: string) => query.trim().replace(/^@/, '').replace(/\s+/g, ' ');

const searchError = (status: number) =>
  status === 429
    ? 'Too many searches. Wait a moment and try again.'
    : 'Search temporarily unavailable.';

/**
 * Autocomplete over real accounts (MA-DEC-027): from one character, 250 ms after typing
 * pauses. Each new term aborts the request before it, and an answer for an older term is
 * never shown.
 */
export function usePeopleSearch(query: string, enabled = true) {
  const { searchPeople } = useMessenger();
  const term = enabled ? searchTerm(query) : '';
  const [state, setState] = useState<PeopleSearchState>({ kind: 'idle' });
  const latest = useRef('');

  useEffect(() => {
    latest.current = term;
    if (!term) {
      setState({ kind: 'idle' });
      return;
    }
    const controller = new AbortController();
    setState({ kind: 'loading' });
    const timer = window.setTimeout(() => {
      void searchPeople(term, undefined, controller.signal).then((result) => {
        if (controller.signal.aborted || latest.current !== term) return;
        setState(
          result.ok
            ? {
                kind: 'results',
                items: result.data.items,
                nextCursor: result.data.nextCursor,
                q: term,
              }
            : { kind: 'error', text: searchError(result.status) },
        );
      });
    }, 250);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [term, searchPeople]);

  const more = useCallback(async () => {
    if (state.kind !== 'results' || !state.nextCursor) return;
    const result: Result<{ items: PersonView[]; nextCursor: string | null }> = await searchPeople(
      state.q,
      state.nextCursor,
    );
    if (latest.current !== state.q) return;
    if (result.ok)
      setState({
        ...state,
        items: [...state.items, ...result.data.items],
        nextCursor: result.data.nextCursor,
      });
  }, [state, searchPeople]);

  return { term, state, setState, more };
}

/** Opens (or creates once) the private chat with a chosen person, then shows it. */
function useOpenPerson(onOpened?: () => void) {
  const router = useRouter();
  const { openWith } = useMessenger();
  const [opening, setOpening] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const open = useCallback(
    async (person: PersonView) => {
      if (opening) return;
      setOpening(person.accountId);
      setProblem(null);
      const result = await openWith(person.accountId);
      setOpening(null);
      if (result.ok) {
        onOpened?.();
        router.push(`/chat/${result.data.conversation.id}`);
      } else
        setProblem(
          result.error.reason === 'PROFILE_REQUIRED'
            ? 'Set up your profile first.'
            : result.error.reason === 'NOT_ACCEPTING_CHATS'
              ? 'This person isn’t accepting new chats.'
              : result.status === 429
                ? 'Too many new chats. Wait a moment and try again.'
                : 'You can’t start a chat with this person.',
        );
    },
    [opening, openWith, onOpened, router],
  );

  return { opening, problem, open };
}

/**
 * The "People" part of the Chats search: accounts found on the server, apart from the chats
 * already listed above them. Choosing one opens the existing chat or creates it once.
 */
export function PeopleResults({
  query,
  listedIds,
  contacts,
}: {
  query: string;
  /** People whose chat is already shown in the Chats part of the results. */
  listedIds: ReadonlySet<string>;
  /** Online state of people one already chats with; strangers' presence is never shown. */
  contacts: ReadonlyMap<string, boolean>;
}) {
  const { state, more } = usePeopleSearch(query);
  const { opening, problem, open } = useOpenPerson();
  const headingId = useId();
  const people =
    state.kind === 'results' ? state.items.filter((p) => !listedIds.has(p.accountId)) : [];

  return (
    <section aria-labelledby={headingId} className={styles.searchSection}>
      <h2 id={headingId} className={styles.searchHeading}>
        People
      </h2>
      <p role="status" aria-live="polite" className={styles.peopleState}>
        {problem ??
          (state.kind === 'loading'
            ? 'Searching…'
            : state.kind === 'error'
              ? state.text
              : state.kind === 'results' && !people.length
                ? 'No users found.'
                : '')}
      </p>
      {people.length ? (
        <ul className={styles.list}>
          {people.map((person) => {
            const online = contacts.get(person.accountId) ?? false;
            return (
              <li key={person.accountId}>
                <button
                  type="button"
                  className={`${styles.item} ${styles.personItem}`}
                  aria-disabled={opening !== null || undefined}
                  data-testid="person-result"
                  onClick={() => void open(person)}
                >
                  <Avatar
                    name={person.displayName}
                    tone={toneOf(person.displayName)}
                    online={online}
                  />
                  <span className={styles.itemBody}>
                    <span className={styles.itemName}>{person.displayName}</span>
                    <span className={`${styles.itemPreview} ${styles.username}`}>
                      @{person.username}
                    </span>
                  </span>
                  <span className={styles.visuallyHidden}>
                    {`, ${opening === person.accountId ? 'opening chat' : 'start a private chat'}${online ? ', online' : ''}`}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
      {state.kind === 'results' && state.nextCursor ? (
        <button type="button" className={styles.loadOlder} onClick={() => void more()}>
          Show more
        </button>
      ) : null}
    </section>
  );
}

function PeopleSearch({ onOpened }: { onOpened: () => void }) {
  const [query, setQuery] = useState('');
  const { state, more } = usePeopleSearch(query);
  const { opening, problem, open } = useOpenPerson(onOpened);
  const [viewing, setViewing] = useState<PersonView | null>(null);
  const fieldId = useId();
  const hintId = useId();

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
        Start typing a name or username. Only people who chose to be found appear here.
      </p>
      <div role="status" aria-live="polite" className={styles.peopleState}>
        {problem ??
          (state.kind === 'loading'
            ? 'Searching…'
            : state.kind === 'error'
              ? state.text
              : state.kind === 'results' && !state.items.length
                ? 'No users found.'
                : state.kind === 'results'
                  ? `${state.items.length}${state.nextCursor ? '+' : ''} found`
                  : '')}
      </div>
      {state.kind === 'results' && state.items.length ? (
        <ul className={styles.people}>
          {state.items.map((person) => (
            <li key={person.accountId}>
              <button
                type="button"
                className={styles.personTrigger}
                aria-haspopup="dialog"
                aria-label={`${person.displayName}, @${person.username}, view profile`}
                data-testid="person-profile-open"
                onClick={() => setViewing(person)}
              >
                <Avatar name={person.displayName} tone={toneOf(person.displayName)} />
                <span className={styles.personText}>
                  <span className={styles.itemName}>{person.displayName}</span>
                  <span className={styles.username}>@{person.username}</span>
                </span>
              </button>
              <button
                type="button"
                className={styles.primaryButton}
                aria-label={`Message ${person.displayName}`}
                aria-disabled={opening !== null || undefined}
                onClick={() => void open(person)}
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
      {viewing ? (
        <PersonProfileDialog
          person={viewing}
          onClose={() => setViewing(null)}
          onMessage={(person) => {
            setViewing(null);
            void open(person);
          }}
        />
      ) : null}
    </div>
  );
}
