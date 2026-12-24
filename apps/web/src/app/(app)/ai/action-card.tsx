'use client';

/**
 * One action under an answer: what will happen, a question first where it matters, and how
 * it really ended. The work is done by ./actions.
 */
import Link from 'next/link';
import { useState } from 'react';
import { Icon, type IconName } from '../../../components/shell/icons';
import { Button, Tag, type Tone } from '../../../components/shell/ui';
import type { PersonCard } from '../../chat/live/api';
import {
  cancelAction,
  cardFor,
  choosePerson,
  confirmAction,
  openChatWith,
  showProfile,
  startAction,
} from './actions';
import type { ActionStatus, PersonRef, TurnAction } from './targets';
import styles from './assistant.module.css';

const icons: Record<string, IconName> = {
  change_theme: 'moon',
  search_marketplace: 'search',
  search_jobs: 'search',
  search_people: 'people',
  open_user_profile: 'person',
  open_conversation: 'chats',
  prepare_message: 'edit',
  send_message: 'send',
  initiate_call: 'phone',
};

const states: Record<ActionStatus, [label: string, tone: Tone]> = {
  new: ['Working', 'blue'],
  running: ['Working', 'blue'],
  idle: ['Not run', 'plain'],
  confirm: ['Needs your OK', 'warn'],
  choose: ['Pick a person', 'warn'],
  done: ['Done', 'ok'],
  failed: ['Failed', 'bad'],
  cancelled: ['Cancelled', 'plain'],
  interrupted: ['Interrupted', 'warn'],
};

const Who = ({ person }: { person: PersonRef }) => (
  <span className={styles.who}>
    <strong>{person.displayName}</strong> <span>@{person.username}</span>
  </span>
);

function MessageButton({ person }: { person: PersonRef }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <>
      <Button
        aria-label={`Message ${person.displayName}`}
        disabled={busy}
        onClick={() => {
          setBusy(true);
          setProblem(null);
          void openChatWith(person).then((note) => {
            setBusy(false);
            setProblem(note);
          });
        }}
      >
        Message
      </Button>
      {problem ? (
        <span className={styles.actionProblem} role="alert">
          {problem}
        </span>
      ) : null}
    </>
  );
}

const presence = (card: PersonCard) =>
  card.presence?.online
    ? 'Online'
    : card.presence?.lastSeenAt
      ? `Last seen ${new Date(card.presence.lastSeenAt).toLocaleDateString('en-GB', {
          day: 'numeric',
          month: 'short',
        })}`
      : null;

/** Only what the person shares in Messenger (MA-DEC-034). */
function Profile({ action, person }: { action: TurnAction; person: PersonRef }) {
  const card = cardFor(action.id);
  const [, setShown] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!card) {
    return (
      <div className={styles.actionRow}>
        <Button
          onClick={() =>
            void showProfile(action.id, person).then((ok) =>
              ok ? setShown(true) : setFailed(true),
            )
          }
        >
          Show profile
        </Button>
        {failed ? <span className={styles.actionProblem}>That profile can’t be shown.</span> : null}
      </div>
    );
  }
  const facts = [
    card.accountType === 'OFFICE' ? 'Office' : card.accountType ? 'Individual' : null,
    presence(card),
  ].filter(Boolean);
  const work = card.professional;
  return (
    <div className={styles.profile}>
      <Who person={card} />
      {facts.length ? <p>{facts.join(' · ')}</p> : null}
      {work?.status ? <p>{work.status.label}</p> : null}
      {work?.specializations.length ? (
        <p>
          {work.specializations
            .map((item) => (item.level ? `${item.label} (${item.level.label})` : item.label))
            .join(', ')}
        </p>
      ) : null}
      {work?.skills.length ? (
        <p>Skills: {work.skills.map((skill) => skill.label).join(', ')}</p>
      ) : null}
      <div className={styles.actionRow}>
        <MessageButton person={card} />
      </div>
    </div>
  );
}

