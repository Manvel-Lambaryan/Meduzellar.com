'use client';

import Image from 'next/image';
import Link from 'next/link';
import {
  Fragment,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { Dialog } from '../../components/shell/ui';
import { openCallSetup } from '../../demo/calls';
import { Avatar, ConversationAvatar } from './avatar';
import { unavailable, useChat, usePreview } from './chat-state';
import { CommunityDialog, CommunityTool, PreviewBar, type Panel } from './community/panel';
import { fixturePeople } from './fixtures';
import { Icon, type IconName } from './icons';
import { detailsPreference, useWideScreen } from './information/details-panel';
import panel from './information/details-panel.module.css';
import { SampleDetails } from './information/sample-details';
import {
  canPublish,
  composerMode,
  formatViews,
  headerActions,
  plainText,
  subtitle,
  type ChannelConversation,
  type Conversation,
  type HeaderAction,
  type Message,
  type TextBlock,
} from './model';
import styles from './chat.module.css';

export function ConversationView({ id }: { id: string }) {
  const communityPreview = usePreview()?.active;
  const { conversations, markRead } = useChat();
  const conversation = conversations.find((item) => item.id === id);
  const [attachment, setAttachment] = useState<{ id: string; text: string } | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  // A sample person's details: beside the chat on wide screens, otherwise in a dialog.
  const wide = useWideScreen();
  const [panelOpen, setPanelOpen] = useState(() => detailsPreference.open);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [muted, setMuted] = useState(false);

  useEffect(() => {
    markRead(id);
    // Opening a conversation moves focus to its name, so screen readers hear where they are.
    heading.current?.focus({ preventScroll: true });
  }, [id, markRead]);

  if (!conversation) return null;
  const person = conversation.kind === 'private' && conversation.sample ? conversation : null;
  const showPanel = (open: boolean) => {
    detailsPreference.open = open;
    setPanelOpen(open);
  };
  const toggle: DetailsToggle = {
    open: wide ? panelOpen : undefined,
    toggle: () => (wide ? showPanel(!panelOpen) : setDialogOpen(true)),
    show: () => (wide ? showPanel(true) : setDialogOpen(true)),
  };
  const details = person ? (
    <SampleDetails id={person.id} name={person.name} muted={muted} onMute={setMuted} />
  ) : null;

  const view = (
    <section
      className={styles.conversation}
      aria-labelledby={`${id}-title`}
      data-kind={conversation.kind}
    >
      <ConversationHeader conversation={conversation} headingRef={heading} details={toggle} />
      {communityPreview && (conversation.kind === 'group' || conversation.kind === 'channel') ? (
        <PreviewBar space={conversation}>
          <SampleNote />
        </PreviewBar>
      ) : (
        <SampleNote />
      )}
      {conversation.kind === 'channel' ? (
        <ChannelFeed channel={conversation} />
      ) : conversation.kind === 'ai' ? (
        <AIConversation messages={conversation.messages} dayLabel={conversation.dayLabel} />
      ) : (
        <MessageList conversation={conversation} />
      )}
      {/* Keyed: a draft never follows you into another conversation. */}
      <MessageComposer
        key={conversation.id}
        conversation={conversation}
        onAttach={
          communityPreview &&
          (conversation.kind === 'group' ||
            (conversation.kind === 'channel' && canPublish(conversation)))
            ? (text) => setAttachment({ id, text })
            : undefined
        }
      />
      {attachment?.id === id &&
        (conversation.kind === 'group' || conversation.kind === 'channel') && (
          <CommunityDialog
            space={conversation}
            initial="Attachments"
            text={attachment.text}
            close={() => setAttachment(null)}
          />
        )}
    </section>
  );
  if (!person) return view;
  return (
    <>
      {view}
      {wide && panelOpen ? (
        <aside
          className={panel.panel}
          aria-label="Conversation details"
          data-testid="details-panel"
        >
          {details}
        </aside>
      ) : null}
      <Dialog
        open={!wide && dialogOpen}
        onClose={() => setDialogOpen(false)}
        title="Conversation details"
      >
        <div className={`${panel.panel} ${panel.inDialog}`}>{details}</div>
      </Dialog>
    </>
  );
}

/** `open` is undefined where the details are a dialog. */
type DetailsToggle = { open: boolean | undefined; toggle: () => void; show: () => void };

export function ConversationHeader({
  conversation,
  headingRef,
  details,
}: {
  conversation: Conversation;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  details?: DetailsToggle;
}) {
  const preview = usePreview();
  const line = subtitle(conversation);
  return (
    <header className={styles.conversationHeader}>
      {preview?.active ? (
        <button
          type="button"
          className={styles.back}
          aria-label="Back to chats"
          onClick={() => preview.select('')}
        >
          <Icon name="arrowLeft" />
        </button>
      ) : (
        <Link href="/chat" className={styles.back} aria-label="Back to chats" scroll={false}>
          <Icon name="arrowLeft" />
        </Link>
      )}
      <ConversationAvatar conversation={conversation} size="large" />
      <div className={styles.conversationTitle}>
        <h2 id={`${conversation.id}-title`} tabIndex={-1} ref={headingRef}>
          {conversation.kind === 'private' && conversation.sample && details ? (
            // On phones the name is the way to the details, as in a private chat.
            <button
              type="button"
              className={styles.personTrigger}
              aria-haspopup={details.open === undefined ? 'dialog' : undefined}
              aria-label={`${conversation.name}, conversation information`}
              onClick={details.show}
            >
              {conversation.name}
            </button>
          ) : (
            conversation.name
          )}
        </h2>
        <p>
          {line.online !== undefined ? (
            <span
              className={styles.statusDot}
              data-online={line.online || undefined}
              aria-hidden="true"
            />
          ) : null}
          {line.text}
        </p>
      </div>
      {conversation.kind === 'private' && conversation.sample && details ? (
        <PersonActions id={conversation.id} details={details} />
      ) : (
        <ConversationActions conversation={conversation} />
      )}
    </header>
  );
}

const actionSpec: Record<HeaderAction, { label: string; icon: IconName; notice: string }> = {
  'video-call': { label: 'Video call', icon: 'video', notice: unavailable.video },
  'voice-call': { label: 'Voice call', icon: 'phone', notice: unavailable.call },
  'add-participant': {
    label: 'Add participant',
    icon: 'userPlus',
    notice: unavailable.participants,
  },
  'group-settings': {
    label: 'Group settings',
    icon: 'sliders',
    notice: unavailable.groupSettings,
  },
  search: { label: 'Search in channel', icon: 'search', notice: unavailable.channelSearch },
  notifications: {
    label: 'Channel notifications',
    icon: 'bell',
    notice: unavailable.channelNotifications,
  },
  'new-ai-conversation': { label: 'New conversation', icon: 'edit', notice: unavailable.aiNew },
  'ai-history': { label: 'Conversation history', icon: 'history', notice: unavailable.aiHistory },
  'ai-settings': { label: 'AI settings', icon: 'settings', notice: unavailable.aiSettings },
  more: { label: 'More options', icon: 'more', notice: unavailable.more },
};

/** Folded away on narrow screens; they belong in the More menu once it exists. */
const secondaryActions = new Set<HeaderAction>(['group-settings', 'ai-history', 'ai-settings']);

export function ConversationActions({ conversation }: { conversation: Conversation }) {
  const communityPreview = usePreview()?.active;
  const { announce } = useChat();
  const actions = headerActions(conversation);
  const [panel, openPanel] = useState<Panel | null>(null);
  const space =
    communityPreview && (conversation.kind === 'group' || conversation.kind === 'channel')
      ? conversation
      : null;
  const label = (action: HeaderAction) =>
    conversation.kind === 'saved' && action === 'search'
      ? 'Search in chat'
      : actionSpec[action].label;
  function act(action: HeaderAction) {
    if (space) {
      if (action === 'more') return openPanel('Information');
      if (action === 'notifications') return openPanel('Notifications');
      if (action === 'search') return openPanel('Search');
      if (action === 'group-settings') return openPanel('Manage');
      if (action === 'add-participant') return openPanel('Invitations');
    }
    announce(actionSpec[action].notice);
  }
  return (
    <div className={styles.conversationActions} role="toolbar" aria-label="Conversation actions">
      {space && panel && (
        <CommunityDialog space={space} initial={panel} close={() => openPanel(null)} />
      )}
      {actions.map((action) => (
        <button
          key={action}
          type="button"
          className={styles.actionButton}
          data-action={action}
          data-secondary={secondaryActions.has(action) || undefined}
          aria-label={label(action)}
          title={label(action)}
          onClick={() => act(action)}
        >
          <Icon name={actionSpec[action].icon} />
        </button>
      ))}
    </div>
  );
}

/** A sample person's actions, as in a private chat: calls go to the simulated call. */
function PersonActions({ id, details }: { id: string; details: DetailsToggle }) {
  const { announce } = useChat();
  return (
    <div className={styles.conversationActions} role="toolbar" aria-label="Conversation actions">
      <button
        type="button"
        className={styles.actionButton}
        data-action="translate"
        aria-label="Translate"
        title="Translate"
        onClick={() => openCallSetup(id)}
      >
        <Icon name="translate" />
      </button>
      <button
        type="button"
        className={styles.actionButton}
        aria-label="Voice call"
        title="Voice call"
        onClick={() => openCallSetup(id)}
      >
        <Icon name="phone" />
      </button>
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
        data-action="details"
        aria-label="Conversation details"
        title="Conversation details"
        aria-pressed={details.open}
        aria-haspopup={details.open === undefined ? 'dialog' : undefined}
        onClick={details.toggle}
      >
        <Icon name="panel" />
      </button>
    </div>
  );
}

/** Keeps the newest message in view when a conversation opens or grows. */
function useStickToBottom(dependency: unknown) {
  const scroller = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = scroller.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [dependency]);
  return scroller;
}

