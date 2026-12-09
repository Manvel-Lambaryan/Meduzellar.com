'use client';

import Link from 'next/link';
import { useId, useMemo, useState } from 'react';
import { ConversationAvatar } from './avatar';
import { useChat } from './chat-state';
import { EmptyState } from './empty-state';
import { Icon } from './icons';
import type { ConversationView } from './live/api';
import { useMessenger } from './live/messenger-state';
import { NewChatDialog, PeopleResults, searchTerm } from './live/people';
import { previewOf, timeOf } from './live/thread';
import {
  matchesFilter,
  matchesQuery,
  type Conversation,
  type Filter,
  type PrivateConversation,
} from './model';
import styles from './chat.module.css';

/** A real private conversation in the list's shape. */
function listItem(conversation: ConversationView, typing: boolean): PrivateConversation {
  return {
    kind: 'private',
    live: true,
    id: conversation.id,
    name: conversation.peer.displayName,
    time: conversation.lastMessageAt ? timeOf(conversation.lastMessageAt) : '',
    preview: typing ? 'typing…' : previewOf(conversation),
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
  const headingId = useId();
  const searchId = useId();
  const conversations = useMemo(
    () => [
      ...messenger.conversations.map((item) => listItem(item, Boolean(messenger.typing[item.id]))),
      ...previews,
    ],
    [messenger.conversations, messenger.typing, previews],
  );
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
                    />
                  ))}
                </ul>
              </nav>
            ) : (
              <p className={styles.peopleState}>No matches in your chats.</p>
            )}
          </section>
          <PeopleResults query={query} listedIds={listedIds} contacts={contacts} />
        </div>
      ) : (
        <ConversationList
          status={status}
          conversations={visible}
          selectedId={selectedId}
          filtered={Boolean(query.trim()) || filter !== 'all'}
        />
      )}
    </aside>
  );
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
}: {
  status: 'loading' | 'ready' | 'error';
  conversations: Conversation[];
  selectedId: string | null;
  filtered: boolean;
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
}: {
  conversation: Conversation;
  selected: boolean;
}) {
  const online =
    (conversation.kind === 'private' && conversation.peer.online) || conversation.kind === 'ai';
  return (
    <li>
      <Link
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
            <time className={styles.itemTime}>{conversation.time}</time>
          </span>
          <span className={styles.itemBottom}>
            <span className={styles.itemPreview}>{conversation.preview}</span>
            {conversation.unread ? (
              <span className={styles.unread}>
                {conversation.unread}
                <span className={styles.visuallyHidden}> unread</span>
              </span>
            ) : null}
          </span>
        </span>
        <span className={styles.visuallyHidden}>
          {`, ${kindNames[conversation.kind]}${online ? ', online' : ''}`}
        </span>
      </Link>
    </li>
  );
}
