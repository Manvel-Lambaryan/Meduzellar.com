'use client';

import { memo, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { Avatar } from '../avatar';
import { EmptyState } from '../empty-state';
import { Icon } from '../icons';
import { SharedPostCard } from '../../(app)/network/_sharing/shared-post-card';
import styles from '../chat.module.css';
import { attachmentUrl, voiceUrl, type ConversationView, type ReplyView } from './api';
import { EmojiPicker, quickReactions } from './emoji-picker';
import { attachmentsLabel, fileIcon } from './files';
import { FloatingMenu, MenuItem, useContextMenu, type MenuAnchor } from './floating-menu';
import { Highlight } from './highlight';
import { download, downloadUrl, MessageMedia, PendingMedia } from './media';
import { useMessenger } from './messenger-state';
import {
  callLabel,
  firstUnread,
  isMissedCall,
  receiptLabel,
  receiptOf,
  timeOf,
  type Entry,
  type Receipt,
} from './thread';
import { VoicePlayer } from './voice';

/** What a message can ask its conversation to do. The object never changes identity. */
export type MessageActions = {
  reply(entry: Entry): void;
  edit(entry: Entry): void;
  copy(entry: Entry): void;
  react(entry: Entry, emoji: string | null): void;
  pin(entry: Entry, pinned: boolean): void;
  forward(entry: Entry): void;
  select(entry: Entry): void;
  remove(entry: Entry, scope: 'me' | 'everyone'): void;
  report(entry: Entry): void;
  info(entry: Entry): void;
  retry(entry: Entry): void;
  discard(entry: Entry): void;
  open(reply: ReplyView): void;
  view(entry: Entry, attachmentId: string): void;
};

/** Calls are records: nothing can be done with them except removing them from one's own view. */
export const isSelectable = (entry: Entry) => entry.status === 'stored' && entry.kind !== 'call';

function dayOf(iso: string): string {
  const date = new Date(iso);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return 'Today';
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}

/** One line for a message someone answered or pinned. */
export function quoteText(
  quote: Pick<ReplyView, 'state' | 'kind' | 'excerpt' | 'attachment'>,
): string {
  if (quote.state === 'DELETED') return 'Deleted message';
  if (quote.state === 'UNAVAILABLE') return 'Message not available';
  if (quote.kind === 'voice') return 'Voice message';
  if (quote.kind === 'call') return 'Voice call';
  if (quote.kind === 'post') return quote.excerpt?.replace(/\s+/g, ' ') || 'Shared post';
  const text = (quote.excerpt ?? '').replace(/\s+/g, ' ');
  return text || (quote.attachment ? attachmentsLabel([quote.attachment]) : '');
}

const bottomRange = 120;

/**
 * The messages. Stays at the end while the reader is there; otherwise the message being read
 * keeps its place whatever is added, removed or resized around it.
 */
export function LiveMessages({
  conversation,
  entries,
  actions,
  selected,
  highlight,
}: {
  conversation: ConversationView;
  entries: Entry[];
  actions: MessageActions;
  /** Ids being selected, or null outside selection. */
  selected: ReadonlySet<string> | null;
  highlight: string;
}) {
  const { threads, pins, jump, jumpDone, loadOlder, loadNewer, toLatest, seen } = useMessenger();
  const id = conversation.id;
  const thread = threads[id];
  const scroller = useRef<HTMLDivElement>(null);
  const nearBottom = useRef(true);
  const opened = useRef(false);
  /** The topmost visible message and how far it is from the top edge. */
  const anchor = useRef<{ id: string; offset: number } | null>(null);
  const [atBottom, setAtBottom] = useState(true);
  const [flash, setFlash] = useState<string | null>(null);
  const last = entries.at(-1);
  const hasNewer = thread?.hasNewer ?? false;
  const openedAt = thread?.openedAt ?? null;
  const unread = openedAt === null ? null : firstUnread(entries, openedAt);
  const pinnedIds = new Set(pins[id]?.map((item) => item.message.id));

  /** Remembers where the reader is, and reports what is on screen as seen. */
  function look() {
    const element = scroller.current;
    if (!element) return;
    const bottom = element.scrollHeight - element.scrollTop - element.clientHeight < bottomRange;
    nearBottom.current = bottom && !hasNewer;
    setAtBottom(nearBottom.current);
    const edge = element.getBoundingClientRect();
    const rows = element.querySelectorAll<HTMLElement>('[data-entry]');
    // Rows are in order, so the first visible one is found by halving.
    let low = 0;
    let high = rows.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (rows[middle]!.getBoundingClientRect().bottom <= edge.top + 1) low = middle + 1;
      else high = middle;
    }
    const top = rows[low];
    anchor.current = top
      ? { id: top.dataset.entry!, offset: top.getBoundingClientRect().top - edge.top }
      : null;
    let newest = 0;
    for (let index = low; index < rows.length; index++) {
      const row = rows[index]!;
      if (row.getBoundingClientRect().top > edge.bottom - 24) break;
      newest = Math.max(newest, Number(row.dataset.sequence ?? 0));
    }
    if (newest) seen(id, newest);
  }

  const lastPending = last?.mine && last.status !== 'stored' ? last.id : null;
  const sentNow = useRef<string | null>(null);
  const goingToLatest = useRef(false);

  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    // A jump places the view itself (below); the end of its window was never on screen.
    if (
      jump?.conversationId === id &&
      element.querySelector(`[data-entry="${CSS.escape(jump.messageId)}"]`)
    ) {
      opened.current = true;
      return;
    }
    if (goingToLatest.current && !hasNewer) {
      goingToLatest.current = false;
      element.scrollTop = element.scrollHeight;
    } else if (!opened.current) {
      opened.current = true;
      const divider = element.querySelector<HTMLElement>('[data-unread-divider]');
      if (divider) {
        // The last read line stays in sight above the new ones.
        element.scrollTop +=
          divider.getBoundingClientRect().top - element.getBoundingClientRect().top - 96;
      } else element.scrollTop = element.scrollHeight;
    } else if (lastPending && lastPending !== sentNow.current) {
      sentNow.current = lastPending;
      element.scrollTop = element.scrollHeight;
    } else if (nearBottom.current) element.scrollTop = element.scrollHeight;
    else if (anchor.current) {
      const row = element.querySelector<HTMLElement>(
        `[data-entry="${CSS.escape(anchor.current.id)}"]`,
      );
      if (row)
        element.scrollTop +=
          row.getBoundingClientRect().top -
          element.getBoundingClientRect().top -
          anchor.current.offset;
    }
    look();
  });

  // The keyboard, a pinned bar or a rotated phone changes the height: stay at the end.
  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      if (nearBottom.current) element.scrollTop = element.scrollHeight;
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [entries.length === 0]);

  useLayoutEffect(() => {
    if (!jump || jump.conversationId !== id || thread?.status !== 'ready') return;
    const element = scroller.current;
    const row = element?.querySelector<HTMLElement>(`[data-entry="${CSS.escape(jump.messageId)}"]`);
    if (!element || !row) return;
    nearBottom.current = false;
    const box = row.getBoundingClientRect();
    const frame = element.getBoundingClientRect();
    element.scrollTop += box.top - frame.top - Math.max(16, (frame.height - box.height) / 2);
    look();
    setFlash(jump.messageId);
    row.focus({ preventScroll: true });
    jumpDone();
  });

  useEffect(() => {
    if (!flash) return;
    const timer = window.setTimeout(() => setFlash(null), 2000);
    return () => window.clearTimeout(timer);
  }, [flash]);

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
    <div className={styles.messagesFrame}>
      <div
        className={styles.messages}
        data-anchored
        ref={scroller}
        tabIndex={0}
        aria-label="Messages"
        role="region"
        onScroll={(event) => {
          const element = event.currentTarget;
          look();
          if (element.scrollTop < 240 && element.scrollHeight > element.clientHeight) loadOlder(id);
          if (hasNewer && element.scrollHeight - element.scrollTop - element.clientHeight < 240)
            loadNewer(id);
        }}
      >
        {thread?.hasMore ? (
          <p className={styles.day}>
            <button
              type="button"
              className={styles.loadOlder}
              onClick={() => loadOlder(id)}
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
                key={entry.clientMessageId ?? entry.id}
                entry={entry}
                peerId={conversation.peer.accountId}
                peerName={conversation.peer.displayName}
                receipt={
                  entry.mine && entry.kind !== 'call' ? receiptOf(entry, conversation) : null
                }
                day={separator ? label : null}
                divider={unread?.id === entry.id}
                canSend={conversation.canSend}
                pinned={pinnedIds.has(entry.id)}
                selecting={selected !== null}
                selected={selected?.has(entry.id) ?? false}
                flash={flash === entry.id}
                highlight={highlight}
                actions={actions}
              />
            );
          })}
        </ol>
        {hasNewer ? (
          <p className={styles.day}>
            <button
              type="button"
              className={styles.loadOlder}
              onClick={() => loadNewer(id)}
              disabled={thread?.loadingNewer}
            >
              {thread?.loadingNewer ? 'Loading…' : 'Show later messages'}
            </button>
          </p>
        ) : null}
      </div>
      {atBottom && !hasNewer ? null : (
        <JumpToLatest
          unread={conversation.unread}
          onClick={() => {
            nearBottom.current = true;
            if (hasNewer) {
              goingToLatest.current = true;
              void toLatest(id);
            } else if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
            scroller.current?.focus({ preventScroll: true });
          }}
        />
      )}
    </div>
  );
}

