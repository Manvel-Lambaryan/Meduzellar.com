'use client';

import { useRef, useState } from 'react';
import { Avatar } from '../avatar';
import { Icon, type IconName } from '../icons';
import { Modal } from '../live/modal';
import { useMessenger } from '../live/messenger-state';
import { AudioCard, FileCard } from '../live/media';
import { Viewer, type ViewerItem } from '../live/viewer';
import { callLabel, durationText, presenceText, type Entry } from '../live/thread';
import type { ConversationView } from '../live/api';
import s from './information.module.css';

const categories = {
  Photos: 'image',
  Videos: 'video',
  Files: 'file',
  Links: 'paperclip',
  'Voice Messages': 'mic',
  Audio: 'music',
  'Pinned Messages': 'pin',
  'Call History': 'phone',
} as const satisfies Record<string, IconName>;
type Category = keyof typeof categories;
type Message = Pick<Entry, 'id' | 'sequence' | 'createdAt' | 'mine'>;
type Row = { message: Message; label: string; file?: ViewerItem['attachment']; url?: string };
type Props = {
  conversation: ConversationView;
  close: () => void;
  profile: () => void;
  message: () => void;
  call: () => void;
  mute: () => void;
  search: () => void;
  more: () => void;
  jump: (target: { messageId: string; sequence: number }) => void;
};

