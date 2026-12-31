'use client';

import { useId, useState } from 'react';
import { Avatar } from '../avatar';
import { Icon } from '../icons';
import styles from '../chat.module.css';
import type { ConversationView, MessageView, PinView } from './api';
import { sizeText } from './files';
import { quoteText } from './message-list';
import { bulkLimits, useMessenger } from './messenger-state';
import { ConfirmDialog, Modal } from './modal';
import { durationText, quoteOf, receiptLabel, receiptOf, type Entry } from './thread';

/** What can be done with several messages at once; takes the composer's place. */
export function SelectionBar({
  entries,
  onCancel,
  onCopy,
  onForward,
  onDelete,
}: {
  entries: Entry[];
  onCancel: () => void;
  onCopy: () => void;
  onForward: () => void;
  onDelete: () => void;
}) {
  const visible = entries.filter((entry) => entry.state === 'VISIBLE');
  // A shared post is sent again from the post itself, where Feed decides whether it may be.
  const canForward =
    entries.length > 0 &&
    visible.length === entries.length &&
    entries.length <= bulkLimits.forward &&
    !entries.some((entry) => entry.kind === 'post');
  return (
    <div
      className={styles.selectionBar}
      role="toolbar"
      aria-label="Selected messages"
      data-testid="selection-bar"
    >
      <button type="button" className={styles.composerTool} aria-label="Cancel" onClick={onCancel}>
        <Icon name="close" />
      </button>
      <p role="status">
        {entries.length} selected
        {entries.length > 0 && !canForward ? (
          <small>
            {entries.length > bulkLimits.forward
              ? `Up to ${bulkLimits.forward} can be forwarded`
              : entries.some((entry) => entry.kind === 'post')
                ? 'Shared posts are sent from the post itself'
                : 'Deleted messages can’t be forwarded'}
          </small>
        ) : null}
      </p>
      <button type="button" disabled={!visible.some((entry) => entry.text)} onClick={onCopy}>
        <Icon name="copy" />
        <span>Copy</span>
      </button>
      <button type="button" disabled={!canForward} onClick={onForward}>
        <Icon name="forward" />
        <span>Forward</span>
      </button>
      <button type="button" data-danger disabled={!entries.length} onClick={onDelete}>
        <Icon name="trash" />
        <span>Delete</span>
      </button>
    </div>
  );
}

export function DeleteDialog({
  entries,
  scope,
  peerName,
  onDelete,
  onClose,
}: {
  entries: Entry[];
  /** `choose`: ask for whom, where both are possible. */
  scope: 'me' | 'everyone' | 'choose';
  peerName: string;
  onDelete: (scope: 'me' | 'everyone') => void;
  onClose: () => void;
}) {
  const one = entries.length === 1;
  const everyone = entries.every((entry) => entry.mine && entry.state === 'VISIBLE');
  const mine = { label: 'Delete for me', danger: true, run: () => onDelete('me') };
  const all = { label: 'Delete for everyone', danger: true, run: () => onDelete('everyone') };
  return (
    <ConfirmDialog
      title={one ? 'Delete message?' : `Delete ${entries.length} messages?`}
      text={
        scope === 'everyone'
          ? `It’s removed for you and ${peerName}, with its reactions. This can’t be undone.`
          : scope === 'choose' && everyone
            ? `For everyone removes ${one ? 'it' : 'them'} for ${peerName} too. This can’t be undone.`
            : `${one ? 'It disappears' : 'They disappear'} from your devices. ${peerName} still has ${one ? 'it' : 'them'}.`
      }
      actions={scope === 'everyone' ? [all] : scope === 'choose' && everyone ? [mine, all] : [mine]}
      onClose={onClose}
    />
  );
}

