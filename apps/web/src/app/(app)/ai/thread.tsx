'use client';

/** The exchange: questions, Gemini's answers and the writing, failed and limit states. */
import Image from 'next/image';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useMe } from '../../../components/shell/account';
import { Icon } from '../../../components/shell/icons';
import tokens from '../../../components/shell/tokens.module.css';
import { Button, LinkButton } from '../../../components/shell/ui';
import { ActionCard } from './action-card';
import {
  refreshStatus,
  regenerate,
  retry,
  setDraft,
  starters,
  stop,
  toggleLike,
  useAssistant,
  type Conversation,
  type Turn,
} from './conversations';
import { rate, ReportDialog, type Rated } from './feedback';
import { copy, Markdown } from './markdown-view';
import styles from './assistant.module.css';

/** The plan settings of the account. */
export const planHref = '/settings#personal/plan';

export const disclosure =
  'Answers come from Google Gemini and can be wrong. Don’t enter personal or confidential information: Google may use and review it.';

const endNotes = {
  stopped: 'You stopped this answer.',
  interrupted: 'This answer was cut off.',
  length: 'The answer reached its length limit. Ask it to continue.',
  blocked: 'Gemini declined to finish this answer.',
} as const;

function wait(seconds: number) {
  if (seconds < 90) return seconds === 1 ? '1 second' : `${seconds} seconds`;
  const minutes = Math.ceil(seconds / 60);
  return minutes < 90 ? `${minutes} minutes` : `${Math.ceil(minutes / 60)} hours`;
}

/** What a failed request means, in words. The server's codes never reach the screen. */
export function failureText(code: string, retryAfter?: number) {
  const later = retryAfter ? ` Try again in ${wait(retryAfter)}.` : '';
  switch (code) {
    case 'STOPPED':
      return 'You stopped before an answer started.';
    case 'OFFLINE':
      return 'You’re offline. Your message is kept.';
    case 'NETWORK':
      return 'The connection was lost. Your message is kept.';
    case 'UNAUTHENTICATED':
      return 'Your session has ended. Sign in again.';
    case 'FORBIDDEN':
      return 'This account can’t use the assistant.';
    case 'VALIDATION_FAILED':
    case 'AI_REQUEST_REJECTED':
      return 'Gemini couldn’t accept this message. Shorten or rephrase it.';
    case 'AI_NOT_CONFIGURED':
      return 'The assistant isn’t set up yet: no Google Gemini key is configured.';
    case 'AI_KEY_REJECTED':
      return 'Google didn’t accept the assistant’s key. It needs to be checked.';
    case 'AI_MODEL_UNAVAILABLE':
      return 'The configured Gemini model isn’t available.';
    case 'AI_REGION_UNSUPPORTED':
      return 'Google doesn’t offer the Gemini API where this server runs.';
    case 'AI_QUOTA_EXHAUSTED':
      return `The free daily quota for Google Gemini is used up.${later}`;
    case 'AI_PROVIDER_BUSY':
      return `Google Gemini is busy right now.${later}`;
    case 'AI_RATE_LIMITED':
      return `You’re sending messages quickly.${later}`;
    case 'AI_ALLOWANCE_USED':
      return 'You have used all your messages this month.';
    case 'AI_DAILY_LIMIT':
      return `The assistant has reached today’s limit for everyone.${later}`;
    case 'AI_IN_PROGRESS':
      return 'Another answer is still being written. Wait for it to finish.';
    case 'AI_BLOCKED':
      return 'Gemini declined to answer this. Try rephrasing it.';
    case 'AI_TIMEOUT':
      return 'The answer took too long. Your message is kept.';
    default:
      return 'The assistant couldn’t answer. Your message is kept.';
  }
}

const Face = () => (
  <Image
    src="/brand/app/jellyfish.webp"
    alt=""
    width={150}
    height={150}
    unoptimized
    className={styles.face}
  />
);

