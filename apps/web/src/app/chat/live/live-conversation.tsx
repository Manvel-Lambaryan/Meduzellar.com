'use client';

import Link from 'next/link';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { useCalls } from '../../../components/calls/call-provider';
import { Avatar, toneOf } from '../avatar';
import { unavailable, useChat } from '../chat-state';
import { EmptyState } from '../empty-state';
import { Icon } from '../icons';
import styles from '../chat.module.css';
import { voiceUrl, type ConversationView } from './api';
import { useMessenger, type Connection } from './messenger-state';
import { PersonProfileDialog } from './person-profile';
import { ProfileSetup } from './people';
import {
  callLabel,
  durationText,
  isMissedCall,
  presenceText,
  receiptLabel,
  receiptOf,
  timeOf,
  type Entry,
} from './thread';
import { LiveWave, useVoiceRecorder, VoicePlayer, type Recording } from './voice';

/** A real private conversation: stored on the server, delivered over the socket. */
export function LiveConversationView({ id }: { id: string }) {
  const { conversations, threads, typing, phase, load, setActive } = useMessenger();
  const conversation = conversations.find((item) => item.id === id);
  const thread = threads[id];
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (phase !== 'ready') return;
    load(id);
    setActive(id);
    return () => setActive(null);
  }, [id, load, phase, setActive]);

  const titleReady = Boolean(conversation);
  useEffect(() => {
    if (titleReady) heading.current?.focus({ preventScroll: true });
  }, [id, titleReady]);

  if (phase === 'loading' || (phase === 'ready' && (!thread || thread.status === 'loading')))
    return (
      <div className={styles.index} aria-busy="true">
        <EmptyState icon="chat" title="Loading conversation…" text="Getting your messages." />
      </div>
    );
  if (phase === 'needs-profile')
    return (
      <div className={styles.index}>
        <ProfileSetup />
      </div>
    );
  if (phase !== 'ready')
    return (
      <div className={styles.index}>
        <EmptyState
          icon="chat"
          title="Messaging isn’t available"
          text="Private messages can’t be loaded right now. Try again in a moment."
        />
      </div>
    );
  if (!conversation || thread?.status === 'missing')
    return (
      <div className={styles.index}>
        <EmptyState
          icon="chat"
          title="Conversation not found"
          text="It doesn’t exist, or you aren’t part of it."
        >
          <Link href="/chat" className={styles.emptyAction}>
            Back to chats
          </Link>
        </EmptyState>
      </div>
    );

  return (
    <section className={styles.conversation} aria-labelledby={`${id}-title`} data-kind="private">
      <LiveHeader conversation={conversation} typing={Boolean(typing[id])} headingRef={heading} />
      <ConnectionNote />
      {thread?.status === 'error' ? (
        <div className={styles.index}>
          <EmptyState icon="chat" title="Messages didn’t load" text="Try again in a moment." />
        </div>
      ) : (
        <LiveMessages conversation={conversation} entries={thread?.entries ?? []} />
      )}
      <LiveComposer key={id} conversation={conversation} />
    </section>
  );
}

const connectionText: Record<Exclude<Connection, 'connected'>, string> = {
  connecting: 'Connecting…',
  reconnecting: 'Reconnecting… New messages will appear when the connection is back.',
  offline: 'You’re offline. Messages you send will go when you’re back online.',
  unavailable: 'Live updates aren’t available here. Reload to see new messages.',
};

/** Always rendered (it holds a grid row); empty while connected. */
export function ConnectionNote() {
  const { connection } = useMessenger();
  return (
    <p
      className={styles.connectionNote}
      role="status"
      data-state={connection}
      data-testid="connection"
    >
      {connection === 'connected' ? '' : connectionText[connection]}
    </p>
  );
}