/** Chooses up to five private chats. Only chats the viewer can write in are offered. */
export function ForwardDialog({
  entries,
  onClose,
  onForwarded,
}: {
  entries: Entry[];
  onClose: () => void;
  onForwarded: () => void;
}) {
  const { conversations, forward } = useMessenger();
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const searchId = useId();
  const term = query.trim().toLocaleLowerCase();
  const open = conversations.filter((item) => item.canSend);
  const shown = open.filter((item) =>
    `${item.peer.displayName} @${item.peer.username}`.toLocaleLowerCase().includes(term),
  );
  const full = chosen.length >= bulkLimits.conversations;

  return (
    <Modal
      title={entries.length === 1 ? 'Forward message' : `Forward ${entries.length} messages`}
      onClose={onClose}
      testId="forward-dialog"
    >
      <p className={styles.dialogNote}>
        People see “Forwarded”, but not who wrote it or where it came from.
      </p>
      <label htmlFor={searchId} className={styles.visuallyHidden}>
        Search your chats
      </label>
      <div className={styles.sidebarSearch}>
        <Icon name="search" />
        <input
          id={searchId}
          type="search"
          placeholder="Search your chats"
          autoComplete="off"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      {shown.length ? (
        <ul className={styles.choices} aria-label="Chats">
          {shown.map((item) => {
            const checked = chosen.includes(item.id);
            return (
              <li key={item.id}>
                <label>
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={busy || (!checked && full)}
                    onChange={() =>
                      setChosen((list) =>
                        checked ? list.filter((id) => id !== item.id) : [...list, item.id],
                      )
                    }
                  />
                  <Avatar name={item.peer.displayName} />
                  <span className={styles.personText}>
                    <span className={styles.itemName}>{item.peer.displayName}</span>
                    <span className={styles.username}>@{item.peer.username}</span>
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className={styles.peopleState} role="status">
          {open.length ? 'No matches in your chats.' : 'You have no chats to forward to.'}
        </p>
      )}
      <div className={styles.dialogActions}>
        <p role="status" className={styles.dialogNote}>
          {full ? `Up to ${bulkLimits.conversations} chats at once.` : ''}
        </p>
        <button
          type="button"
          className={styles.primaryButton}
          disabled={!chosen.length || busy}
          onClick={() => {
            setBusy(true);
            void forward(entries, chosen).then((sent) => {
              setBusy(false);
              if (!sent) return;
              onForwarded();
              onClose();
            });
          }}
        >
          {busy ? 'Forwarding…' : 'Forward'}
        </button>
      </div>
    </Modal>
  );
}

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

/** Facts about one message. Delivered and seen come only from the other person's receipts. */
export function InfoDialog({
  entry,
  conversation,
  onClose,
}: {
  entry: Entry;
  conversation: ConversationView;
  onClose: () => void;
}) {
  const name = conversation.peer.displayName;
  const rows: Array<[string, string]> = [
    ['From', entry.mine ? 'You' : name],
    ['Sent', when(entry.createdAt)],
    ...(entry.editedAt ? [['Edited', when(entry.editedAt)] as [string, string]] : []),
    ...(entry.mine
      ? [['Status', receiptLabel[receiptOf(entry, conversation)]] as [string, string]]
      : []),
    ...entry.attachments.map((item): [string, string] => [
      item.name,
      `${sizeText(item.size)}${item.width && item.height ? `, ${item.width} × ${item.height}` : ''}${
        item.durationMs ? `, ${durationText(item.durationMs)}` : ''
      }`,
    ]),
    ...(entry.forwardHops ? [['Forwarded', 'Yes'] as [string, string]] : []),
    ...entry.reactions.flatMap((reaction) =>
      reaction.accountIds.map((accountId): [string, string] => [
        reaction.emoji,
        accountId === conversation.peer.accountId ? name : 'You',
      ]),
    ),
  ];
  return (
    <Modal title="Message info" onClose={onClose} testId="info-dialog">
      <dl className={styles.facts}>
        {rows.map(([label, value], index) => (
          <div key={index}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </Modal>
  );
}

/** The pinned messages under the header: each press shows the next one in the history. */
export function PinnedBar({
  pins,
  onOpen,
  onAll,
}: {
  pins: PinView[];
  onOpen: (message: MessageView) => void;
  onAll: () => void;
}) {
  const [at, setAt] = useState(0);
  const index = Math.min(at, pins.length - 1);
  const pin = pins[index]!;
  return (
    <div className={styles.pinnedBar} data-testid="pinned-bar">
      <Icon name="pin" />
      <button
        type="button"
        className={styles.pinnedText}
        onClick={() => {
          onOpen(pin.message);
          setAt((index + 1) % pins.length);
        }}
      >
        <span className={styles.quoteAuthor}>
          Pinned message{pins.length > 1 ? ` ${index + 1} of ${pins.length}` : ''}
        </span>
        <span className={styles.quoteText}>{quoteText(quoteOf(pin.message))}</span>
      </button>
      <button type="button" className={styles.pinnedAll} onClick={onAll}>
        View all
      </button>
    </div>
  );
}

export function PinsDialog({
  pins,
  peerName,
  onOpen,
  onUnpin,
  onClose,
}: {
  pins: PinView[];
  peerName: string;
  onOpen: (message: MessageView) => void;
  onUnpin: (message: MessageView) => void;
  onClose: () => void;
}) {
  return (
    <Modal title="Pinned messages" onClose={onClose} testId="pins-dialog">
      {pins.length ? (
        <ul className={styles.pinsList}>
          {pins.map((pin) => (
            <li key={pin.message.id}>
              <button
                type="button"
                className={styles.pinnedText}
                onClick={() => onOpen(pin.message)}
              >
                <span className={styles.quoteAuthor}>
                  {pin.message.mine ? 'You' : peerName}
                  <time dateTime={pin.message.createdAt}>{when(pin.message.createdAt)}</time>
                </span>
                <span className={styles.quoteText}>{quoteText(quoteOf(pin.message))}</span>
                <small>Pinned by {pin.pinnedByMe ? 'you' : peerName}</small>
              </button>
              <button
                type="button"
                className={styles.composerTool}
                aria-label="Unpin"
                title="Unpin"
                onClick={() => onUnpin(pin.message)}
              >
                <Icon name="close" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className={styles.dialogNote}>Nothing is pinned in this chat.</p>
      )}
    </Modal>
  );
}
