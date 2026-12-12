'use client';

import Link from 'next/link';
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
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
import type { ConversationView } from './api';
import { ConversationMenu, ReportDialog } from './conversation-menu';
import { ConversationSearch } from './conversation-search';
import { EmojiPicker } from './emoji-picker';
import { FloatingMenu } from './floating-menu';
import {
  DeleteDialog,
  ForwardDialog,
  InfoDialog,
  PinnedBar,
  PinsDialog,
  SelectionBar,
} from './message-dialogs';
import { LiveMessages, quoteText, useStableActions } from './message-list';
import { bulkLimits, useMessenger, type Connection } from './messenger-state';
import { ProfileSetup } from './people';
import { PersonProfileDialog } from './person-profile';
import { durationText, presenceText, quoteOf, type Entry } from './thread';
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
    <OpenConversation
      key={id}
      conversation={conversation}
      typing={Boolean(typing[id])}
      headingRef={heading}
    />
  );
}

type DialogState =
  | { kind: 'delete'; entries: Entry[]; scope: 'me' | 'everyone' | 'choose' }
  | { kind: 'forward'; entries: Entry[] }
  | { kind: 'info'; entryId: string }
  | { kind: 'report'; entry: Entry }
  | { kind: 'pins' };

/** What the composer is doing besides writing a new message. */
export type Composing = { mode: 'edit' | 'reply'; entry: Entry };