function LiveHeader({
  conversation,
  typing,
  headingRef,
}: {
  conversation: ConversationView;
  typing: boolean;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
}) {
  const { announce } = useChat();
  const calls = useCalls();
  const peer = conversation.peer;
  const [profileOpen, setProfileOpen] = useState(false);
  const [, tick] = useState(0);
  // "Last seen 3 min ago" stays true while the conversation is open.
  useEffect(() => {
    const timer = window.setInterval(() => tick((value) => value + 1), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <header className={styles.conversationHeader}>
      <Link href="/chat" className={styles.back} aria-label="Back to chats" scroll={false}>
        <Icon name="back" />
      </Link>
      {/* The avatar repeats the name button below, for pointer users only. */}
      <button
        type="button"
        className={styles.personTrigger}
        style={{ flex: 'none' }}
        tabIndex={-1}
        aria-hidden="true"
        data-testid="peer-avatar-button"
        onClick={() => setProfileOpen(true)}
      >
        <Avatar
          name={peer.displayName}
          online={peer.online}
          size="large"
          tone={toneOf(peer.displayName)}
        />
      </button>
      <div className={styles.conversationTitle}>
        <h2 id={`${conversation.id}-title`} tabIndex={-1} ref={headingRef}>
          <button
            type="button"
            className={styles.personTrigger}
            aria-haspopup="dialog"
            aria-label={`${peer.displayName}, view profile`}
            data-testid="peer-profile-button"
            onClick={() => setProfileOpen(true)}
          >
            {peer.displayName}
          </button>
        </h2>
        <p data-testid="peer-status">
          <span
            className={styles.statusDot}
            data-online={(peer.online && !typing) || undefined}
            aria-hidden="true"
          />
          {typing ? (
            <span className={styles.typing}>typing…</span>
          ) : (
            <>
              <span className={styles.username}>@{peer.username}</span>
              {` · ${presenceText(peer)}`}
            </>
          )}
        </p>
      </div>
      <div className={styles.conversationActions} role="toolbar" aria-label="Conversation actions">
        <button
          type="button"
          className={styles.actionButton}
          aria-label="Video call"
          title="Video call"
          onClick={() => announce(unavailable.video)}
        >
          <Icon name="video" />
        </button>
        <button
          type="button"
          className={styles.actionButton}
          aria-label="Voice call"
          title="Voice call"
          onClick={() =>
            calls
              ? calls.start(conversation.id, {
                  accountId: peer.accountId,
                  username: peer.username,
                  displayName: peer.displayName,
                })
              : announce(unavailable.call)
          }
        >
          <Icon name="phone" />
        </button>
        <MoreMenu conversation={conversation} />
      </div>
      {profileOpen ? (
        <PersonProfileDialog person={peer} onClose={() => setProfileOpen(false)} />
      ) : null}
    </header>
  );
}

/** Closes on Escape and on a click elsewhere, like the account menu. */
function useDismiss(open: boolean, close: () => void) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) close();
    };
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, close]);
  return root;
}