/** What a confirmation asks, and the button that says yes. */
function question(action: TurnAction): [text: string, yes: string] {
  const name = action.person?.displayName ?? 'this person';
  const starts = action.newChat
    ? ` You have no chat with ${name} yet; they’ll see the new one.`
    : '';
  switch (action.tool) {
    case 'send_message':
      return [`Send this private message to ${name}?${starts}`, 'Send'];
    case 'initiate_call':
      return [`Start a voice call with ${name}?${starts}`, 'Call'];
    case 'open_conversation':
      return [
        action.newChat
          ? `Start a chat with ${name}? They’ll see it.`
          : `Open your chat with ${name}?`,
        action.newChat ? 'Start chat' : 'Open',
      ];
    case 'prepare_message':
      return [`Put this draft in your chat with ${name}? It isn’t sent.${starts}`, 'Add draft'];
    default:
      return [`${action.title}?`, 'Confirm'];
  }
}

export function ActionCard({
  action,
  conversationId,
  turnId,
}: {
  action: TurnAction;
  conversationId: string;
  turnId: string;
}) {
  const [label, tone] = states[action.status];
  const cancel = (
    <Button kind="quiet" onClick={() => void cancelAction(conversationId, turnId)}>
      Cancel
    </Button>
  );
  const message =
    action.tool === 'send_message' || action.tool === 'prepare_message'
      ? String(action.args.text ?? '')
      : '';
  const [ask, yes] = action.status === 'confirm' ? question(action) : ['', ''];
  return (
    <section
      className={styles.actionCard}
      aria-label={`Action: ${action.title}`}
      data-status={action.status}
    >
      <header>
        <Icon name={icons[action.tool] ?? 'arrowRight'} size={16} />
        <h3>{action.title}</h3>
        <Tag tone={tone}>{label}</Tag>
      </header>
      {action.sample ? <p className={styles.actionHint}>This page shows sample data.</p> : null}
      {message && action.status !== 'cancelled' ? (
        <blockquote className={styles.actionText}>{message}</blockquote>
      ) : null}
      {action.status === 'confirm' && action.person ? (
        <p className={styles.actionHint}>
          To: <Who person={action.person} />
        </p>
      ) : null}
      <div role="status">
        {ask ? <p>{ask}</p> : null}
        {action.status === 'choose' ? <p>Who do you mean?</p> : null}
        {action.status === 'cancelled' ? <p>Cancelled. Nothing was done.</p> : null}
        {action.status === 'idle' ? <p>Not run yet.</p> : null}
        {action.status === 'interrupted' ? (
          <p>
            {action.tool === 'send_message'
              ? 'The page closed before this finished. Check Messages before sending it again.'
              : action.tool === 'initiate_call'
                ? 'The page closed before this finished. Check Calls to see whether it started.'
                : 'This didn’t finish.'}
          </p>
        ) : null}
        {action.note ? <p>{action.note}</p> : null}
      </div>
      {action.status === 'confirm' ? (
        <div className={styles.actionRow}>
          <Button kind="primary" onClick={() => void confirmAction(conversationId, turnId)}>
            {yes}
          </Button>
          {cancel}
        </div>
      ) : null}
      {action.status === 'choose' && action.people ? (
        <>
          <ul className={styles.people}>
            {action.people.map((person) => (
              <li key={person.accountId}>
                <button
                  type="button"
                  onClick={() => void choosePerson(conversationId, turnId, person)}
                >
                  <Who person={person} />
                </button>
              </li>
            ))}
          </ul>
          <div className={styles.actionRow}>{cancel}</div>
        </>
      ) : null}
      {action.status === 'idle' || (action.status === 'interrupted' && action.risk === 'low') ? (
        <div className={styles.actionRow}>
          <Button onClick={() => void startAction(conversationId, turnId)}>
            {action.status === 'idle' ? 'Run' : 'Try again'}
          </Button>
        </div>
      ) : null}
      {action.status === 'done' && action.tool === 'search_people' && action.people ? (
        <ul className={styles.people}>
          {action.people.map((person) => (
            <li key={person.accountId}>
              <Who person={person} />
              <MessageButton person={person} />
            </li>
          ))}
        </ul>
      ) : null}
      {action.status === 'done' && action.tool === 'open_user_profile' && action.person ? (
        <Profile action={action} person={action.person} />
      ) : null}
      {action.status === 'done' &&
      (action.tool === 'send_message' || action.tool === 'initiate_call') ? (
        <div className={styles.actionRow}>
          <Link href={action.tool === 'send_message' ? '/chat' : '/calls'}>
            {action.tool === 'send_message' ? 'Open Messages' : 'Open Calls'}
          </Link>
        </div>
      ) : null}
    </section>
  );
}