export function MessageList({
  conversation,
}: {
  conversation: Extract<Conversation, { kind: 'private' | 'group' | 'saved' }>;
}) {
  const scroller = useStickToBottom(conversation.messages.length + conversation.id);
  const [unreadFrom] = useState(() =>
    conversation.unread
      ? conversation.messages[conversation.messages.length - conversation.unread]?.id
      : null,
  );
  const communityPreview = usePreview()?.active;
  const group = conversation.kind === 'group';
  return (
    <div
      className={styles.messages}
      ref={scroller}
      tabIndex={0}
      aria-label="Messages"
      role="region"
    >
      <p className={styles.day}>
        <span>{conversation.dayLabel}</span>
      </p>
      <ol className={styles.messageList}>
        {conversation.messages.map((message) => (
          <Fragment key={message.id}>
            {communityPreview && group && unreadFrom === message.id && (
              <li className={styles.day}>
                <span>Unread · sample</span>
              </li>
            )}
            <MessageBubble
              message={message}
              showSender={group}
              tools={
                communityPreview && group ? (
                  <div>
                    <CommunityTool
                      space={conversation}
                      panel="Reply"
                      text={plainText(message.blocks)}
                    >
                      Reply
                    </CommunityTool>
                    <CommunityTool
                      space={conversation}
                      panel="Forward"
                      text={plainText(message.blocks)}
                    >
                      Forward
                    </CommunityTool>
                  </div>
                ) : null
              }
            />
          </Fragment>
        ))}
      </ol>
    </div>
  );
}

