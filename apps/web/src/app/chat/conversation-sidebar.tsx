'use client';

import Link from 'next/link';
import { useEffect, useId, useMemo, useState } from 'react';
import { ConversationAvatar } from './avatar';
import { useChat } from './chat-state';
import { EmptyState } from './empty-state';
import { Icon } from './icons';
import type { ConversationView } from './live/api';
import { ConversationMenu } from './live/conversation-menu';
import { useContextMenu, type MenuAnchor } from './live/floating-menu';
import { MessageResults } from './live/message-results';
import { useMessenger } from './live/messenger-state';
import { NewChatDialog, PeopleResults, searchTerm } from './live/people';
import { previewOf, timeOf, totalUnread } from './live/thread';
import {
  matchesFilter,
  matchesQuery,
  type Conversation,
  type Filter,
  type PrivateConversation,
} from './model';
import styles from './chat.module.css';

/** A real private conversation in the list's shape. */
function listItem(
  conversation: ConversationView,
  typing: boolean,
  selected: boolean,
): PrivateConversation {
  // Unsent text is shown only where it isn't already in the composer.
  const draft = selected ? null : conversation.draft?.text.trim().replace(/\s+/g, ' ');
  return {
    kind: 'private',
    live: true,
    id: conversation.id,
    name: conversation.peer.displayName,
    time: conversation.lastMessageAt ? timeOf(conversation.lastMessageAt) : '',
    preview: typing ? 'typing…' : draft ? `Draft: ${draft}` : previewOf(conversation),
    unread: conversation.unread,
    dayLabel: '',
    peer: {
      id: conversation.peer.accountId,
      name: conversation.peer.displayName,
      online: conversation.peer.online,
    },
    messages: [],
  };
}

/** "Design Team" starts a word with "te"; case-insensitive, hyphens and dots split words. */
function nameWordStarts(name: string, term: string): boolean {
  return ` ${name.toLocaleLowerCase().replace(/[-_.]/g, ' ')}`.includes(
    ` ${term.toLocaleLowerCase()}`,
  );
}

const filters: Array<{ value: Filter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'private', label: 'Private' },
  { value: 'groups', label: 'Groups' },
  { value: 'channels', label: 'Channels' },
];