function Answer({
  turn,
  conversationId,
  writing,
  busy,
  question,
  onReport,
}: {
  turn: Turn;
  conversationId: string;
  /** This answer is being written now. */
  writing: boolean;
  busy: boolean;
  question: string;
  /** With AI Studio, ratings and reports reach the team. */
  onReport: ((rated: Rated) => void) | undefined;
}) {
  const like = () => {
    toggleLike(conversationId, turn.id);
    if (onReport && !turn.liked && turn.feedback !== 'up') {
      void rate({ conversationId, turn, question }, 'up');
    }
  };
  return (
    <li className={styles.answer}>
      <Face />
      <div>
        {turn.text ? <Markdown text={turn.text} /> : null}
        {turn.action ? (
          <ActionCard action={turn.action} conversationId={conversationId} turnId={turn.id} />
        ) : null}
        {writing ? (
          <>
            {turn.text || turn.action ? null : (
              <>
                <p className={styles.writing}>
                  <span aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </span>
                  Writing an answer
                </p>
                <span className={styles.skeleton} aria-hidden="true">
                  <i />
                  <i />
                </span>
              </>
            )}
            <Button icon="stop" className={styles.stop} onClick={stop}>
              Stop
            </Button>
          </>
        ) : (
          <>
            {turn.sources?.length ? (
              <p className={styles.sources}>
                Sources: {turn.sources.map((source) => source.title).join(' · ')}
              </p>
            ) : null}
            {turn.end ? <p className={styles.endNote}>{endNotes[turn.end]}</p> : null}
            <div className={styles.actions}>
              {turn.text ? (
                <button
                  type="button"
                  aria-label="Copy answer"
                  title="Copy"
                  onClick={() => void copy(turn.text)}
                >
                  <Icon name="copy" size={14} />
                </button>
              ) : null}
              <button
                type="button"
                aria-label="Regenerate answer"
                title="Regenerate"
                disabled={busy}
                onClick={() => regenerate(conversationId, turn.id)}
              >
                <Icon name="refresh" size={14} />
              </button>
              {turn.text ? (
                <button
                  type="button"
                  aria-label="Good answer"
                  title={onReport ? 'Good answer (sends it to the team)' : 'Good answer'}
                  aria-pressed={Boolean(turn.liked)}
                  onClick={like}
                >
                  <Icon name="like" size={14} />
                </button>
              ) : null}
              {turn.text && onReport ? (
                <button
                  type="button"
                  aria-label="Report answer"
                  title="Report"
                  aria-pressed={Boolean(turn.feedback && turn.feedback !== 'up')}
                  onClick={() => onReport({ conversationId, turn, question })}
                >
                  <Icon name="flag" size={14} />
                </button>
              ) : null}
            </div>
          </>
        )}
      </div>
    </li>
  );
}