export function links(text: string) {
  const result = new Set<string>();
  for (const token of text.match(/https?:\/\/[^\s<>"']+/gi) ?? []) {
    try {
      const url = new URL(token.replace(/[.,!?;:]+$/, ''));
      if (!url.username && !url.password && ['https:', 'http:'].includes(url.protocol))
        result.add(url.href);
    } catch {
      /* Incomplete links stay plain text in the conversation. */
    }
  }
  return [...result];
}

export function ConversationInformation({
  conversation,
  close,
  profile,
  message,
  call,
  mute,
  search,
  more,
  jump,
}: Props) {
  const { threads, pins } = useMessenger();
  const { id, peer } = conversation;
  const [category, setCategory] = useState<Category | null>(null);
  const [view, setView] = useState<{ messageId: string; attachmentId: string } | null>(null);
  const back = useRef<HTMLButtonElement>(null);
  const buttons = useRef<Partial<Record<Category, HTMLButtonElement | null>>>({});
  const rows: Record<Category, Row[]> = {
    Photos: [],
    Videos: [],
    Files: [],
    Links: [],
    'Voice Messages': [],
    Audio: [],
    'Pinned Messages': [],
    'Call History': [],
  };
  const viewer: ViewerItem[] = [];
  const sender = (m: Message) => (m.mine ? 'You' : peer.displayName);
  const go = (m: Message) => {
    close();
    jump({ messageId: m.id, sequence: m.sequence });
  };
  // Only stored, visible entries from this exact thread are eligible.
  for (const entry of threads[id]?.entries ?? []) {
    if (entry.conversationId !== id || entry.status !== 'stored' || entry.state !== 'VISIBLE')
      continue;
    for (const file of entry.attachments ?? []) {
      const section =
        file.kind === 'image'
          ? 'Photos'
          : file.kind === 'video'
            ? 'Videos'
            : file.kind === 'audio'
              ? 'Audio'
              : 'Files';
      rows[section].push({ message: entry, label: file.name, file });
      if (section === 'Photos' || section === 'Videos')
        viewer.push({
          messageId: entry.id,
          sequence: entry.sequence,
          from: sender(entry),
          createdAt: entry.createdAt,
          caption: entry.text,
          attachment: file,
        });
    }
    for (const url of links(entry.text ?? '')) rows.Links.push({ message: entry, label: url, url });
    if (entry.kind === 'voice' && entry.voice)
      rows['Voice Messages'].push({
        message: entry,
        label: 'Voice message · ' + durationText(entry.voice.durationMs),
      });
    if (entry.kind === 'call' && entry.call)
      rows['Call History'].push({ message: entry, label: callLabel(entry.call, entry.mine) });
  }
  for (const { message: pin } of pins[id] ?? []) {
    if (pin.conversationId === id && pin.state === 'VISIBLE')
      rows['Pinned Messages'].push({
        message: pin,
        label:
          pin.text ||
          pin.attachments?.[0]?.name ||
          (pin.kind === 'voice' ? 'Voice message' : 'Pinned message'),
      });
  }
  const actions = [
    ['Message', 'chat', message],
    ['Voice Call', 'phone', call],
    [conversation.muted ? 'Unmute' : 'Mute', conversation.muted ? 'bell' : 'bellOff', mute],
    ['Search', 'search', search],
    // Mark as unread, privacy, clearing and blocking: the whole chat menu.
    ['More options', 'more', more],
  ] as const;
  return (
    <Modal
      className={s.drawer}
      title={category ?? 'Conversation information'}
      testId="conversation-information"
      onClose={close}
    >
      {category ? (
        <button
          ref={back}
          className={s.back}
          onClick={() => {
            setCategory(null);
            requestAnimationFrame(() => buttons.current[category]?.focus());
          }}
        >
          <Icon name="back" />
          Back to information
        </button>
      ) : null}
      <div className={s.content} key={category ?? 'home'}>
        {!category ? (
          <>
            <div className={s.person}>
              <Avatar size="large" name={peer.displayName} online={peer.online} />
              <strong>{peer.displayName}</strong>
              <span>
                {peer.username ? '@' + peer.username + ' · ' : ''}
                {presenceText(peer)}
              </span>
              <button onClick={profile}>View Profile</button>
            </div>
            <div className={s.actions}>
              {actions.map(([label, icon, run]) => (
                <button
                  key={label}
                  onClick={run}
                  // Closed to messages (block, restriction, inactive account) is closed to calls.
                  disabled={label === 'Voice Call' && !conversation.canSend}
                >
                  <Icon name={icon} />
                  {label}
                </button>
              ))}
            </div>
            <h3>Shared content</h3>
          </>
        ) : (
          <strong>{peer.displayName}</strong>
        )}
        <p className={s.note}>Only loaded messages and available pins are shown.</p>
        {!category ? (
          <div className={s.categories}>
            {(Object.keys(categories) as Category[]).map((key) =>
              key === 'Call History' && !rows[key].length ? null : (
                <button
                  key={key}
                  ref={(el) => {
                    buttons.current[key] = el;
                  }}
                  onClick={() => {
                    setCategory(key);
                    requestAnimationFrame(() => back.current?.focus());
                  }}
                >
                  <Icon name={categories[key]} />
                  {key}
                  <span>{rows[key].length}</span>
                  <Icon name="back" />
                </button>
              ),
            )}
          </div>
        ) : !rows[category].length ? (
          <p className={s.empty}>No {category.toLowerCase()} in the loaded history.</p>
        ) : (
          <ul className={s.list}>
            {rows[category].map(({ message: m, label, file, url }) => (
              <li key={JSON.stringify([m.id, file?.id, url])}>
                <small>
                  {sender(m)} ·{' '}
                  <time dateTime={m.createdAt}>{new Date(m.createdAt).toLocaleString()}</time>
                </small>
                {url ? (
                  <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    referrerPolicy="no-referrer"
                  >
                    {label}
                  </a>
                ) : file?.kind === 'audio' ? (
                  <AudioCard messageId={m.id} item={file} />
                ) : file?.kind === 'file' ? (
                  <FileCard messageId={m.id} item={file} />
                ) : file ? (
                  <button
                    className={s.open}
                    onClick={() => setView({ messageId: m.id, attachmentId: file.id })}
                  >
                    <Icon name={categories[category]} />
                    {label}
                  </button>
                ) : (
                  <p>{label}</p>
                )}
                <button className={s.jump} onClick={() => go(m)}>
                  {category === 'Voice Messages' ? 'Go to voice player' : 'Jump to message'}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {view && (
        <Viewer
          items={viewer}
          start={view}
          onClose={() => setView(null)}
          onGoTo={(target) => {
            close();
            jump(target);
          }}
        />
      )}
    </Modal>
  );
}