function JumpToLatest({ unread, onClick }: { unread: number; onClick: () => void }) {
  return (
    <button
      type="button"
      className={styles.toLatest}
      aria-label={unread ? `Newest messages, ${unread} unread` : 'Newest messages'}
      data-testid="to-latest"
      onClick={onClick}
    >
      <Icon name="arrowDown" />
      {unread ? (
        <span className={styles.unread} aria-hidden="true">
          {unread}
        </span>
      ) : null}
    </button>
  );
}

type BubbleProps = {
  entry: Entry;
  peerId: string;
  peerName: string;
  receipt: Receipt | null;
  day: string | null;
  divider: boolean;
  canSend: boolean;
  pinned: boolean;
  selecting: boolean;
  selected: boolean;
  flash: boolean;
  highlight: string;
  actions: MessageActions;
};

/** Rendered again only when this message changes: a long history stays quick. */
const LiveBubble = memo(function LiveBubble(props: BubbleProps) {
  const { entry, peerId, peerName, receipt, day, divider, highlight, actions } = props;
  const { selecting, selected } = props;
  const mine = entry.mine;
  const name = mine ? 'You' : peerName;
  const deleted = entry.state === 'DELETED';
  const callRecord = !deleted && entry.kind === 'call' ? entry.call : null;
  const time = timeOf(entry.createdAt);
  const [menu, setMenu] = useState<MenuAnchor | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const hasMenu = entry.status === 'stored' && !callRecord && !selecting;
  const press = useContextMenu((at) => {
    if (hasMenu) setMenu(at);
  });
  const selectable = selecting && isSelectable(entry);

  return (
    <>
      {day ? (
        <li className={styles.day} aria-hidden="true">
          <span>{day}</span>
        </li>
      ) : null}
      {divider ? (
        <li className={styles.unreadDivider} data-unread-divider data-testid="unread-divider">
          <span>New messages</span>
        </li>
      ) : null}
      <li
        className={styles.message}
        data-mine={mine || undefined}
        data-status={entry.status}
        data-entry={entry.id}
        data-sequence={entry.status === 'stored' ? entry.sequence : undefined}
        data-flash={props.flash || undefined}
        data-selected={selected || undefined}
        data-selecting={selectable || undefined}
        data-testid="message"
        tabIndex={-1}
        onClick={selectable ? () => actions.select(entry) : undefined}
      >
        {selectable ? (
          <input
            type="checkbox"
            className={styles.selectBox}
            checked={selected}
            aria-label={`Select message from ${name}, ${time}`}
            onClick={(event) => event.stopPropagation()}
            onChange={() => actions.select(entry)}
          />
        ) : null}
        {mine ? null : <Avatar name={name} size="small" />}
        <div className={styles.bubbleColumn}>
          <div
            className={styles.bubble}
            data-deleted={deleted || undefined}
            data-kind={deleted ? undefined : entry.kind}
            data-pressing={(hasMenu && press.pressing) || undefined}
            {...(hasMenu ? press.handlers : {})}
          >
            <p className={styles.visuallyHidden}>{`${name}, ${time}:`}</p>
            {entry.forwardHops > 0 && !deleted ? (
              <p className={styles.forwarded}>
                <Icon name="forward" />
                {entry.forwardHops >= 5 ? 'Forwarded many times' : 'Forwarded'}
              </p>
            ) : null}
            {entry.reply && !deleted ? (
              <Quote
                reply={entry.reply}
                peerId={peerId}
                peerName={peerName}
                disabled={selecting}
                onOpen={actions.open}
              />
            ) : null}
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
            ) : !deleted && entry.kind === 'post' && entry.post ? (
              <div className={styles.mediaBody} inert={selecting}>
                <SharedPostCard postId={entry.post.id} />
                {entry.text ? (
                  <p className={styles.text}>
                    <Highlight text={entry.text} query={highlight} />
                  </p>
                ) : null}
              </div>
            ) : !deleted && entry.kind === 'media' ? (
              // While selecting, a press anywhere on the message selects it.
              <div className={styles.mediaBody} inert={selecting}>
                {entry.status === 'stored' ? (
                  <MessageMedia
                    entry={entry}
                    name={name}
                    onView={(attachmentId) => actions.view(entry, attachmentId)}
                  />
                ) : (
                  <PendingMedia entry={entry} onCancel={() => actions.discard(entry)} />
                )}
                {entry.text ? (
                  <p className={styles.text} data-testid="caption">
                    <Highlight text={entry.text} query={highlight} />
                  </p>
                ) : null}
              </div>
            ) : (
              <p className={styles.text}>
                {deleted ? (
                  'This message was deleted.'
                ) : (
                  <Highlight text={entry.text ?? ''} query={highlight} />
                )}
              </p>
            )}
            <p className={styles.meta}>
              {props.pinned ? (
                <span className={styles.pinnedMark}>
                  <Icon name="pin" />
                  <span className={styles.visuallyHidden}>Pinned</span>
                </span>
              ) : null}
              {entry.editedAt && !deleted ? <span>edited</span> : null}
              <time dateTime={entry.createdAt}>{time}</time>
              {receipt ? (
                <span
                  className={styles.receiptState}
                  data-receipt={receipt}
                  title={receiptLabel[receipt]}
                >
                  <Icon
                    name={
                      receipt === 'delivered' || receipt === 'seen'
                        ? 'checks'
                        : receipt === 'retrying'
                          ? 'refresh'
                          : 'check'
                    }
                    className={styles.receipt}
                  />
                  <span className={styles.visuallyHidden}>{receiptLabel[receipt]}</span>
                  <span aria-hidden="true" className={styles.receiptText}>
                    {receipt === 'failed'
                      ? 'Not sent'
                      : receipt === 'retrying'
                        ? 'Trying again'
                        : ''}
                  </span>
                </span>
              ) : null}
            </p>
          </div>
          {entry.reactions.length ? (
            <Reactions
              entry={entry}
              peerName={peerName}
              canReact={props.canSend}
              actions={actions}
            />
          ) : null}
          {entry.status === 'failed' ? (
            <div className={styles.failedTools}>
              <button type="button" onClick={() => actions.retry(entry)}>
                <Icon name="refresh" />
                Retry
              </button>
              <button type="button" onClick={() => actions.discard(entry)}>
                Discard
              </button>
            </div>
          ) : null}
        </div>
        {hasMenu ? (
          <div className={styles.messageMenu}>
            <button
              ref={button}
              type="button"
              className={styles.messageMenuButton}
              aria-label="Message options"
              aria-haspopup="true"
              aria-expanded={menu !== null}
              onClick={() => setMenu(menu ? null : button.current)}
            >
              <Icon name="more" />
            </button>
            {menu ? (
              <MessageMenu
                entry={entry}
                anchor={menu}
                canSend={props.canSend}
                pinned={props.pinned}
                actions={actions}
                onClose={() => setMenu(null)}
              />
            ) : null}
          </div>
        ) : null}
      </li>
    </>
  );
});