/** On every conversation, so sample data is never mistaken for a real exchange. */
function SampleNote() {
  return (
    <p className={styles.sampleNote}>
      Sample conversation for the preview. These people and messages are not real, and nothing here
      is sent.
    </p>
  );
}

function senderName(id: string): string {
  return fixturePeople[id] ?? id;
}

export function MessageBubble({
  message,
  showSender,
  tools,
}: {
  message: Message;
  showSender: boolean;
  tools?: React.ReactNode;
}) {
  const mine = message.from === 'me';
  const name = mine ? 'You' : senderName(message.from);
  return (
    <li className={styles.message} data-mine={mine || undefined}>
      {mine ? null : message.from === 'assistant' ? (
        <Avatar name={name} icon="robot" size="small" tone="violet" />
      ) : (
        <Avatar name={name} size="small" />
      )}
      <div className={styles.bubbleColumn}>
        {showSender && !mine ? <p className={styles.sender}>{name}</p> : null}
        <div className={styles.bubble}>
          <p className={styles.visuallyHidden}>{`${name}, ${message.time}:`}</p>
          <Blocks blocks={message.blocks} />
          <p className={styles.meta} aria-hidden={message.local ? undefined : 'true'}>
            {message.local ? <span className={styles.localTag}>Not sent · preview</span> : null}
            <time>{message.time}</time>
            {mine && !message.local ? (
              <Icon name={message.read ? 'checks' : 'check'} className={styles.receipt} />
            ) : null}
          </p>
        </div>
        {tools}
      </div>
    </li>
  );
}

