'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Avatar, Button, cx, Dialog, Empty, LinkButton, ui } from '../../../../components/shell/ui';
import type { ApiResult } from '../../../(auth)/api';
import { call } from '../../../chat/live/api';
import { NetworkFrame } from '../frame';
import { relationships } from '../_relationships/api';
import profile from '../profile.module.css';
import styles from './real-profile.module.css';
import { initialsOf, people, type NetworkProfile } from './api';

type State =
  | { kind: 'loading' }
  | { kind: 'ready'; person: NetworkProfile }
  | { kind: 'missing' }
  | { kind: 'error'; text: string };

const accountTypes = { INDIVIDUAL: 'Individual', OFFICE: 'Organization' } as const;

function problemText(status: number) {
  if (status === 429) return 'Too many requests. Wait a moment and try again.';
  if (status === 0) return 'You seem to be offline. Check your connection and try again.';
  if (status === 403 || status === 404 || status === 409)
    return 'That isn’t possible for this person right now.';
  return 'That didn’t work. Try again.';
}

/**
 * A real account's profile. Everything shown and every button state is what the server last
 * answered; nothing is assumed ahead of it, so there is nothing to roll back.
 */
export function RealProfile({ id }: { id: string }) {
  const router = useRouter();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [confirmBlock, setConfirmBlock] = useState(false);
  const request = useRef(0);
  const acting = useRef(false);

  /** `quiet` re-reads behind what is shown: after an action, or on returning to the tab. */
  const load = useCallback(
    async (quiet = false) => {
      const current = ++request.current;
      if (!quiet) setState({ kind: 'loading' });
      const result = await people.profile(id);
      if (current !== request.current) return;
      if (result.ok) setState({ kind: 'ready', person: result.data });
      else if (result.status === 401) router.replace('/login');
      else if (result.status === 404) setState({ kind: 'missing' });
      else if (!quiet) setState({ kind: 'error', text: problemText(result.status) });
    },
    [id, router],
  );

  useEffect(() => {
    void load();
    // Another tab, the other person or another account may have changed what is true here.
    const refresh = () => {
      if (document.visibilityState === 'visible') void load(true);
    };
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('online', refresh);
    window.addEventListener('pageshow', refresh);
    return () => {
      request.current++;
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('online', refresh);
      window.removeEventListener('pageshow', refresh);
    };
  }, [load]);

  async function act(name: string, action: () => Promise<ApiResult<unknown>>) {
    if (acting.current) return;
    acting.current = true;
    setBusy(name);
    setProblem(null);
    const result = await action();
    if (!result.ok) {
      if (result.status === 401) router.replace('/login');
      setProblem(problemText(result.status));
    }
    // Success or not, the server says what is true now.
    await load(true);
    acting.current = false;
    setBusy(null);
  }

  async function message() {
    if (acting.current) return;
    acting.current = true;
    setBusy('message');
    setProblem(null);
    // The server finds the existing conversation or creates the one there can be.
    const result = await call<{ conversation: { id: string } }>('conversations', {
      body: { peerAccountId: id },
    });
    if (result.ok) {
      router.push(`/chat/${result.data.conversation.id}`);
      // Stays busy until the conversation replaces this page.
      return;
    }
    acting.current = false;
    setBusy(null);
    setProblem(
      result.error.reason === 'PROFILE_REQUIRED'
        ? 'Set up your messaging profile in Chat first.'
        : result.error.reason === 'NOT_ACCEPTING_CHATS'
          ? 'This person isn’t accepting new chats.'
          : problemText(result.status),
    );
    void load(true);
  }

  const person = state.kind === 'ready' ? state.person : null;
  const title = person?.displayName ?? 'Profile';

  const button = (
    name: string,
    label: string,
    action: () => Promise<ApiResult<unknown>>,
    kind: 'primary' | 'outline' | 'danger' = 'outline',
    pressed?: boolean,
  ) => (
    <Button
      key={name}
      kind={kind}
      size="lg"
      aria-pressed={pressed}
      aria-busy={busy === name || undefined}
      disabled={busy !== null}
      onClick={() => void act(name, action)}
    >
      {label}
    </Button>
  );

  function actions(shown: NetworkProfile) {
    if (shown.self)
      return (
        <LinkButton href="/network/me" size="lg">
          Open my profile
        </LinkButton>
      );
    if (shown.blockedByMe)
      return button('unblock', 'Unblock', () => relationships.unblock(shown.accountId), 'primary');
    const relationship = shown.relationship;
    return (
      <>
        {relationship?.connection === 'connected' ? (
          button('remove', 'Remove connection', () =>
            relationships.removeConnection(shown.accountId),
          )
        ) : relationship?.connection === 'request-sent' ? (
          button('cancel', 'Cancel request', () => relationships.cancelRequest(shown.accountId))
        ) : relationship?.connection === 'request-received' ? (
          <>
            {button('accept', 'Accept', () => relationships.accept(shown.accountId), 'primary')}
            {button('decline', 'Decline', () => relationships.decline(shown.accountId))}
          </>
        ) : (
          button('connect', 'Connect', () => relationships.connect(shown.accountId), 'primary')
        )}
        {relationship?.following
          ? button(
              'unfollow',
              'Following',
              () => relationships.unfollow(shown.accountId),
              'outline',
              true,
            )
          : button(
              'follow',
              'Follow',
              () => relationships.follow(shown.accountId),
              'outline',
              false,
            )}
        {shown.canMessage ? (
          <Button
            size="lg"
            icon="chats"
            aria-busy={busy === 'message' || undefined}
            disabled={busy !== null}
            onClick={() => void message()}
          >
            Message
          </Button>
        ) : null}
        <Button
          size="lg"
          kind="quiet"
          disabled={busy !== null}
          onClick={() => setConfirmBlock(true)}
        >
          Block
        </Button>
      </>
    );
  }

  const shared = person?.professional;

  return (
    <NetworkFrame tab="discover" plain title={title} ownHeading={!!person} back="/network/discover">
      <div className={ui.cover} aria-hidden="true" />
      <div className={cx(profile.page, profile.profile)} data-testid="real-profile">
        {state.kind === 'loading' ? (
          <p role="status">Loading profile…</p>
        ) : state.kind === 'missing' ? (
          <Empty
            title="This profile isn’t available"
            text="The person may have hidden it or left Meduzellar."
          />
        ) : state.kind === 'error' ? (
          <div role="alert">
            <Empty title="This profile didn’t load" text={state.text}>
              <Button onClick={() => void load()}>Try again</Button>
            </Empty>
          </div>
        ) : (
          <>
            <header className={profile.profileHead}>
              <Avatar
                face={{ initials: initialsOf(state.person.displayName) }}
                size={120}
                className={cx(profile.ring, ui.deskOnly)}
              />
              <Avatar
                face={{ initials: initialsOf(state.person.displayName) }}
                size={80}
                className={cx(profile.ring, ui.phoneOnly)}
              />
              <div>
                <h1 className={profile.name}>{state.person.displayName}</h1>
                {state.person.title ? <p>{state.person.title}</p> : null}
                <p className={profile.where}>
                  <span>@{state.person.username}</span>
                  {state.person.accountType ? (
                    <span>{accountTypes[state.person.accountType]}</span>
                  ) : null}
                  {state.person.relationship?.followedBy ? <span>Follows you</span> : null}
                  {state.person.relationship?.connection === 'connected' ? (
                    <span>Connected</span>
                  ) : null}
                </p>
              </div>
            </header>
            <div className={styles.actions} role="group" aria-label="Profile actions">
              {actions(state.person)}
            </div>
            <p className={styles.problem} role="alert">
              {problem}
            </p>
            {state.person.blockedByMe ? (
              <p className={styles.note}>
                You blocked this person. Unblocking doesn’t bring back follows or connections.
              </p>
            ) : (
              <section aria-labelledby="professional-heading">
                <h2 id="professional-heading" className={styles.heading}>
                  Professional
                </h2>
                {shared &&
                (shared.status || shared.specializations.length || shared.skills.length) ? (
                  <dl className={styles.details}>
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
                          {shared.specializations
                            .map((item) =>
                              item.level ? `${item.label} (${item.level.label})` : item.label,
                            )
                            .join(', ')}
                        </dd>
                      </div>
                    ) : null}
                    {shared.skills.length ? (
                      <div>
                        <dt>Skills</dt>
                        <dd>{shared.skills.map((item) => item.label).join(', ')}</dd>
                      </div>
                    ) : null}
                  </dl>
                ) : (
                  <p className={styles.note}>No professional details shared.</p>
                )}
              </section>
            )}
          </>
        )}
      </div>
      <Dialog
        open={confirmBlock}
        onClose={() => setConfirmBlock(false)}
        title={`Block ${title}?`}
        footer={
          <>
            <Button size="lg" onClick={() => setConfirmBlock(false)}>
              Keep
            </Button>
            <Button
              kind="danger"
              size="lg"
              onClick={() => {
                setConfirmBlock(false);
                void act('block', () => relationships.block(id));
              }}
            >
              Block
            </Button>
          </>
        }
      >
        <p>
          Neither of you can message or call the other, or see each other’s posts. Follows,
          connections and requests between you are removed, and unblocking doesn’t restore them.
        </p>
      </Dialog>
    </NetworkFrame>
  );
}