function OpenConversation({
  conversation,
  typing,
  headingRef,
}: {
  conversation: ConversationView;
  typing: boolean;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
}) {
  const { announce } = useChat();
  const messenger = useMessenger();
  const { threads, pins, jumpTo, react, pin, retry, discard, removeMany } = messenger;
  const id = conversation.id;
  const thread = threads[id];
  const entries = thread?.entries ?? [];
  const pinned = pins[id] ?? [];
  const [composing, setComposing] = useState<Composing | null>(null);
  const [selection, setSelection] = useState<ReadonlySet<string> | null>(null);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [searching, setSearching] = useState(false);
  const [highlight, setHighlight] = useState('');

  const picked = selection ? entries.filter((entry) => selection.has(entry.id)) : [];
  // Selected messages can disappear meanwhile (deleted elsewhere, history cleared).
  const selected = useMemo(() => {
    if (!selection) return null;
    const known = new Set(entries.map((entry) => entry.id));
    return new Set([...selection].filter((entryId) => known.has(entryId)));
  }, [entries, selection]);

  function copy(items: Entry[]) {
    const text = items.flatMap((entry) => (entry.text ? [entry.text] : [])).join('\n\n');
    if (!text) return announce('There is no text to copy.');
    void navigator.clipboard
      .writeText(text)
      .then(() => announce(items.length > 1 ? 'Messages copied.' : 'Message copied.'))
      .catch(() => announce('Copying isn’t allowed in this browser.'));
  }

  function toggle(entry: Entry) {
    setSelection((current) => {
      const next = new Set(current ?? []);
      if (next.has(entry.id)) next.delete(entry.id);
      else if (next.size >= bulkLimits.remove) {
        announce(`You can select up to ${bulkLimits.remove} messages.`);
        return current;
      } else next.add(entry.id);
      return next;
    });
  }

  const actions = useStableActions({
    reply: (entry) => setComposing({ mode: 'reply', entry }),
    edit: (entry) => setComposing({ mode: 'edit', entry }),
    copy: (entry) => copy([entry]),
    react: (entry, emoji) => void react(entry, emoji),
    pin: (entry, value) => void pin(entry, value),
    forward: (entry) => setDialog({ kind: 'forward', entries: [entry] }),
    select: toggle,
    remove: (entry, scope) => setDialog({ kind: 'delete', entries: [entry], scope }),
    report: (entry) => setDialog({ kind: 'report', entry }),
    info: (entry) => setDialog({ kind: 'info', entryId: entry.id }),
    retry: (entry) => retry(id, entry.id),
    discard: (entry) => discard(id, entry.id),
    open: (reply) => void jumpTo(id, reply.messageId, reply.sequence),
  });

  const closeSearch = useCallback(() => {
    setSearching(false);
    setHighlight('');
  }, []);
  const info =
    dialog?.kind === 'info' ? entries.find((entry) => entry.id === dialog.entryId) : null;

  async function deleteEntries(items: Entry[], scope: 'me' | 'everyone') {
    if (await removeMany(items, scope)) setSelection(null);
  }

  return (
    <section
      className={styles.conversation}
      aria-labelledby={`${id}-title`}
      data-kind="private"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && selection && !event.defaultPrevented) setSelection(null);
        if (event.key.toLowerCase() === 'f' && (event.ctrlKey || event.metaKey) && !event.altKey) {
          // The browser's own search would miss everything that isn't loaded.
          event.preventDefault();
          setSearching(true);
        }
      }}
    >
      <div>
        <LiveHeader
          conversation={conversation}
          typing={typing}
          headingRef={headingRef}
          onSearch={() => setSearching(true)}
        />
        {searching ? (
          <ConversationSearch
            conversationId={id}
            onHighlight={setHighlight}
            onClose={closeSearch}
          />
        ) : null}
        {pinned.length ? (
          <PinnedBar
            pins={pinned}
            onOpen={(message) => void jumpTo(id, message.id, message.sequence)}
            onAll={() => setDialog({ kind: 'pins' })}
          />
        ) : null}
      </div>
      <ConnectionNote />
      {thread?.status === 'error' ? (
        <div className={styles.index}>
          <EmptyState icon="chat" title="Messages didn’t load" text="Try again in a moment.">
            <button type="button" className={styles.emptyAction} onClick={() => messenger.load(id)}>
              Try again
            </button>
          </EmptyState>
        </div>
      ) : (
        <LiveMessages
          conversation={conversation}
          entries={entries}
          actions={actions}
          selected={selected}
          highlight={highlight}
        />
      )}
      {selected ? (
        <SelectionBar
          entries={picked}
          onCancel={() => setSelection(null)}
          onCopy={() => {
            copy(picked);
            setSelection(null);
          }}
          onForward={() => setDialog({ kind: 'forward', entries: picked })}
          onDelete={() => setDialog({ kind: 'delete', entries: picked, scope: 'choose' })}
        />
      ) : null}
      {/* Kept while selecting, so unsent text and a recording survive it. */}
      <div hidden={selected !== null}>
        <LiveComposer
          conversation={conversation}
          composing={composing}
          setComposing={setComposing}
        />
      </div>
      {dialog?.kind === 'delete' ? (
        <DeleteDialog
          entries={dialog.entries}
          scope={dialog.scope}
          peerName={conversation.peer.displayName}
          onDelete={(scope) => void deleteEntries(dialog.entries, scope)}
          onClose={() => setDialog(null)}
        />
      ) : dialog?.kind === 'forward' ? (
        <ForwardDialog
          entries={dialog.entries}
          onClose={() => setDialog(null)}
          onForwarded={() => setSelection(null)}
        />
      ) : dialog?.kind === 'report' ? (
        <ReportDialog
          conversation={conversation}
          messageId={dialog.entry.id}
          onClose={() => setDialog(null)}
        />
      ) : dialog?.kind === 'pins' ? (
        <PinsDialog
          pins={pinned}
          peerName={conversation.peer.displayName}
          onOpen={(message) => {
            setDialog(null);
            void jumpTo(id, message.id, message.sequence);
          }}
          onUnpin={(message) => void pin(message, false)}
          onClose={() => setDialog(null)}
        />
      ) : info ? (
        <InfoDialog entry={info} conversation={conversation} onClose={() => setDialog(null)} />
      ) : null}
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
  onSearch,
}: {
  conversation: ConversationView;
  typing: boolean;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  onSearch: () => void;
}) {
  const { announce } = useChat();
  const calls = useCalls();
  const peer = conversation.peer;
  const [profileOpen, setProfileOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const moreButton = useRef<HTMLButtonElement>(null);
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
        <button
          ref={moreButton}
          type="button"
          className={styles.actionButton}
          aria-label="More options"
          title="More options"
          aria-haspopup="true"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((value) => !value)}
        >
          <Icon name="more" />
        </button>
      </div>
      <ConversationMenu
        conversation={conversation}
        anchor={menuOpen ? moreButton.current : null}
        onClose={() => setMenuOpen(false)}
        selected
        onSearch={onSearch}
      />
      {profileOpen ? (
        <PersonProfileDialog person={peer} onClose={() => setProfileOpen(false)} />
      ) : null}
    </header>
  );
}

const emojis = ['👍', '😊', '😂', '🎉', '🚀', '👌', '🔥', '❤️'];