function Blocks({ blocks }: { blocks: TextBlock[] }) {
  return blocks.map((block, index) =>
    block.type === 'paragraph' ? (
      <p key={index} className={styles.text}>
        {block.text}
      </p>
    ) : (
      <ul key={index} className={styles.checklist}>
        {block.items.map((item) => (
          <li key={item}>
            <Icon name="check" />
            {item}
          </li>
        ))}
      </ul>
    ),
  );
}

export function ChannelFeed({ channel }: { channel: ChannelConversation }) {
  const communityPreview = usePreview()?.active;
  const { announce } = useChat();
  const scroller = useStickToBottom(channel.publications.length + channel.id);
  return (
    <div
      className={styles.messages}
      ref={scroller}
      tabIndex={0}
      aria-label="Publications"
      role="region"
    >
      <p className={styles.day}>
        <span>{channel.dayLabel}</span>
      </p>
      <ol className={styles.messageList}>
        {channel.publications.map((publication) => (
          <li key={publication.id} className={styles.publication}>
            <ConversationAvatar conversation={channel} size="small" />
            <article
              className={styles.post}
              aria-label={publication.title || `Publication at ${publication.time}`}
            >
              <p className={styles.postChannel}>{channel.name}</p>
              {publication.title ? <h3 className={styles.postTitle}>{publication.title}</h3> : null}
              <Blocks blocks={publication.blocks} />
              {publication.media ? (
                <figure className={styles.postMedia}>
                  <Image
                    src="/brand/welcome/wordmark.webp"
                    alt={publication.media.alt}
                    width={720}
                    height={100}
                    unoptimized
                  />
                </figure>
              ) : null}
              <div className={styles.postFooter}>
                {publication.reactions.length ? (
                  <div className={styles.reactions} role="group" aria-label="Reactions">
                    {publication.reactions.map((reaction) => (
                      <button
                        key={reaction.label}
                        type="button"
                        aria-label={`${reaction.label}, ${reaction.count}`}
                        onClick={() => announce(unavailable.reactions)}
                      >
                        <span aria-hidden="true">{reaction.emoji}</span> {reaction.count}
                      </button>
                    ))}
                  </div>
                ) : null}
                <p className={styles.postMeta}>
                  {publication.local ? (
                    <span className={styles.localTag}>Not published · preview</span>
                  ) : (
                    <span>
                      <Icon name="eye" />
                      {formatViews(publication.views)}
                      <span className={styles.visuallyHidden}> views</span>
                    </span>
                  )}
                  <time>{publication.time}</time>
                </p>
              </div>
              {communityPreview && (
                <div>
                  <CommunityTool
                    space={channel}
                    panel="Comments"
                    text={plainText(publication.blocks)}
                  >
                    Comments
                  </CommunityTool>
                  {canPublish(channel) && (
                    <CommunityTool
                      space={channel}
                      panel="Post options"
                      text={plainText(publication.blocks)}
                    >
                      Post options
                    </CommunityTool>
                  )}
                </div>
              )}
            </article>
          </li>
        ))}
      </ol>
    </div>
  );
}

export function AIConversation({ messages, dayLabel }: { messages: Message[]; dayLabel: string }) {
  const { announce } = useChat();
  const scroller = useStickToBottom(messages.length);

  async function copy(message: Message) {
    try {
      await navigator.clipboard.writeText(plainText(message.blocks));
      announce('Response copied.');
    } catch {
      announce('Copying isn’t allowed in this browser.');
    }
  }

  return (
    <div
      className={styles.messages}
      ref={scroller}
      tabIndex={0}
      aria-label="Messages"
      role="region"
    >
      <p className={styles.day}>
        <span>{dayLabel}</span>
      </p>
      <ol className={styles.messageList}>
        {messages.map((message) => (
          <MessageBubble
            key={message.id}
            message={message}
            showSender={false}
            tools={
              message.from === 'assistant' ? (
                <div className={styles.aiTools}>
                  <button type="button" onClick={() => void copy(message)}>
                    <Icon name="copy" />
                    Copy
                  </button>
                  <button type="button" onClick={() => announce(unavailable.aiRegenerate)}>
                    <Icon name="refresh" />
                    Regenerate
                  </button>
                </div>
              ) : undefined
            }
          />
        ))}
      </ol>
    </div>
  );
}