function Quote({
  reply,
  peerId,
  peerName,
  disabled,
  onOpen,
}: {
  reply: ReplyView;
  peerId: string;
  peerName: string;
  disabled: boolean;
  onOpen: (reply: ReplyView) => void;
}) {
  const author =
    reply.senderAccountId === null ? null : reply.senderAccountId === peerId ? peerName : 'You';
  const content = (
    <>
      {author ? <span className={styles.quoteAuthor}>{author}</span> : null}
      <span className={styles.quoteText}>
        {reply.attachment ? (
          reply.attachment.thumbnail ? (
            <img
              className={styles.quotePicture}
              src={attachmentUrl(reply.messageId, reply.attachment.id, 'thumbnail')}
              alt=""
              loading="lazy"
              decoding="async"
            />
          ) : (
            <Icon name={fileIcon(reply.attachment.name)} />
          )
        ) : null}
        {quoteText(reply)}
      </span>
    </>
  );
  // Nothing to go to when the viewer removed the original for themselves.
  return reply.state === 'UNAVAILABLE' || disabled ? (
    <div className={styles.quote} data-testid="quote">
      {content}
    </div>
  ) : (
    <button
      type="button"
      className={styles.quote}
      data-testid="quote"
      title="Show the original message"
      onClick={() => onOpen(reply)}
    >
      <span className={styles.visuallyHidden}>In reply to </span>
      {content}
    </button>
  );
}