function LiveComposer({
  conversation,
  composing,
  setComposing,
}: {
  conversation: ConversationView;
  composing: Composing | null;
  setComposing: (composing: Composing | null) => void;
}) {
  const { announce } = useChat();
  const { send, sendVoice, edit, typingChanged, threads, saveDraft } = useMessenger();
  const [text, setText] = useState(() => conversation.draft?.text ?? '');
  /** What the server and the other devices have: only text that differs is this person's. */
  const synced = useRef(conversation.draft?.text ?? '');
  const voice = useVoiceRecorder(announce);
  const [voiceSending, setVoiceSending] = useState(false);
  // One id per recording, kept across retries so the server stores it once.
  const voiceClientId = useRef<string | null>(null);
  const stopButton = useRef<HTMLButtonElement>(null);
  const voiceTools = useRef<HTMLDivElement>(null);
  const editing = composing?.mode === 'edit' ? composing.entry : null;
  const replying = composing?.mode === 'reply' ? composing.entry : null;
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [moreEmoji, setMoreEmoji] = useState<HTMLElement | null>(null);
  const emojiButton = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const typingSince = useRef(0);
  const idleTimer = useRef<number | undefined>(undefined);
  const fieldId = useId();
  const emojiId = useId();
  const id = conversation.id;

  // A message's Edit or Reply hands it over to this composer.
  const draftText = useRef(text);
  const previous = useRef<Composing | null>(null);
  useEffect(() => {
    const before = previous.current;
    previous.current = composing;
    if (composing === before) return;
    if (composing?.mode === 'edit') {
      // The unsent text waits while an older message is edited.
      if (before?.mode !== 'edit') draftText.current = text;
      setText(composing.entry.text ?? '');
    } else if (before?.mode === 'edit') setText(draftText.current);
    if (composing)
      // After the menu that started this has given the focus back.
      requestAnimationFrame(() => field.current?.focus());
  }, [composing, text]);

  // The draft's quoted message, once this conversation's messages are here.
  const draftReply = conversation.draft?.replyToMessageId ?? null;
  const restored = useRef(false);
  const draftEntry = draftReply
    ? threads[id]?.entries.find((entry) => entry.id === draftReply && entry.state === 'VISIBLE')
    : undefined;
  useEffect(() => {
    if (restored.current || !draftEntry || composing) return;
    restored.current = true;
    setComposing({ mode: 'reply', entry: draftEntry });
  }, [composing, draftEntry, setComposing]);

  // Written on another device: shown here unless something else is being written here.
  const incoming = conversation.draft?.text ?? '';
  useEffect(() => {
    if (incoming === synced.current) return;
    if (editing) draftText.current = incoming;
    else if (text === synced.current) setText(incoming);
    synced.current = incoming;
  }, [editing, incoming, text]);

  const keepDraft = (value: string, reply: Entry | null) => {
    synced.current = value.trim() || reply ? value : '';
    saveDraft(id, value, reply?.id ?? null);
  };

  const stopTyping = () => {
    window.clearTimeout(idleTimer.current);
    if (typingSince.current) typingChanged(id, false);
    typingSince.current = 0;
  };
  useEffect(() => () => window.clearTimeout(idleTimer.current), []);

  function onChange(value: string) {
    setText(value);
    if (editing) return;
    keepDraft(value, replying);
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
      setComposing(null);
    } else {
      stopTyping();
      send(id, value, replying);
      setText('');
      setComposing(null);
      restored.current = true;
      keepDraft('', null);
    }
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

  function cancelComposing() {
    if (replying) {
      restored.current = true;
      keepDraft(text, null);
    }
    setComposing(null);
    field.current?.focus();
  }

  function addEmoji(emoji: string) {
    const element = field.current;
    // Where the cursor was, not always at the end.
    const from = element?.selectionStart ?? text.length;
    const to = element?.selectionEnd ?? from;
    onChange(text.slice(0, from) + emoji + text.slice(to));
    setEmojiOpen(false);
    setMoreEmoji(null);
    requestAnimationFrame(() => {
      element?.focus();
      element?.setSelectionRange(from + emoji.length, from + emoji.length);
    });
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void submit();
    }
    if (event.key === 'Escape' && composing) {
      event.preventDefault();
      cancelComposing();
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
          <button type="button" onClick={cancelComposing}>
            Cancel
          </button>
        </p>
      ) : replying ? (
        <div className={styles.replying} data-testid="replying">
          <Icon name="reply" />
          <p>
            <span className={styles.quoteAuthor}>
              {replying.mine
                ? 'Replying to yourself'
                : `Replying to ${conversation.peer.displayName}`}
            </span>
            <span className={styles.quoteText}>{quoteText(quoteOf(replying))}</span>
          </p>
          <button type="button" aria-label="Cancel reply" onClick={cancelComposing}>
            <Icon name="close" />
          </button>
        </div>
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
            ref={emojiButton}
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
              <button key={emoji} type="button" onClick={() => addEmoji(emoji)}>
                {emoji}
              </button>
            ))}
            <button
              type="button"
              className={styles.moreEmoji}
              onClick={() => {
                setEmojiOpen(false);
                setMoreEmoji(emojiButton.current);
              }}
            >
              More emoji
            </button>
          </div>
          {moreEmoji ? (
            <FloatingMenu anchor={moreEmoji} label="All emoji" onClose={() => setMoreEmoji(null)}>
              <EmojiPicker onPick={addEmoji} />
            </FloatingMenu>
          ) : null}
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
