'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import styles from '../chat.module.css';
import type { ConversationView, Preferences } from './api';
import { FloatingMenu, MenuItem, type MenuAnchor } from './floating-menu';
import { useMessenger } from './messenger-state';
import { ConfirmDialog, Modal } from './modal';

type Question = 'clear' | 'block' | 'restrict' | 'report' | 'privacy';

/**
 * What a person can do with one private chat: the header's More options and the chat list's
 * right click or long press open the same menu. Dialogs outlive the menu, so this component
 * stays mounted and the menu inside comes and goes.
 */
export function ConversationMenu({
  conversation,
  anchor,
  onClose,
  selected,
  onSearch,
  onGallery,
  organization,
  only,
}: {
  conversation: ConversationView;
  /** Null while the menu is closed. */
  anchor: MenuAnchor | null;
  onClose: () => void;
  /** This chat is the one on screen. */
  selected: boolean;
  onSearch?: () => void;
  onGallery?: () => void;
  organization?: React.ReactNode;
  /** Just the mute choices, or just blocking and reporting. */
  only?: 'mute' | 'safety' | undefined;
}) {
  const router = useRouter();
  const { setPreferences, clearHistory, setBlocked, setRestricted } = useMessenger();
  const [muting, setMuting] = useState(false);
  const [question, setQuestion] = useState<Question | null>(null);
  const name = conversation.peer.displayName;
  const isUnread = conversation.unread > 0 || conversation.markedUnread;

  function close() {
    setMuting(false);
    onClose();
  }
  const choose = (action: () => void) => () => {
    close();
    action();
  };
  const prefer = (change: Preferences) =>
    choose(() => void setPreferences(conversation.id, change));
  const block = (
    <MenuItem
      icon="close"
      danger={!conversation.blockedByMe}
      onClick={choose(() =>
        conversation.blockedByMe ? void setBlocked(conversation, false) : setQuestion('block'),
      )}
    >
      {conversation.blockedByMe ? `Unblock ${name}` : `Block ${name}`}
    </MenuItem>
  );
  const restrict = (
    <MenuItem
      icon="shield"
      onClick={choose(() =>
        conversation.restrictedByMe
          ? void setRestricted(conversation, false)
          : setQuestion('restrict'),
      )}
    >
      {conversation.restrictedByMe ? 'Remove restriction' : 'Restrict messages'}
    </MenuItem>
  );
  const reportItem = (
    <MenuItem icon="flag" danger onClick={choose(() => setQuestion('report'))}>
      Report {name}
    </MenuItem>
  );

  return (
    <>
      {anchor ? (
        <FloatingMenu anchor={anchor} label={`Options for ${name}`} onClose={close}>
          {muting || only === 'mute' ? (
            <>
              <p className={styles.popoverTitle}>Mute {name}</p>
              <MenuItem icon="bellOff" onClick={prefer({ mute: '8h' })}>
                For 8 hours
              </MenuItem>
              <MenuItem icon="bellOff" onClick={prefer({ mute: '1w' })}>
                For a week
              </MenuItem>
              <MenuItem icon="bellOff" onClick={prefer({ mute: 'always' })}>
                Until I turn it back on
              </MenuItem>
            </>
          ) : only === 'safety' ? (
            <>
              {restrict}
              {block}
              {reportItem}
            </>
          ) : (
            <>
              {onSearch ? (
                <MenuItem icon="search" onClick={choose(onSearch)}>
                  Search messages
                </MenuItem>
              ) : null}
              {onGallery ? (
                <MenuItem icon="image" onClick={choose(onGallery)}>
                  Photos, videos and files
                </MenuItem>
              ) : null}
              <MenuItem icon="pin" onClick={prefer({ pinned: !conversation.pinnedAt })}>
                {conversation.pinnedAt ? 'Unpin chat' : 'Pin chat'}
              </MenuItem>
              {conversation.muted ? (
                <MenuItem icon="bell" onClick={prefer({ mute: 'off' })}>
                  Unmute
                </MenuItem>
              ) : (
                <MenuItem icon="bellOff" onClick={() => setMuting(true)}>
                  Mute
                </MenuItem>
              )}
              {isUnread && !selected ? (
                <MarkRead conversation={conversation} onDone={close} />
              ) : (
                <MenuItem
                  icon="unread"
                  onClick={choose(() => {
                    const path = window.location.href;
                    void setPreferences(conversation.id, { markedUnread: true }).then((saved) => {
                      if (saved && selected && window.location.href === path) router.push('/chat');
                    });
                  })}
                >
                  Mark as unread
                </MenuItem>
              )}
              <MenuItem icon="archive" onClick={prefer({ archived: !conversation.archived })}>
                {conversation.archived ? 'Move out of archive' : 'Archive'}
              </MenuItem>
              {organization}
              <MenuItem icon="shield" onClick={choose(() => setQuestion('privacy'))}>
                Privacy settings
              </MenuItem>
              <MenuItem icon="eraser" danger onClick={choose(() => setQuestion('clear'))}>
                Clear history
              </MenuItem>
              {restrict}
              {block}
              {reportItem}
            </>
          )}
        </FloatingMenu>
      ) : null}
      {question === 'clear' ? (
        <ConfirmDialog
          title="Clear history?"
          text={`All messages in this chat disappear for you, on all your devices. ${name} still has them. This can’t be undone.`}
          actions={[
            { label: 'Clear for me', danger: true, run: () => void clearHistory(conversation.id) },
          ]}
          onClose={() => setQuestion(null)}
        />
      ) : question === 'block' ? (
        <ConfirmDialog
          title={`Block ${name}?`}
          text="Neither of you will be able to message or call the other. They aren’t told."
          actions={[
            { label: 'Block', danger: true, run: () => void setBlocked(conversation, true) },
          ]}
          onClose={() => setQuestion(null)}
        />
      ) : question === 'restrict' ? (
        <ConfirmDialog
          title={`Restrict messages with ${name}?`}
          text="Neither of you will be able to message, call or react to the other here. Nothing else changes."
          actions={[{ label: 'Restrict', run: () => void setRestricted(conversation, true) }]}
          onClose={() => setQuestion(null)}
        />
      ) : question === 'report' ? (
        <ReportDialog conversation={conversation} onClose={() => setQuestion(null)} />
      ) : question === 'privacy' ? (
        <PrivacyDialog onClose={() => setQuestion(null)} />
      ) : null}
    </>
  );
}

