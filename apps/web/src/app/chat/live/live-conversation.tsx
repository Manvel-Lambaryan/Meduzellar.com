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
import { contacts } from '../../../demo/call-data';
import { openCallSetup } from '../../../demo/calls';
import { Avatar } from '../avatar';
import { unavailable, useChat } from '../chat-state';
import { ConversationInformation } from '../information/conversation-information';
import { detailsPreference, DetailsPanel, useWideScreen } from '../information/details-panel';
import { EmptyState } from '../empty-state';
import { Icon } from '../icons';
import styles from '../chat.module.css';
import type { ConversationView } from './api';
import { AttachmentTray, AttachMenu, useAddFiles, useFileDrop } from './attachments';
import { ConversationMenu, ReportDialog } from './conversation-menu';
import { ConversationSearch } from './conversation-search';
import { EmojiPicker } from './emoji-picker';
import { FloatingMenu } from './floating-menu';
import { GalleryDialog } from './gallery';
import { useUploads } from './media';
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
import { Viewer, type ViewerItem } from './viewer';
import { LiveWave, playOnly, useVoiceRecorder, VoicePlayer, type Recording } from './voice';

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
  | { kind: 'pins' }
  | { kind: 'gallery' }
  | { kind: 'viewer'; messageId: string; attachmentId: string };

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
  const { threads, pins, jumpTo, react, pin, retry, discard, removeMany, uploads } = messenger;
  const id = conversation.id;
  const thread = threads[id];
  const entries = thread?.entries ?? [];
  const pinned = pins[id] ?? [];
  const [composing, setComposing] = useState<Composing | null>(null);
  const [selection, setSelection] = useState<ReadonlySet<string> | null>(null);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [searching, setSearching] = useState(false);
  const [highlight, setHighlight] = useState('');
  const wide = useWideScreen();
  const [panelOpen, setPanelOpen] = useState(() => detailsPreference.open);
  const togglePanel = () => {
    detailsPreference.open = !panelOpen;
    setPanelOpen(!panelOpen);
  };
  const section = useRef<HTMLElement>(null);
  const addFiles = useAddFiles(uploads, id, announce);
  const dropping = useFileDrop(
    section,
    conversation.canSend && composing?.mode !== 'edit' && !selection,
    (files) => void addFiles(files),
    () => announce('A folder can’t be sent. Put it in a ZIP archive first.'),
  );
  const callPhase = useCalls()?.view?.phase;
  const inCall = callPhase !== undefined && callPhase !== 'ended';
  useEffect(() => {
    // A ringing or running call is not talked over.
    if (inCall) playOnly(null);
  }, [inCall]);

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
    view: (entry, attachmentId) => setDialog({ kind: 'viewer', messageId: entry.id, attachmentId }),
  });

  const closeDialog = useCallback(() => setDialog(null), []);
  const closeSearch = useCallback(() => {
    setSearching(false);
    setHighlight('');
  }, []);
  const info =
    dialog?.kind === 'info' ? entries.find((entry) => entry.id === dialog.entryId) : null;

  async function deleteEntries(items: Entry[], scope: 'me' | 'everyone') {
    if (await removeMany(items, scope)) setSelection(null);
  }

  function goTo(item: { messageId: string; sequence: number }) {
    setDialog(null);
    void jumpTo(id, item.messageId, item.sequence);
  }

  // Every loaded photo and video, so the viewer goes from one message to the next.
  const viewable: ViewerItem[] =
    dialog?.kind === 'viewer'
      ? entries.flatMap((entry) =>
          entry.status !== 'stored'
            ? []
            : entry.attachments
                .filter((item) => item.kind === 'image' || item.kind === 'video')
                .map((attachment) => ({
                  messageId: entry.id,
                  sequence: entry.sequence,
                  from: entry.mine ? 'You' : conversation.peer.displayName,
                  createdAt: entry.createdAt,
                  caption: entry.text,
                  attachment,
                })),
        )
      : [];

  return (
    <>
      <section
        ref={section}
        className={styles.conversation}
        aria-labelledby={`${id}-title`}
        data-kind="private"
        onKeyDown={(event) => {
          if (event.key === 'Escape' && selection && !event.defaultPrevented) setSelection(null);
          if (
            event.key.toLowerCase() === 'f' &&
            (event.ctrlKey || event.metaKey) &&
            !event.altKey
          ) {
            // The browser's own search would miss everything that isn't loaded.
            event.preventDefault();
            setSearching(true);
          }
        }}
      >
        <div>
          <LiveHeader
            key={messenger.profile?.accountId}
            onJump={goTo}
            onMessage={() =>
              requestAnimationFrame(() =>
                section.current
                  ?.querySelector<HTMLTextAreaElement>('form[data-mode="message"] textarea')
                  ?.focus(),
              )
            }
            conversation={conversation}
            typing={typing}
            headingRef={headingRef}
            onSearch={() => setSearching(true)}
            onGallery={() => setDialog({ kind: 'gallery' })}
            details={wide ? { open: panelOpen, toggle: togglePanel } : null}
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
              <button
                type="button"
                className={styles.emptyAction}
                onClick={() => messenger.load(id)}
              >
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
        {dropping ? (
          <p className={styles.dropHere} role="status">
            <Icon name="paperclip" />
            Drop files to add them
          </p>
        ) : null}
        {dialog?.kind === 'gallery' ? (
          <GalleryDialog
            conversation={conversation}
            onClose={() => setDialog(null)}
            onGoTo={goTo}
          />
        ) : dialog?.kind === 'viewer' ? (
          <Viewer items={viewable} start={dialog} onClose={closeDialog} onGoTo={goTo} />
        ) : dialog?.kind === 'delete' ? (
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
      {wide && panelOpen ? (
        <DetailsPanel
          conversation={conversation}
          onSearch={() => setSearching(true)}
          onGallery={() => setDialog({ kind: 'gallery' })}
          onView={(messageId, attachmentId) =>
            setDialog({ kind: 'viewer', messageId, attachmentId })
          }
        />
      ) : null}
    </>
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

/** A call is direct communication: closed whenever writing is (block, restriction, inactive). */
const callsClosed = 'Calls aren’t available in this conversation';

function LiveHeader({
  onJump,
  onMessage,
  conversation,
  typing,
  headingRef,
  onSearch,
  onGallery,
  details,
}: {
  conversation: ConversationView;
  typing: boolean;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  onSearch: () => void;
  onGallery: () => void;
  onJump: (target: { messageId: string; sequence: number }) => void;
  onMessage: () => void;
  /** The side panel of wide screens; null where the drawer takes its place. */
  details: { open: boolean; toggle: () => void } | null;
}) {
  const { announce } = useChat();
  const calls = useCalls();
  const peer = conversation.peer;
  const startCall = () =>
    calls
      ? calls.start(conversation.id, {
          accountId: peer.accountId,
          username: peer.username,
          displayName: peer.displayName,
        })
      : announce(unavailable.call);
  // The translated call is planned and simulated. It is offered for the sample people only, so
  // nobody is shown a call to a real account that does not happen.
  const sample = Object.values(contacts).find((contact) => contact.name === peer.displayName);
  const translate = () =>
    sample && (!calls?.view || calls.view.phase === 'ended')
      ? openCallSetup(sample.id)
      : announce(unavailable.translate);
  function fromInformation(action: () => void) {
    setInformationOpen(false);
    action();
  }
  const [informationOpen, setInformationOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const nameButton = useRef<HTMLButtonElement>(null);
  const [, tick] = useState(0);
  // "Last seen 3 min ago" stays true while the conversation is open.
  useEffect(() => {
    const timer = window.setInterval(() => tick((value) => value + 1), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <header className={styles.conversationHeader}>
      <Link href="/chat" className={styles.back} aria-label="Back to chats" scroll={false}>
        <Icon name="arrowLeft" />
      </Link>
      {/* The avatar repeats the name button below, for pointer users only. */}
      <button
        type="button"
        className={styles.personTrigger}
        style={{ flex: 'none' }}
        tabIndex={-1}
        aria-hidden="true"
        data-testid="peer-avatar-button"
        onClick={() => setInformationOpen(true)}
      >
        <Avatar name={peer.displayName} size="large" />
      </button>
      <div className={styles.conversationTitle}>
        <h2 id={`${conversation.id}-title`} tabIndex={-1} ref={headingRef}>
          <button
            ref={nameButton}
            type="button"
            className={styles.personTrigger}
            aria-haspopup="dialog"
            aria-label={`${peer.displayName}, conversation information`}
            data-testid="peer-profile-button"
            onClick={() => setInformationOpen(true)}
          >
            {peer.displayName}
          </button>
        </h2>
        <p data-testid="peer-status" data-online={(peer.online && !typing) || undefined}>
          {typing ? <span className={styles.typing}>typing…</span> : presenceText(peer)}
        </p>
      </div>
      <div className={styles.conversationActions} role="toolbar" aria-label="Conversation actions">
        <button
          type="button"
          className={styles.actionButton}
          data-action="translate"
          aria-label="Translate"
          title="Translate"
          onClick={translate}
        >
          <Icon name="translate" />
        </button>
        <button
          type="button"
          className={styles.actionButton}
          aria-label="Voice call"
          title={conversation.canSend ? 'Voice call' : callsClosed}
          disabled={!conversation.canSend}
          onClick={startCall}
        >
          <Icon name="phone" />
        </button>
        <button
          type="button"
          className={styles.actionButton}
          aria-label="Video call"
          title={conversation.canSend ? 'Video call' : callsClosed}
          disabled={!conversation.canSend}
          onClick={() => announce(unavailable.video)}
        >
          <Icon name="video" />
        </button>
        <button
          type="button"
          className={styles.actionButton}
          data-action="details"
          aria-label="Conversation details"
          title="Conversation details"
          aria-pressed={details?.open}
          aria-haspopup={details ? undefined : 'dialog'}
          onClick={() => (details ? details.toggle() : setInformationOpen(true))}
        >
          <Icon name="panel" />
        </button>
      </div>
      <ConversationMenu
        conversation={conversation}
        anchor={menuOpen ? nameButton.current : null}
        onClose={() => setMenuOpen(false)}
        selected
        onSearch={onSearch}
        onGallery={onGallery}
      />
      {informationOpen && (
        <ConversationInformation
          conversation={conversation}
          close={() => setInformationOpen(false)}
          profile={() => fromInformation(() => setProfileOpen(true))}
          message={() => fromInformation(onMessage)}
          call={() => fromInformation(startCall)}
          mute={() => fromInformation(() => setMenuOpen(true))}
          search={() => fromInformation(onSearch)}
          more={() => fromInformation(() => setMenuOpen(true))}
          jump={onJump}
        />
      )}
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
  const { send, sendVoice, sendMedia, uploads, edit, typingChanged, threads, saveDraft } =
    useMessenger();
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
  const files = useUploads().filter((item) => item.conversationId === id && !item.messageId);
  const addFiles = useAddFiles(uploads, id, announce);
  const [attaching, setAttaching] = useState(false);
  const attachButton = useRef<HTMLButtonElement>(null);
  const callPhase = useCalls()?.view?.phase;
  const inCall = callPhase !== undefined && callPhase !== 'ended';
  /** The finger is still on the microphone button it started with. */
  const holding = useRef(false);
  const holdTimer = useRef<number | undefined>(undefined);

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

  const stopTyping = useCallback(() => {
    window.clearTimeout(idleTimer.current);
    if (typingSince.current) typingChanged(id, false);
    typingSince.current = 0;
  }, [id, typingChanged]);
  useEffect(() => stopTyping, [stopTyping]);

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
    if (editing?.kind === 'media') {
      // A caption may be emptied.
      if (value !== (editing.text ?? '') && !(await edit(editing, value))) return;
      setComposing(null);
      field.current?.focus();
      return;
    }
    if (files.length && !editing) {
      if (files.some((item) => item.state === 'failed')) {
        announce('Some files didn’t upload. Retry or remove them first.');
        return;
      }
      stopTyping();
      sendMedia(
        id,
        files.map((item) => item.id),
        value,
        replying,
      );
      setText('');
      setComposing(null);
      restored.current = true;
      keepDraft('', null);
      field.current?.focus();
      return;
    }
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
    if (inCall) {
      announce('You’re in a call. End it to record a voice message.');
      return;
    }
    stopTyping();
    playOnly(null);
    voiceClientId.current = null;
    void voice.start();
  }

  // A call needs the microphone, and nobody records unseen: both keep what was recorded.
  const recordingStop = voice.stop;
  const recordingDiscard = voice.discard;
  useEffect(() => {
    if (!inCall) return;
    if (voicePhase === 'starting') recordingDiscard();
    if (voicePhase !== 'recording') return;
    recordingStop();
    announce('Recording stopped because of a call. What you recorded is kept.');
  }, [announce, inCall, recordingDiscard, recordingStop, voicePhase]);
  useEffect(() => {
    if (voicePhase !== 'recording') return;
    const hidden = () => {
      if (document.visibilityState !== 'hidden') return;
      recordingStop();
      announce('Recording stopped when you left the tab. What you recorded is kept.');
    };
    document.addEventListener('visibilitychange', hidden);
    return () => document.removeEventListener('visibilitychange', hidden);
  }, [announce, recordingStop, voicePhase]);
  // Hold to record on a touch screen: letting go opens the preview, it never sends.
  useEffect(() => {
    const release = () => {
      window.clearTimeout(holdTimer.current);
      if (!holding.current) return;
      holding.current = false;
      recordingStop();
    };
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    return () => {
      window.clearTimeout(holdTimer.current);
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
    };
  }, [recordingStop]);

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
            : conversation.restrictedByMe
              ? `You restricted messages with ${conversation.peer.displayName}. Remove the restriction to write.`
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
            <button
              type="button"
              className={styles.composerTool}
              aria-label="Record again"
              title="Record again"
              onClick={startVoice}
              disabled={voiceSending}
              data-testid="voice-again"
            >
              <Icon name="mic" />
            </button>
          ) : null}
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
          {editing.kind === 'media' ? 'Editing caption' : 'Editing message'}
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
      {files.length && !editing ? (
        <AttachmentTray items={files} uploads={uploads} conversationId={id} announce={announce} />
      ) : null}
      <form
        className={styles.composer}
        onSubmit={(event) => void submit(event)}
        data-mode="message"
        data-ready={text.trim() || files.length || editing ? true : undefined}
      >
        <button
          ref={attachButton}
          type="button"
          className={styles.composerTool}
          aria-label="Attach"
          aria-haspopup="true"
          aria-expanded={attaching}
          onClick={() =>
            editing ? announce('Save or cancel your edit first.') : setAttaching((value) => !value)
          }
        >
          <Icon name="paperclip" />
        </button>
        <AttachMenu
          anchor={attaching ? attachButton.current : null}
          onClose={() => setAttaching(false)}
          onFiles={(chosen, choice) => {
            void addFiles(chosen, choice);
            field.current?.focus();
          }}
          onVoice={startVoice}
        />
        <label htmlFor={fieldId} className={styles.visuallyHidden}>
          {editing ? 'Edit message' : 'Message'}
        </label>
        <textarea
          ref={field}
          id={fieldId}
          rows={1}
          value={text}
          data-composer-field
          placeholder={
            (files.length && !editing) || editing?.kind === 'media' ? 'Add a caption…' : 'Message'
          }
          onPaste={(event) => {
            const pasted = [...event.clipboardData.files];
            // Office apps put a picture of the text beside the text: the text wins.
            if (!pasted.length || editing || event.clipboardData.getData('text/plain')) return;
            event.preventDefault();
            void addFiles(pasted);
          }}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={onKeyDown}
          onBlur={stopTyping}
          maxLength={4000}
          enterKeyHint="send"
        />
        <Link
          href="/ai"
          className={styles.composerTool}
          aria-label="AI Assistant"
          title="AI Assistant"
          data-optional=""
        >
          <Icon name="jellyfish" />
        </Link>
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
          onContextMenu={(event) => event.preventDefault()}
          onPointerDown={(event) => {
            if (event.pointerType !== 'touch') return;
            holdTimer.current = window.setTimeout(() => {
              holding.current = true;
              startVoice();
            }, 350);
          }}
          data-hold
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