function Reactions({
  entry,
  peerName,
  canReact,
  actions,
}: {
  entry: Entry;
  peerName: string;
  canReact: boolean;
  actions: MessageActions;
}) {
  return (
    <div className={styles.messageReactions} role="group" aria-label="Reactions">
      {entry.reactions.map((reaction) => {
        const others = reaction.accountIds.length - (reaction.mine ? 1 : 0);
        const names = [reaction.mine ? 'You' : null, others ? peerName : null]
          .filter(Boolean)
          .join(' and ');
        return (
          <button
            key={reaction.emoji}
            type="button"
            aria-pressed={reaction.mine}
            aria-label={`${reaction.emoji} ${reaction.accountIds.length}, ${names}`}
            title={names}
            aria-disabled={!canReact && !reaction.mine ? true : undefined}
            data-testid="reaction"
            onClick={(event) => {
              event.stopPropagation();
              if (reaction.mine) actions.react(entry, null);
              else if (canReact) actions.react(entry, reaction.emoji);
            }}
          >
            <span aria-hidden="true">{reaction.emoji}</span>
            <span aria-hidden="true">{reaction.accountIds.length}</span>
          </button>
        );
      })}
    </div>
  );
}

function MessageMenu({
  entry,
  anchor,
  canSend,
  pinned,
  actions,
  onClose,
}: {
  entry: Entry;
  anchor: MenuAnchor;
  canSend: boolean;
  pinned: boolean;
  actions: MessageActions;
  onClose: () => void;
}) {
  const [picking, setPicking] = useState(false);
  const picker = useRef<HTMLDivElement>(null);
  const deleted = entry.state === 'DELETED';
  const text = !deleted && entry.text !== null && entry.text !== '';
  const media = !deleted && entry.kind === 'media';
  const file = deleted ? null : downloadUrl(entry);
  const own = entry.reactions.find((reaction) => reaction.mine)?.emoji ?? null;

  useEffect(() => {
    if (picking) picker.current?.querySelector('input')?.focus();
  }, [picking]);

  const choose = (action: () => void) => () => {
    onClose();
    action();
  };
  const react = (emoji: string) =>
    choose(() => actions.react(entry, emoji === own ? null : emoji))();

  return (
    <FloatingMenu anchor={anchor} label="Message options" onClose={onClose}>
      {picking ? (
        <div ref={picker}>
          <EmojiPicker onPick={react} />
        </div>
      ) : (
        <>
          {!deleted && canSend ? (
            <div className={styles.quickReactions} role="group" aria-label="React">
              {quickReactions.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  aria-pressed={emoji === own}
                  aria-label={emoji === own ? `Remove ${emoji}` : `React with ${emoji}`}
                  onClick={() => react(emoji)}
                >
                  {emoji}
                </button>
              ))}
              <button type="button" aria-label="More emoji" onClick={() => setPicking(true)}>
                <Icon name="plus" />
              </button>
            </div>
          ) : null}
          {!deleted && canSend ? (
            <MenuItem icon="reply" onClick={choose(() => actions.reply(entry))}>
              Reply
            </MenuItem>
          ) : null}
          {entry.mine && (text || media) && canSend ? (
            <MenuItem icon="edit" onClick={choose(() => actions.edit(entry))}>
              {media ? (text ? 'Edit caption' : 'Add caption') : 'Edit'}
            </MenuItem>
          ) : null}
          {text ? (
            <MenuItem icon="copy" onClick={choose(() => actions.copy(entry))}>
              {media ? 'Copy caption' : 'Copy'}
            </MenuItem>
          ) : null}
          {!deleted && entry.kind !== 'post' ? (
            <MenuItem icon="forward" onClick={choose(() => actions.forward(entry))}>
              Forward
            </MenuItem>
          ) : null}
          {file ? (
            <MenuItem icon="download" onClick={choose(() => download(file))}>
              Download
            </MenuItem>
          ) : null}
          {!deleted && (canSend || pinned) ? (
            <MenuItem icon="pin" onClick={choose(() => actions.pin(entry, !pinned))}>
              {pinned ? 'Unpin' : 'Pin'}
            </MenuItem>
          ) : null}
          <MenuItem icon="select" onClick={choose(() => actions.select(entry))}>
            Select
          </MenuItem>
          {!deleted ? (
            <MenuItem icon="info" onClick={choose(() => actions.info(entry))}>
              Info
            </MenuItem>
          ) : null}
          {!entry.mine && !deleted ? (
            <MenuItem icon="flag" onClick={choose(() => actions.report(entry))}>
              Report
            </MenuItem>
          ) : null}
          <MenuItem icon="trash" danger onClick={choose(() => actions.remove(entry, 'me'))}>
            Delete for me
          </MenuItem>
          {entry.mine && !deleted ? (
            <MenuItem icon="trash" danger onClick={choose(() => actions.remove(entry, 'everyone'))}>
              Delete for everyone
            </MenuItem>
          ) : null}
        </>
      )}
    </FloatingMenu>
  );
}

/** Keeps the newest handlers behind one object, so memoized messages never go stale. */
export function useStableActions(actions: MessageActions): MessageActions {
  const latest: RefObject<MessageActions> = useRef(actions);
  useLayoutEffect(() => {
    latest.current = actions;
  });
  const [stable] = useState<MessageActions>(() => ({
    reply: (entry) => latest.current.reply(entry),
    edit: (entry) => latest.current.edit(entry),
    copy: (entry) => latest.current.copy(entry),
    react: (entry, emoji) => latest.current.react(entry, emoji),
    pin: (entry, pinned) => latest.current.pin(entry, pinned),
    forward: (entry) => latest.current.forward(entry),
    select: (entry) => latest.current.select(entry),
    remove: (entry, scope) => latest.current.remove(entry, scope),
    report: (entry) => latest.current.report(entry),
    info: (entry) => latest.current.info(entry),
    retry: (entry) => latest.current.retry(entry),
    discard: (entry) => latest.current.discard(entry),
    open: (reply) => latest.current.open(reply),
    view: (entry, attachmentId) => latest.current.view(entry, attachmentId),
  }));
  return stable;
}