export function ConversationSidebar({ selectedId }: { selectedId: string | null }) {
  const { conversations: previews } = useChat();
  const messenger = useMessenger();
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [newChat, setNewChat] = useState(false);
  const [archive, setArchive] = useState(false);
  const headingId = useId();
  const searchId = useId();
  const live = useMemo(
    () => new Map(messenger.conversations.map((item) => [item.id, item])),
    [messenger.conversations],
  );
  const archived = messenger.conversations.filter((item) => item.archived);
  const inArchive = archive && archived.length > 0;
  const searching = query.trim() !== '';
  const conversations = useMemo(
    () => [
      ...messenger.conversations
        // Search looks in the archive too.
        .filter((item) => searching || item.archived === inArchive)
        .map((item) => listItem(item, Boolean(messenger.typing[item.id]), item.id === selectedId)),
      ...(inArchive && !searching ? [] : previews),
    ],
    [inArchive, messenger.conversations, messenger.typing, previews, searching, selectedId],
  );
  const unread = totalUnread(messenger.conversations);
  useUnreadTitle(unread);
  const status = messenger.phase === 'loading' ? 'loading' : 'ready';
  // Typing in the search also finds people on the server, once private chats are available.
  const term = searchTerm(query);
  const findPeople = messenger.phase === 'ready' && term !== '';
  // While people are searched too, chats match the way people do (a word of the name starts
  // with what is typed), so one letter does not fill the screen with every chat.
  const visible = conversations.filter(
    (conversation) =>
      matchesFilter(conversation, filter) &&
      (findPeople ? nameWordStarts(conversation.name, term) : matchesQuery(conversation, query)),
  );
  const contacts = useMemo(
    () => new Map(messenger.conversations.map((item) => [item.peer.accountId, item.peer.online])),
    [messenger.conversations],
  );
  const listedIds = useMemo(
    () =>
      new Set(
        visible.flatMap((item) => (item.kind === 'private' && item.live ? [item.peer.id] : [])),
      ),
    [visible],
  );

  return (
    <aside className={styles.sidebar} aria-labelledby={headingId}>
      <div className={styles.sidebarTop}>
        <h1 id={headingId} className={styles.sidebarTitle}>
          Chats
          {unread ? (
            <span className={`${styles.unread} ${styles.totalUnread}`} data-testid="total-unread">
              {unread > 999 ? '999+' : unread}
              <span className={styles.visuallyHidden}> unread in all chats</span>
            </span>
          ) : null}
        </h1>
        <button
          type="button"
          className={styles.newChat}
          aria-label="New chat"
          aria-haspopup="dialog"
          onClick={() => setNewChat(true)}
        >
          <Icon name="plus" />
        </button>
      </div>
      <NewChatDialog open={newChat} onClose={() => setNewChat(false)} />
      <MessengerNotice onSetUp={() => setNewChat(true)} />
      <ConversationFilters value={filter} onChange={setFilter} />
      <div className={styles.sidebarSearch}>
        <label htmlFor={searchId} className={styles.visuallyHidden}>
          Search conversations
        </label>
        <Icon name="search" />
        <input
          id={searchId}
          type="search"
          placeholder="Search chats and people"
          autoComplete="off"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      {findPeople ? (
        <div className={styles.listScroll} data-testid="search-results">
          <section aria-labelledby={`${searchId}-chats`} className={styles.searchSection}>
            <h2 id={`${searchId}-chats`} className={styles.searchHeading}>
              Chats
            </h2>
            {visible.length ? (
              <nav aria-label="Conversations">
                <ul className={styles.list}>
                  {visible.map((conversation) => (
                    <ConversationItem
                      key={conversation.id}
                      conversation={conversation}
                      selected={conversation.id === selectedId}
                      live={live.get(conversation.id)}
                    />
                  ))}
                </ul>
              </nav>
            ) : (
              <p className={styles.peopleState}>No matches in your chats.</p>
            )}
          </section>
          <PeopleResults query={query} listedIds={listedIds} contacts={contacts} />
          <MessageResults query={query} />
        </div>
      ) : (
        <>
          {archived.length && !searching ? (
            <button
              type="button"
              className={styles.archiveRow}
              data-testid="archive-toggle"
              onClick={() => setArchive(!inArchive)}
            >
              <Icon name={inArchive ? 'back' : 'archive'} />
              {inArchive ? 'Back to all chats' : 'Archived'}
              {inArchive ? null : <span>{archived.length}</span>}
            </button>
          ) : null}
          <ConversationList
            status={status}
            conversations={visible}
            selectedId={selectedId}
            filtered={searching || filter !== 'all'}
            live={live}
          />
        </>
      )}
    </aside>
  );
}

/** "(3) Chat · Meduzellar": what waits is visible from another tab. */
function useUnreadTitle(unread: number) {
  useEffect(() => {
    const show = () => {
      const plain = document.title.replace(/^\(\d+\+?\) /, '');
      const wanted = unread ? `(${unread > 999 ? '999+' : unread}) ${plain}` : plain;
      if (document.title !== wanted) document.title = wanted;
    };
    show();
    // Next.js writes the page's own title again after a navigation.
    const observer = new MutationObserver(show);
    observer.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => {
      observer.disconnect();
      document.title = document.title.replace(/^\(\d+\+?\) /, '');
    };
  }, [unread]);
}

/** Why real private chats are missing from the list, when they are. */
function MessengerNotice({ onSetUp }: { onSetUp: () => void }) {
  const { phase, retryStart } = useMessenger();
  if (phase === 'needs-profile')
    return (
      <div className={styles.sidebarNotice}>
        <p>Choose a username to start private chats.</p>
        <button type="button" onClick={onSetUp}>
          Set up profile
        </button>
      </div>
    );
  if (phase === 'unavailable' || phase === 'error')
    return (
      <div className={styles.sidebarNotice} role="status">
        <p>Private chats aren’t available right now.</p>
        <button type="button" onClick={retryStart}>
          Try again
        </button>
      </div>
    );
  return null;
}

export function ConversationFilters({
  value,
  onChange,
}: {
  value: Filter;
  onChange: (filter: Filter) => void;
}) {
  return (
    <div className={styles.filters} role="group" aria-label="Show conversations">
      {filters.map((filter) => (
        <button
          key={filter.value}
          type="button"
          aria-pressed={value === filter.value}
          onClick={() => onChange(filter.value)}
        >
          {filter.label}
        </button>
      ))}
    </div>
  );
}