function MarkRead({
  conversation,
  onDone,
}: {
  conversation: ConversationView;
  onDone: () => void;
}) {
  const { markRead } = useMessenger();
  return (
    <MenuItem
      icon="checks"
      onClick={() => {
        onDone();
        void markRead(conversation.id);
      }}
    >
      Mark as read
    </MenuItem>
  );
}

const reasons = [
  ['spam', 'Spam'],
  ['harassment', 'Harassment'],
  ['other', 'Something else'],
] as const;

/** Reports a person, or one message of theirs. Only the reason and ids are sent, no text. */
export function ReportDialog({
  conversation,
  messageId,
  onClose,
}: {
  conversation: ConversationView;
  messageId?: string;
  onClose: () => void;
}) {
  const { report } = useMessenger();
  const name = conversation.peer.displayName;
  return (
    <Modal title={messageId ? 'Report message' : `Report ${name}`} onClose={onClose}>
      <p className={styles.dialogNote}>
        Why are you reporting {messageId ? 'this message' : name}? They aren’t told.
      </p>
      <div className={styles.dialogChoices}>
        {reasons.map(([reason, label]) => (
          <button
            key={reason}
            type="button"
            className={styles.secondaryButton}
            onClick={() => {
              onClose();
              void report(conversation.id, reason, messageId);
            }}
          >
            {label}
          </button>
        ))}
      </div>
    </Modal>
  );
}

const settings = [
  ['showOnline', 'Show when I’m online', 'People you chat with see the green dot.'],
  ['showLastSeen', 'Show when I was last here', 'Off also forgets the stored time.'],
  ['showTyping', 'Show when I’m typing', ''],
  ['readReceipts', 'Send read receipts', 'Off: people see “Delivered”, not “Seen”.'],
  ['discoverable', 'Let people find me', 'By name or username in search.'],
] as const;

/** Who may see what about the viewer, in every private chat (MA-DEC-037). */
export function PrivacyDialog({ onClose }: { onClose: () => void }) {
  const { profile, saveSettings } = useMessenger();
  const [saving, setSaving] = useState<string | null>(null);
  if (!profile) return null;
  return (
    <Modal title="Privacy settings" onClose={onClose} testId="privacy-dialog">
      <ul className={styles.settings}>
        {settings.map(([key, label, hint]) => (
          <li key={key}>
            <label>
              <span>
                {label}
                {hint ? <small>{hint}</small> : null}
              </span>
              <input
                type="checkbox"
                role="switch"
                checked={profile[key]}
                disabled={saving === key}
                onChange={(event) => {
                  setSaving(key);
                  void saveSettings({ [key]: event.target.checked }).then(() => setSaving(null));
                }}
              />
            </label>
          </li>
        ))}
      </ul>
      <p className={styles.dialogNote}>These apply to all your private chats.</p>
    </Modal>
  );
}