function MoreMenu({ conversation }: { conversation: ConversationView }) {
  const { setBlocked, report } = useMessenger();
  const [open, setOpen] = useState(false);
  const [reporting, setReporting] = useState(false);
  const menuId = useId();
  const root = useDismiss(open, () => {
    setOpen(false);
    setReporting(false);
  });
  const name = conversation.peer.displayName;

  return (
    <div className={styles.menuRoot} ref={root}>
      <button
        type="button"
        className={styles.actionButton}
        aria-label="More options"
        title="More options"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((value) => !value)}
      >
        <Icon name="more" />
      </button>
      <div id={menuId} className={styles.popover} hidden={!open}>
        {reporting ? (
          <>
            <p className={styles.popoverTitle}>Why are you reporting {name}?</p>
            {(['spam', 'harassment', 'other'] as const).map((reason) => (
              <button
                key={reason}
                type="button"
                className={styles.menuItem}
                onClick={() => {
                  setOpen(false);
                  setReporting(false);
                  void report(conversation.id, reason);
                }}
              >
                {reason === 'spam'
                  ? 'Spam'
                  : reason === 'harassment'
                    ? 'Harassment'
                    : 'Something else'}
              </button>
            ))}
          </>
        ) : (
          <>
            <button
              type="button"
              className={styles.menuItem}
              onClick={() => {
                setOpen(false);
                if (
                  conversation.blockedByMe ||
                  window.confirm(`Block ${name}? Neither of you will be able to message the other.`)
                )
                  void setBlocked(conversation, !conversation.blockedByMe);
              }}
            >
              <Icon name="close" />
              {conversation.blockedByMe ? `Unblock ${name}` : `Block ${name}`}
            </button>
            <button type="button" className={styles.menuItem} onClick={() => setReporting(true)}>
              <Icon name="bell" />
              Report {name}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function dayOf(iso: string): string {
  const date = new Date(iso);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return 'Today';
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}

function LiveMessages({
  conversation,
  entries,
}: {
  conversation: ConversationView;
  entries: Entry[];
}) {
  const { threads, loadOlder } = useMessenger();
  const thread = threads[conversation.id];
  const scroller = useRef<HTMLDivElement>(null);
  const nearBottom = useRef(true);
  const last = entries.at(-1);
  const lastKey = `${last?.id}:${last?.status}:${entries.length}`;

  useLayoutEffect(() => {
    const element = scroller.current;
    if (element && (nearBottom.current || last?.mine)) element.scrollTop = element.scrollHeight;
  }, [lastKey, last?.mine]);

  if (!entries.length)
    return (
      <div className={styles.messages} role="region" aria-label="Messages">
        <EmptyState
          icon="chat"
          title="No messages yet"
          text={`Say hello to ${conversation.peer.displayName}.`}
        />
      </div>
    );

  let day = '';
  return (
    <div
      className={styles.messages}
      ref={scroller}
      tabIndex={0}
      aria-label="Messages"
      role="region"
      onScroll={(event) => {
        const element = event.currentTarget;
        nearBottom.current = element.scrollHeight - element.scrollTop - element.clientHeight < 120;
      }}
    >
      {thread?.hasMore ? (
        <p className={styles.day}>
          <button
            type="button"
            className={styles.loadOlder}
            onClick={() => loadOlder(conversation.id)}
            disabled={thread.loadingOlder}
          >
            {thread.loadingOlder ? 'Loading…' : 'Show earlier messages'}
          </button>
        </p>
      ) : null}
      <ol className={styles.messageList} aria-live="polite" aria-relevant="additions">
        {entries.map((entry) => {
          const label = dayOf(entry.createdAt);
          const separator = label !== day;
          day = label;
          return (
            <LiveBubble
              key={entry.id}
              entry={entry}
              conversation={conversation}
              day={separator ? label : null}
            />
          );
        })}
      </ol>
    </div>
  );
}

function LiveBubble({
  entry,
  conversation,
  day,
}: {
  entry: Entry;
  conversation: ConversationView;
  day: string | null;
}) {
  const { retry, discard } = useMessenger();
  const mine = entry.mine;
  const name = mine ? 'You' : conversation.peer.displayName;
  const deleted = entry.state === 'DELETED';
  const callRecord = !deleted && entry.kind === 'call' ? entry.call : null;
  // A call in the timeline (MA-DEC-036) is a record, not a message: no receipts, no menu.
  const receipt = mine && !callRecord ? receiptOf(entry, conversation) : null;
  const time = timeOf(entry.createdAt);
  return (
    <>
      {day ? (
        <li className={styles.day} aria-hidden="true">
          <span>{day}</span>
        </li>
      ) : null}
      <li
        className={styles.message}
        data-mine={mine || undefined}
        data-status={entry.status}
        data-testid="message"
      >
        {mine ? null : <Avatar name={name} size="small" tone={toneOf(name)} />}
        <div className={styles.bubbleColumn}>
          <div className={styles.bubble} data-deleted={deleted || undefined}>
            <p className={styles.visuallyHidden}>{`${name}, ${time}:`}</p>
            {!deleted && entry.kind === 'voice' && entry.voice ? (
              <VoicePlayer
                src={voiceUrl(entry.id)}
                durationMs={entry.voice.durationMs}
                waveform={entry.voice.waveform}
              />
            ) : callRecord ? (
              <p
                className={styles.callEntry}
                data-missed={isMissedCall(callRecord, mine) || undefined}
                data-testid="call-entry"
              >
                <Icon name="phone" />
                <span>{callLabel(callRecord, mine)}</span>
              </p>
            ) : (
              <p className={styles.text}>{deleted ? 'This message was deleted.' : entry.text}</p>
            )}
            <p className={styles.meta}>
              {entry.editedAt && !deleted ? <span>edited</span> : null}
              <time dateTime={entry.createdAt}>{time}</time>
              {receipt ? (
                <span className={styles.receiptState} data-receipt={receipt}>
                  <Icon
                    name={receipt === 'delivered' || receipt === 'seen' ? 'checks' : 'check'}
                    className={styles.receipt}
                  />
                  <span className={styles.visuallyHidden}>{receiptLabel[receipt]}</span>
                  <span aria-hidden="true" className={styles.receiptText}>
                    {receipt === 'seen' ? 'Seen' : receipt === 'failed' ? 'Not sent' : ''}
                  </span>
                </span>
              ) : null}
            </p>
          </div>
          {entry.status === 'failed' ? (
            <div className={styles.failedTools}>
              <button type="button" onClick={() => retry(conversation.id, entry.id)}>
                <Icon name="refresh" />
                Retry
              </button>
              <button type="button" onClick={() => discard(conversation.id, entry.id)}>
                Discard
              </button>
            </div>
          ) : null}
        </div>
        {entry.status === 'stored' && !callRecord ? (
          <MessageMenu entry={entry} conversation={conversation} />
        ) : null}
      </li>
    </>
  );
}

function MessageMenu({ entry, conversation }: { entry: Entry; conversation: ConversationView }) {
  const { remove, report } = useMessenger();
  const { announce } = useChat();
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const root = useDismiss(open, () => setOpen(false));
  const deleted = entry.state === 'DELETED';

  function choose(action: () => void) {
    setOpen(false);
    action();
  }

  return (
    <div className={styles.messageMenu} ref={root}>
      <button
        type="button"
        className={styles.messageMenuButton}
        aria-label="Message options"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((value) => !value)}
      >
        <Icon name="more" />
      </button>
      <div
        id={menuId}
        className={styles.popover}
        hidden={!open}
        data-side={entry.mine ? 'end' : 'start'}
      >
        {entry.mine && !deleted && entry.kind === 'text' ? (
          <button
            type="button"
            className={styles.menuItem}
            onClick={() =>
              choose(() => document.dispatchEvent(new CustomEvent('mz-edit', { detail: entry.id })))
            }
          >
            <Icon name="edit" />
            Edit
          </button>
        ) : null}
        {!deleted && entry.text ? (
          <button
            type="button"
            className={styles.menuItem}
            onClick={() =>
              choose(() => {
                void navigator.clipboard
                  .writeText(entry.text ?? '')
                  .then(() => announce('Message copied.'))
                  .catch(() => announce('Copying isn’t allowed in this browser.'));
              })
            }
          >
            <Icon name="copy" />
            Copy
          </button>
        ) : null}
        <button
          type="button"
          className={styles.menuItem}
          onClick={() => choose(() => void remove(entry, 'me'))}
        >
          <Icon name="close" />
          Delete for me
        </button>
        {entry.mine && !deleted ? (
          <button
            type="button"
            className={styles.menuItem}
            onClick={() =>
              choose(() => {
                if (window.confirm('Delete this message for everyone?'))
                  void remove(entry, 'everyone');
              })
            }
          >
            <Icon name="close" />
            Delete for everyone
          </button>
        ) : null}
        {!entry.mine && !deleted ? (
          <button
            type="button"
            className={styles.menuItem}
            onClick={() => choose(() => void report(conversation.id, 'other', entry.id))}
          >
            <Icon name="bell" />
            Report message
          </button>
        ) : null}
      </div>
    </div>
  );
}

const emojis = ['👍', '😊', '😂', '🎉', '🚀', '👌', '🔥', '❤️'];

function LiveComposer({ conversation }: { conversation: ConversationView }) {
  const { announce } = useChat();
  const { send, sendVoice, edit, typingChanged, threads } = useMessenger();
  const [text, setText] = useState('');
  const voice = useVoiceRecorder(announce);
  const [voiceSending, setVoiceSending] = useState(false);
  // One id per recording, kept across retries so the server stores it once.
  const voiceClientId = useRef<string | null>(null);
  const stopButton = useRef<HTMLButtonElement>(null);
  const voiceTools = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState<Entry | null>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const typingSince = useRef(0);
  const idleTimer = useRef<number | undefined>(undefined);
  const fieldId = useId();
  const emojiId = useId();
  const id = conversation.id;

  // The bubble's Edit item hands its message over to this composer.
  useEffect(() => {
    const onEdit = (event: Event) => {
      const entry = threads[id]?.entries.find(
        (item) => item.id === (event as CustomEvent<string>).detail,
      );
      if (!entry) return;
      setEditing(entry);
      setText(entry.text ?? '');
      requestAnimationFrame(() => field.current?.focus());
    };
    document.addEventListener('mz-edit', onEdit);
    return () => document.removeEventListener('mz-edit', onEdit);
  }, [id, threads]);

  const stopTyping = () => {
    window.clearTimeout(idleTimer.current);
    if (typingSince.current) typingChanged(id, false);
    typingSince.current = 0;
  };
  useEffect(() => () => window.clearTimeout(idleTimer.current), []);

  function onChange(value: string) {
    setText(value);
    if (editing) return;
    const now = Date.now();
    // "Typing" is sent at most every 3 s and expires after 4 s without a key.
    if (value && now - typingSince.current > 3000) {
      typingSince.current = now;
      typingChanged(id, true);
    }
    window.clearTimeout(idleTimer.current);
    idleTimer.current = window.setTimeout(stopTyping, 4000);
    if (!value) stopTyping();
  }

  async function submit(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    const value = text.trim();
    if (!value) {
      field.current?.focus();
      return;
    }
    if (editing) {
      if (value !== editing.text && !(await edit(editing, value))) return;
      setEditing(null);
    } else {
      stopTyping();
      send(id, value);
    }
    setText('');
    field.current?.focus();
  }

  const voicePhase = voice.state.phase;
  // Focus follows the recorder: Stop while recording, the player in the preview, and the
  // message field again when the composer comes back.
  const previousPhase = useRef(voicePhase);
  useEffect(() => {
    const before = previousPhase.current;
    previousPhase.current = voicePhase;
    if (voicePhase === 'recording' && before !== 'recording') stopButton.current?.focus();
    if (voicePhase === 'preview' && before === 'recording')
      voiceTools.current?.querySelector<HTMLButtonElement>('button')?.focus();
    if (voicePhase === 'idle' && before !== 'idle') field.current?.focus();
  }, [voicePhase]);

  function startVoice() {
    if (editing) {
      announce('Save or cancel your edit first.');
      return;
    }
    stopTyping();
    voiceClientId.current = null;
    void voice.start();
  }

  function sendRecording() {
    if (voiceSending) return;
    voice.finish((recording: Recording) => {
      void (async () => {
        setVoiceSending(true);
        voiceClientId.current ??= crypto.randomUUID();
        const outcome = await sendVoice(id, {
          clientMessageId: voiceClientId.current,
          blob: recording.blob,
          type: recording.type,
          durationMs: recording.durationMs,
          waveform: recording.waveform,
        });
        setVoiceSending(false);
        // A failed upload keeps the preview, so the recording can be sent again or deleted.
        if (outcome === 'sent') {
          voiceClientId.current = null;
          voice.discard();
        }
      })();
    });
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void submit();
    }
    if (event.key === 'Escape' && editing) {
      setEditing(null);
      setText('');
    }
  }

  if (!conversation.canSend)
    return (
      <div className={styles.subscription} data-testid="cannot-send">
        <Icon name="close" />
        <p>
          {conversation.blockedByMe
            ? `You blocked ${conversation.peer.displayName}. Unblock them to send messages.`
            : 'You can’t send messages in this conversation.'}
        </p>
      </div>
    );

  if (voicePhase !== 'idle') {
    const recording = voice.state.phase === 'recording' ? voice.state : null;
    const preview = voice.state.phase === 'preview' ? voice.state.recording : null;
    return (
      <div className={styles.composerWrap}>
        <form
          className={styles.composer}
          data-mode="voice"
          aria-label="Voice message"
          onSubmit={(event) => {
            event.preventDefault();
            sendRecording();
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && !voiceSending) {
              event.preventDefault();
              voice.discard();
            }
          }}
        >
          <button
            type="button"
            className={styles.composerTool}
            aria-label="Delete recording"
            onClick={voice.discard}
            disabled={voiceSending}
            data-testid="voice-delete"
          >
            <Icon name="trash" />
          </button>
          {preview ? (
            <div className={styles.voicePreview} ref={voiceTools}>
              <VoicePlayer
                src={preview.url}
                durationMs={preview.durationMs}
                waveform={preview.waveform}
                speed={false}
                label="Recording"
              />
            </div>
          ) : (
            <>
              <p className={styles.voiceRecording} data-testid="voice-recording">
                <span className={styles.recordDot} aria-hidden="true" />
                <span className={styles.visuallyHidden}>
                  {recording ? 'Recording' : 'Starting the microphone'}
                </span>
                <span aria-hidden={!recording || undefined} data-testid="voice-elapsed">
                  {recording ? durationText(recording.elapsedMs) : '0:00'}
                </span>
              </p>
              <LiveWave levels={recording?.bars ?? []} />
              <button
                ref={stopButton}
                type="button"
                className={styles.composerTool}
                aria-label="Stop recording"
                onClick={voice.stop}
                disabled={!recording}
                data-testid="voice-stop"
              >
                <Icon name="stop" />
              </button>
            </>
          )}
          <button
            type="submit"
            className={styles.send}
            aria-label="Send voice message"
            disabled={voiceSending || voicePhase === 'starting'}
            aria-busy={voiceSending || undefined}
            data-testid="voice-send"
          >
            <Icon name="send" />
          </button>
        </form>
        {voiceSending ? (
          <p className={styles.visuallyHidden} role="status">
            Sending voice message…
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div className={styles.composerWrap}>
      {editing ? (
        <p className={styles.editing}>
          <Icon name="edit" />
          Editing message
          <button
            type="button"
            onClick={() => {
              setEditing(null);
              setText('');
            }}
          >
            Cancel
          </button>
        </p>
      ) : null}
      <form
        className={styles.composer}
        onSubmit={(event) => void submit(event)}
        data-mode="message"
      >
        <button
          type="button"
          className={styles.composerTool}
          aria-label="Attach"
          onClick={() => announce(unavailable.attach)}
        >
          <Icon name="paperclip" />
        </button>
        <label htmlFor={fieldId} className={styles.visuallyHidden}>
          {editing ? 'Edit message' : 'Message'}
        </label>
        <textarea
          ref={field}
          id={fieldId}
          rows={1}
          value={text}
          placeholder="Type a message…"
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={onKeyDown}
          onBlur={stopTyping}
          maxLength={4000}
          enterKeyHint="send"
        />
        <div className={styles.emoji}>
          <button
            type="button"
            className={styles.composerTool}
            aria-label="Emoji"
            aria-expanded={emojiOpen}
            aria-controls={emojiId}
            onClick={() => setEmojiOpen((value) => !value)}
          >
            <Icon name="smile" />
          </button>
          <div
            id={emojiId}
            className={styles.emojiPanel}
            hidden={!emojiOpen}
            role="group"
            aria-label="Insert emoji"
          >
            {emojis.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => {
                  onChange(text + emoji);
                  setEmojiOpen(false);
                  field.current?.focus();
                }}
              >
                {emoji}
              </button>
            ))}
          </div>
        </div>
        <button
          type="button"
          className={styles.composerTool}
          aria-label="Voice message"
          onClick={startVoice}
          data-testid="voice-record"
        >
          <Icon name="mic" />
        </button>
        <button type="submit" className={styles.send} aria-label={editing ? 'Save' : 'Send'}>
          <Icon name={editing ? 'check' : 'send'} />
        </button>
      </form>
    </div>
  );
}