const emojis = ['👍', '😊', '😂', '🎉', '🚀', '👌', '🔥', '❤️'];

export function MessageComposer({
  conversation,
  onAttach,
}: {
  conversation: Conversation;
  onAttach?: ((text: string) => void) | undefined;
}) {
  const { announce, addLocalMessage, addLocalPublication, toggleSubscription } = useChat();
  const mode = composerMode(conversation);
  const [text, setText] = useState('');
  const [emojiOpen, setEmojiOpen] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const fieldId = useId();
  const emojiId = useId();

  if (mode.kind === 'subscription' && conversation.kind === 'channel')
    return (
      <div className={styles.subscription}>
        <Icon name="bell" />
        <p>Subscribe to get the latest updates from {conversation.name}.</p>
        <button
          type="button"
          aria-pressed={conversation.subscribed}
          onClick={() => {
            toggleSubscription(conversation.id);
            announce(unavailable.subscription);
          }}
        >
          {conversation.subscribed ? (
            <>
              <Icon name="check" />
              Subscribed
            </>
          ) : (
            'Subscribe'
          )}
        </button>
      </div>
    );
  if (mode.kind === 'subscription') return null;

  function send(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    const value = text.trim();
    if (!value) {
      field.current?.focus();
      return;
    }
    if (mode.kind === 'comment') {
      announce(unavailable.comment);
      return;
    }
    if (mode.kind === 'publish') {
      addLocalPublication(conversation.id, value);
      announce(unavailable.published);
    } else {
      addLocalMessage(conversation.id, value);
      announce(mode.kind === 'ai' ? unavailable.aiAnswer : unavailable.sent);
    }
    setText('');
    field.current?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      send();
    }
  }

  function insertEmoji(emoji: string) {
    const element = field.current;
    const start = element?.selectionStart ?? text.length;
    const end = element?.selectionEnd ?? text.length;
    setText(text.slice(0, start) + emoji + text.slice(end));
    setEmojiOpen(false);
    requestAnimationFrame(() => {
      element?.focus();
      element?.setSelectionRange(start + emoji.length, start + emoji.length);
    });
  }

  const label =
    mode.kind === 'publish'
      ? 'Publication'
      : mode.kind === 'comment'
        ? 'Comment'
        : mode.kind === 'ai'
          ? 'Message to Meduzellar AI'
          : 'Message';

  return (
    <form
      className={styles.composer}
      onSubmit={send}
      data-mode={mode.kind}
      // As in a private chat: on phones Send takes the microphone's place once there is text.
      data-ready={text.trim() ? true : undefined}
    >
      <button
        type="button"
        className={styles.composerTool}
        aria-label={mode.kind === 'ai' ? 'Attach a file' : 'Attach'}
        onClick={() => (onAttach ? onAttach(text) : announce(unavailable.attach))}
      >
        <Icon name="paperclip" />
      </button>
      <label htmlFor={fieldId} className={styles.visuallyHidden}>
        {label}
      </label>
      <textarea
        ref={field}
        id={fieldId}
        rows={1}
        value={text}
        placeholder={mode.placeholder}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onKeyDown}
        maxLength={4000}
        enterKeyHint="send"
      />
      {mode.kind === 'message' ? (
        <button
          type="button"
          className={styles.composerTool}
          data-optional=""
          aria-label="Translate with AI"
          onClick={() => announce(unavailable.translate)}
        >
          <Icon name="sparkle" />
        </button>
      ) : null}
      {mode.kind !== 'ai' ? (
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
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                setEmojiOpen(false);
                field.current?.focus();
              }
            }}
          >
            {emojis.map((emoji) => (
              <button key={emoji} type="button" onClick={() => insertEmoji(emoji)}>
                {emoji}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      {mode.kind === 'message' || mode.kind === 'ai' ? (
        <button
          type="button"
          className={styles.composerTool}
          aria-label={mode.kind === 'ai' ? 'Voice input' : 'Voice message'}
          data-hold
          onClick={() => announce(unavailable.voice)}
        >
          <Icon name="mic" />
        </button>
      ) : null}
      <button
        type="submit"
        className={styles.send}
        aria-label={
          mode.kind === 'publish' ? 'Publish' : mode.kind === 'comment' ? 'Comment' : 'Send'
        }
      >
        <Icon name="send" />
      </button>
    </form>
  );
}
