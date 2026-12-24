'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { Avatar } from '../avatar';
import { Icon } from '../icons';
import {
  attachmentUrl,
  call,
  type AttachmentView,
  type ConversationView,
  type PersonCard,
} from '../live/api';
import { ConversationMenu } from '../live/conversation-menu';
import { sizeText } from '../live/files';
import { useMessenger } from '../live/messenger-state';
import { PersonProfileDialog } from '../live/person-profile';
import { links } from './conversation-information';
import s from './details-panel.module.css';

/** Kept for the whole visit, so a closed panel stays closed in the next chat. */
export const detailsPreference = { open: true };

const wideQuery = '(min-width: 80rem)';
function subscribeWide(change: () => void) {
  const media = window.matchMedia(wideQuery);
  media.addEventListener('change', change);
  return () => media.removeEventListener('change', change);
}

/** Room for the panel beside the list and the messages. */
export const useWideScreen = () =>
  useSyncExternalStore(
    subscribeWide,
    () => window.matchMedia(wideQuery).matches,
    () => false,
  );

type Menu = { only: 'mute' | 'safety'; anchor: HTMLElement };

/**
 * The wide screen's side panel of one private chat: the person, notifications, what was shared
 * in the loaded history and the chat's main actions. Everything else stays in the information
 * drawer behind the person's name.
 */
export function DetailsPanel({
  conversation,
  onSearch,
  onGallery,
  onView,
}: {
  conversation: ConversationView;
  onSearch: () => void;
  onGallery: () => void;
  onView: (messageId: string, attachmentId: string) => void;
}) {
  const { threads, setPreferences } = useMessenger();
  const { id, peer } = conversation;
  const [menu, setMenu] = useState<Menu | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const title = usePersonTitle(peer.accountId) ?? (peer.username ? `@${peer.username}` : '');

  const files: Array<{ messageId: string; file: AttachmentView }> = [];
  const shared = new Set<string>();
  // Newest first, from the messages this device has loaded.
  for (const entry of [...(threads[id]?.entries ?? [])].reverse()) {
    if (entry.conversationId !== id || entry.status !== 'stored' || entry.state !== 'VISIBLE')
      continue;
    for (const file of entry.attachments ?? []) files.push({ messageId: entry.id, file });
    for (const url of links(entry.text ?? '')) shared.add(url);
  }

  return (
    <aside className={s.panel} aria-label="Conversation details" data-testid="details-panel">
      <div className={s.hero}>
        <Avatar name={peer.displayName} size="large" />
        <p className={s.name}>{peer.displayName}</p>
        {title ? <p className={s.title}>{title}</p> : null}
        <button type="button" className={s.profile} onClick={() => setProfileOpen(true)}>
          <Icon name="user" />
          View professional profile
        </button>
      </div>
      <div className={s.notifications}>
        <span id={`${id}-notifications`}>Notifications</span>
        <button
          type="button"
          role="switch"
          aria-checked={!conversation.muted}
          aria-labelledby={`${id}-notifications`}
          className={s.switch}
          onClick={(event) => {
            if (conversation.muted) void setPreferences(id, { mute: 'off' });
            else setMenu({ only: 'mute', anchor: event.currentTarget });
          }}
        />
      </div>
      {files.length ? (
        <section className={s.shared}>
          <h3>
            <button type="button" onClick={onGallery}>
              Shared media and files
            </button>
          </h3>
          <ul>
            {files.slice(0, 3).map(({ messageId, file }) => (
              <li key={file.id}>
                {file.kind === 'image' || file.kind === 'video' ? (
                  <button type="button" onClick={() => onView(messageId, file.id)}>
                    <SharedRow file={file} />
                  </button>
                ) : (
                  <a href={attachmentUrl(messageId, file.id, 'download')} download>
                    <SharedRow file={file} />
                  </a>
                )}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {shared.size ? (
        <section className={s.links}>
          <h3>Links</h3>
          <ul>
            {[...shared].slice(0, 3).map((url) => (
              <li key={url}>
                <a
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  referrerPolicy="no-referrer"
                >
                  {url.replace(/^https?:\/\//, '').replace(/\/$/, '')}
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <div className={s.actions}>
        <button type="button" onClick={onSearch}>
          <Icon name="search" />
          Search in chat
        </button>
        <button
          type="button"
          onClick={() => void setPreferences(id, { pinned: !conversation.pinnedAt })}
        >
          <Icon name="marker" />
          {conversation.pinnedAt ? 'Unpin chat' : 'Pin chat'}
        </button>
        <button
          type="button"
          onClick={() => void setPreferences(id, { archived: !conversation.archived })}
        >
          <Icon name="archive" />
          {conversation.archived ? 'Move out of archive' : 'Archive'}
        </button>
        <button
          type="button"
          data-danger
          aria-haspopup="true"
          aria-expanded={menu?.only === 'safety'}
          onClick={(event) => setMenu({ only: 'safety', anchor: event.currentTarget })}
        >
          <Icon name="lock" />
          Block or report
        </button>
      </div>
      <ConversationMenu
        conversation={conversation}
        anchor={menu?.anchor ?? null}
        only={menu?.only}
        onClose={() => setMenu(null)}
        selected
      />
      {profileOpen ? (
        <PersonProfileDialog person={peer} onClose={() => setProfileOpen(false)} />
      ) : null}
    </aside>
  );
}

function SharedRow({ file }: { file: AttachmentView }) {
  return (
    <>
      <Icon name="file" />
      <span>{file.name}</span>
      <small>{sizeText(file.size)}</small>
    </>
  );
}

/** The professional title the person chose to share; nothing is invented when they didn't. */
function usePersonTitle(accountId: string) {
  const [loaded, setLoaded] = useState<{ accountId: string; title: string | null } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void call<{ person: PersonCard }>(`messenger/people/${encodeURIComponent(accountId)}`, {
      signal: controller.signal,
    }).then((result) => {
      if (controller.signal.aborted || !result.ok) return;
      const shared = result.data.person.professional;
      const main =
        shared?.specializations.find((item) => item.primary) ?? shared?.specializations[0];
      setLoaded({ accountId, title: main?.label ?? shared?.status?.label ?? null });
    });
    return () => controller.abort();
  }, [accountId]);
  return loaded?.accountId === accountId ? loaded.title : null;
}