function Starters() {
  const me = useMe();
  const first = me === 'loading' ? '' : (me.name?.split(' ')[0] ?? '');
  return (
    <div className={styles.empty}>
      <Image src="/brand/app/mascot.webp" alt="" width={360} height={314} unoptimized />
      <h2>{first ? `Hello, ${first}` : 'Hello'}</h2>
      <p>
        Ask a question or pick a starting point. Answers are suggestions: you decide what to do with
        them.
      </p>
      <ul>
        {starters.map((starter) => (
          <li key={starter.id}>
            <button
              type="button"
              onClick={() => {
                setDraft(starter.draft);
                document.getElementById('assistant-message')?.focus();
              }}
            >
              <span className={styles.starterIcon} aria-hidden="true">
                <Icon name={starter.icon} size={18} />
              </span>
              <span>
                <strong>{starter.title}</strong>
                <span>{starter.text}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <p className={styles.emptyNote}>{disclosure}</p>
    </div>
  );
}

export function Thread({ conversation }: { conversation: Conversation }) {
  const { writing, failed, status } = useAssistant();
  const scroller = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const active = writing?.conversationId === conversation.id ? writing.turnId : null;
  const last = conversation.turns.at(-1);
  const length = last?.text.length ?? 0;
  const service = typeof status === 'object' ? status : null;
  const [rated, setRated] = useState<Rated | null>(null);
  const studioOn = service?.name !== undefined;
  const limit = service?.configured && service.allowance.remaining <= 0;
  const unset = service?.configured === false;
  const failure = failed?.conversationId === conversation.id ? failed : null;
  // A question with no answer offers to ask again, whether or not the reason is still known.
  const unanswered =
    !active &&
    !unset &&
    Boolean(failure || last?.from === 'you') &&
    !(limit && failure?.code === 'AI_ALLOWANCE_USED');

  // A new question, or another conversation, is followed to its end again.
  useLayoutEffect(() => {
    follow.current = true;
  }, [conversation.id, conversation.turns.length]);
  // The newest part stays in view while it grows, unless the person scrolled up to read.
  useLayoutEffect(() => {
    const element = scroller.current;
    if (element && follow.current) element.scrollTop = element.scrollHeight;
  }, [conversation.id, conversation.turns.length, length, active, failure, limit, unset]);
  // Fonts that arrive after the first layout move the end of the thread.
  useEffect(() => {
    let live = true;
    void document.fonts.ready.then(() => {
      const element = scroller.current;
      if (live && element && follow.current) element.scrollTop = element.scrollHeight;
    });
    return () => {
      live = false;
    };
  }, [conversation.id]);

  const banner = unset
    ? 'The assistant isn’t set up yet: no Google Gemini key is configured on the server.'
    : status === 'unavailable'
      ? 'The assistant isn’t available right now.'
      : null;

  return (
    <div
      className={styles.scroll}
      ref={scroller}
      onScroll={(event) => {
        const element = event.currentTarget;
        follow.current = element.scrollHeight - element.scrollTop - element.clientHeight < 64;
      }}
    >
      <p className={tokens.unseen} role="status">
        {active ? 'Writing an answer' : last?.from === 'ai' ? 'Answer ready' : ''}
      </p>
      {conversation.turns.length === 0 && !banner ? (
        <Starters />
      ) : (
        <div className={styles.thread}>
          <ol aria-label="Conversation">
            {conversation.turns.map((turn, index) =>
              turn.from === 'you' ? (
                <li key={turn.id} className={styles.question}>
                  <p>{turn.text}</p>
                </li>
              ) : (
                <Answer
                  key={turn.id}
                  turn={turn}
                  conversationId={conversation.id}
                  writing={turn.id === active}
                  busy={writing !== null}
                  question={conversation.turns[index - 1]?.text ?? ''}
                  onReport={
                    studioOn && conversation.turns[index - 1]?.from === 'you' ? setRated : undefined
                  }
                />
              ),
            )}
          </ol>
          {unanswered ? (
            <div className={styles.alert} data-tone="bad" role="alert">
              <Icon name="warning" size={18} />
              <p>
                {failure
                  ? failureText(failure.code, failure.retryAfter)
                  : 'This message has no answer yet.'}
              </p>
              {limit ? null : (
                <Button icon="refresh" onClick={() => retry(conversation.id)}>
                  Retry
                </Button>
              )}
            </div>
          ) : null}
          {banner ? (
            <div className={styles.alert} data-tone="warn" role="status">
              <Icon name="warning" size={18} />
              <p>{banner}</p>
              {unset ? null : (
                <Button icon="refresh" onClick={() => void refreshStatus()}>
                  Check again
                </Button>
              )}
            </div>
          ) : null}
          {limit ? (
            <div className={styles.alert} data-tone="warn" role="status">
              <Icon name="warning" size={18} />
              <p>
                You have used all {service.allowance.limit} messages this month. The allowance
                renews on the 1st.
              </p>
              <LinkButton href={planHref}>Plan &amp; usage</LinkButton>
            </div>
          ) : null}
        </div>
      )}
      <ReportDialog rated={rated} onClose={() => setRated(null)} />
    </div>
  );
}