export function ConversationList({
  status,
  conversations,
  selectedId,
  filtered,
  live,
}: {
  status: 'loading' | 'ready' | 'error';
  conversations: Conversation[];
  selectedId: string | null;
  filtered: boolean;
  live?: ReadonlyMap<string, ConversationView>;
}) {
  if (status === 'loading')
    return (
      <div className={styles.listState} aria-busy="true">
        <p className={styles.visuallyHidden}>Loading conversations…</p>
        {Array.from({ length: 5 }, (_, index) => (
          <span key={index} className={styles.skeletonRow} aria-hidden="true" />
        ))}
      </div>
    );
  if (status === 'error')
    return (
      <div className={styles.listState}>
        <EmptyState icon="chat" title="Conversations didn’t load" text="Try again in a moment." />
      </div>
    );
  if (!conversations.length)
    return (
      <div className={styles.listState}>
        {filtered ? (
          <EmptyState icon="search" title="No matches" text="Try another name or filter." />
        ) : (
          <EmptyState
            icon="chat"
            title="No conversations yet"
            text="Your chats will appear here."
          />
        )}
      </div>
    );
  return (
    <nav className={styles.listScroll} aria-label="Conversations">
      <ul className={styles.list}>
        {conversations.map((conversation) => (
          <ConversationItem
            key={conversation.id}
            conversation={conversation}
            selected={conversation.id === selectedId}
            live={live?.get(conversation.id)}
          />
        ))}
      </ul>
    </nav>
  );
}

const kindNames = {
  private: 'Private chat',
  group: 'Group',
  channel: 'Channel',
  ai: 'AI assistant',
} as const;

export function ConversationItem({
  conversation,
  selected,
  live,
}: {
  conversation: Conversation;
  selected: boolean;
  /** The real private chat behind this row; samples have none and no menu. */
  live?: ConversationView | undefined;
}) {
  const online = conversation.kind === 'private' && conversation.peer.online;
  const [menu, setMenu] = useState<MenuAnchor | null>(null);
  const press = useContextMenu(setMenu);
  return (
    <li className={styles.itemRow}>
      <Link
        {...(live ? press.handlers : {})}
        href={`/chat/${conversation.id}`}
        className={styles.item}
        aria-current={selected ? 'page' : undefined}
        scroll={false}
      >
        <ConversationAvatar conversation={conversation} />
        <span className={styles.itemBody}>
          <span className={styles.itemTop}>
            <span className={styles.itemName}>{conversation.name}</span>
            {conversation.kind === 'private' && conversation.live ? null : (
              <span className={styles.previewTag}>Sample</span>
            )}
            {live?.pinnedAt ? <StateIcon name="pin" label="Pinned" /> : null}
            {live?.muted ? <StateIcon name="bellOff" label="Muted" /> : null}
            <time className={styles.itemTime}>{conversation.time}</time>
          </span>
          <span className={styles.itemBottom}>
            <span className={styles.itemPreview}>{conversation.preview}</span>
            {conversation.unread ? (
              <span className={styles.unread} data-muted={live?.muted || undefined}>
                {conversation.unread}
                <span className={styles.visuallyHidden}> unread</span>
              </span>
            ) : live?.markedUnread ? (
              <span className={styles.unread} data-marked data-muted={live.muted || undefined}>
                <span className={styles.visuallyHidden}>Marked as unread</span>
              </span>
            ) : null}
          </span>
        </span>
        <span className={styles.visuallyHidden}>
          {`, ${kindNames[conversation.kind]}${online ? ', online' : ''}`}
        </span>
      </Link>
      {live ? (
        <>
          <button
            type="button"
            className={styles.itemMenuButton}
            aria-label={`Options for ${conversation.name}`}
            aria-haspopup="true"
            aria-expanded={menu !== null}
            onClick={(event) => setMenu(menu ? null : event.currentTarget)}
          >
            <Icon name="more" />
          </button>
          <ConversationMenu
            conversation={live}
            anchor={menu}
            onClose={() => setMenu(null)}
            selected={selected}
          />
        </>
      ) : null}
    </li>
  );
}

function StateIcon({ name, label }: { name: 'pin' | 'bellOff'; label: string }) {
  return (
    <span className={styles.itemState} title={label}>
      <Icon name={name} />
      <span className={styles.visuallyHidden}>{label}</span>
    </span>
  );
}
