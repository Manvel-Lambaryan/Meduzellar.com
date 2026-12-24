'use client';

import Link from 'next/link';
import { useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import { ConversationAvatar } from './avatar';
import { usePreview } from './chat-state';
import { fixtureConversations } from './fixtures';
import { CreationEntry } from './community/setup';
import { EmptyState } from './empty-state';
import { Dialogs } from './folders/folder-dialog';
import { FolderFilters, OrganizationActions } from './folders/folder-filters';
import { Organization, useFolders } from './folders/folder-state';
import { FloatingMenu } from './live/floating-menu';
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
import {
  useList,
  ordered,
  defaults,
  ListContext,
  PreviewText,
  moveFocus,
} from './personalization/list';
import { Controls, Recent, Bulk } from './personalization/controls';
import personal from './personalization/sidebar.module.css';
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

export function ConversationSidebar({
  selectedId,
  resetWidth,
}: {
  selectedId: string | null;
  resetWidth: () => void;
}) {
  const preview = usePreview();
  const messenger = useMessenger();
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [newChat, setNewChat] = useState(false);
  const [archive, setArchive] = useState(false);
  const headingId = useId();
  const searchId = useId();
  const owner = messenger.phase === 'ready' ? messenger.profile?.accountId : undefined;
  const items = useMemo(
    () => (owner ? messenger.conversations : []),
    [owner, messenger.conversations],
  );
  const live = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  const list = useList(
    owner,
    selectedId && live.has(selectedId) ? selectedId : null,
    !!preview?.active,
  );
  const selecting = !!list.selection && !preview?.active;
  const sidebarRef = useRef<HTMLElement>(null);
  const wasSelecting = useRef(false);
  useEffect(() => {
    if (selecting !== wasSelecting.current) {
      sidebarRef.current
        ?.querySelector<HTMLButtonElement>(selecting ? '[data-bulk-start]' : '[data-list-menu]')
        ?.focus();
      wasSelecting.current = selecting;
    }
  }, [selecting]);
  const archived = items.filter((item) => item.archived);
  const inArchive = archive && archived.length > 0;
  const searching = query.trim() !== '';
  const entries = useMemo(
    () =>
      items.map((item) => ({
        chat: listItem(item, Boolean(messenger.typing[item.id]), item.id === selectedId),
        archived: item.archived,
        unread: item.unread > 0 || item.markedUnread,
      })),
    [items, messenger.typing, selectedId],
  );
  // Global search includes archived chats. Folders apply their own archive rules.
  const conversations: Conversation[] = entries
    .filter((item) => searching || item.archived === inArchive)
    .map((item) => item.chat);
  const folders = useFolders(owner, entries);
  const organized = !!folders.active && !searching;
  const unread = totalUnread(items);
  useUnreadTitle(unread);
  const status = messenger.phase === 'loading' ? 'loading' : 'ready';
  // Typing in the search also finds people on the server, once private chats are available.
  const term = searchTerm(query);
  const findPeople = !preview?.active && !!owner && term !== '';
  // While people are searched too, chats match the way people do (a word of the name starts
  // with what is typed), so one letter does not fill the screen with every chat.
  const visible = conversations.filter(
    (conversation) =>
      matchesFilter(conversation, filter) &&
      (findPeople ? nameWordStarts(conversation.name, term) : matchesQuery(conversation, query)),
  );
  const rows = ordered(organized ? folders.results : visible, live, list.sort);
  const contacts = useMemo(
    () => new Map(items.map((item) => [item.peer.accountId, item.peer.online])),
    [items],
  );
  const listedIds = useMemo(
    () =>
      new Set(
        visible.flatMap((item) => (item.kind === 'private' && item.live ? [item.peer.id] : [])),
      ),
    [visible],
  );

  return (
    <ListContext.Provider value={preview?.active ? null : list}>
      <Organization.Provider value={folders.owner && !preview?.active ? folders : null}>
        <aside
          ref={sidebarRef}
          onKeyDown={(e) => {
            moveFocus(e);
            if (
              e.key === 'Escape' &&
              selecting &&
              !e.defaultPrevented &&
              !(e.target as HTMLElement).closest('dialog,[popover],input[type=search]')
            )
              list.patch({ selection: null });
          }}
          className={styles.sidebar}
          aria-labelledby={headingId}
        >
          <div className={styles.sidebarTop}>
            <h1 id={headingId} className={styles.sidebarTitle}>
              Chats
              {unread && list.appearance.unread ? (
                <span
                  className={`${styles.unread} ${styles.totalUnread}`}
                  data-testid="total-unread"
                >
                  {unread > 999 ? '999+' : unread}
                  <span className={styles.visuallyHidden}> unread in all chats</span>
                </span>
              ) : null}
            </h1>
            {owner && !preview?.active && !selecting && (
              <Controls key={owner} state={list} resetWidth={resetWidth} />
            )}
            <CreationEntry />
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
          <ConversationFilters
            value={preview?.active ? null : filter}
            onChange={(value) => {
              preview?.select(null);
              folders.select('');
              setFilter(value);
            }}
          />
          <div className={styles.sidebarSearch}>
            <label htmlFor={searchId} className={styles.visuallyHidden}>
              {preview?.active ? 'Search preview' : 'Search conversations'}
            </label>
            <Icon name="search" />
            <input
              id={searchId}
              type="search"
              placeholder={preview?.active ? 'Search preview' : 'Search chats and people'}
              autoComplete="off"
              value={preview?.active ? preview.query : query}
              onChange={(event) =>
                preview?.active ? preview.search(event.target.value) : setQuery(event.target.value)
              }
            />
          </div>
          {folders.owner && <Dialogs key={'dialogs-' + folders.owner} m={folders} />}
          {folders.owner && !searching && (
            <FolderFilters
              key={folders.owner}
              m={folders}
              reset={() => {
                setFilter('all');
                setArchive(false);
              }}
            />
          )}
          {owner &&
            !preview?.active &&
            (selecting ? (
              <Bulk
                key={'bulk-' + owner}
                manager={folders}
                state={list}
                visible={rows.map((c) => c.id)}
              />
            ) : (
              !searching &&
              !organized &&
              !inArchive &&
              filter === 'all' && <Recent key={'recent-' + owner} manager={folders} state={list} />
            ))}
          {preview?.active ? (
            <ConversationList
              status="ready"
              conversations={fixtureConversations.filter((c) =>
                c.name.toLocaleLowerCase().includes(preview.query.trim().toLocaleLowerCase()),
              )}
              selectedId={selectedId}
              filtered
            />
          ) : !owner && status !== 'loading' ? null : findPeople ? (
            <div className={styles.listScroll} data-testid="search-results">
              <section aria-labelledby={`${searchId}-chats`} className={styles.searchSection}>
                <h2 id={`${searchId}-chats`} className={styles.searchHeading}>
                  Chats
                </h2>
                {visible.length ? (
                  <nav data-chat-arrows aria-label="Conversations">
                    <ul className={styles.list}>
                      {rows.map((conversation) => (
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
              {!selecting && (
                <>
                  <PeopleResults query={query} listedIds={listedIds} contacts={contacts} />
                  <MessageResults query={query} />
                </>
              )}
            </div>
          ) : (
            <>
              {archived.length && !searching && !organized ? (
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
                conversations={rows}
                selectedId={selectedId}
                filtered={searching || (organized && !!folders.query.trim())}
                emptyKind={
                  organized
                    ? folders.selected
                      ? 'folder'
                      : folders.active === 'unread'
                        ? 'unread'
                        : 'favorites'
                    : inArchive
                      ? 'archive'
                      : filter
                }
                startChat={() => setNewChat(true)}
                live={live}
              />
            </>
          )}
        </aside>
      </Organization.Provider>
    </ListContext.Provider>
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
  value: Filter | null;
  onChange: (filter: Filter) => void;
}) {
  return (
    <div
      data-chat-arrows
      data-chat-filters
      className={styles.filters}
      role="group"
      aria-label="Show conversations"
    >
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

const emptyCopy = {
  all: ['No chats yet', 'Start a conversation with someone.'],
  private: ['No private conversations', 'Find someone to start a conversation.'],
  groups: ['No groups yet', 'Your groups will appear here.'],
  channels: ['No channels yet', 'Your channels will appear here.'],
  unread: ["You're all caught up", 'No unread conversations.'],
  favorites: ['No favorites yet', 'Add important conversations to your favorites.'],
  folder: ['This folder is empty', 'Add conversations or adjust the folder rules.'],
  archive: ['No archived chats', 'Archived conversations will appear here.'],
} as const;

export function ConversationList({
  status,
  conversations,
  selectedId,
  filtered,
  emptyKind = 'all',
  startChat,
  live,
}: {
  status: 'loading' | 'ready' | 'error';
  conversations: Conversation[];
  selectedId: string | null;
  filtered: boolean;
  emptyKind?: keyof typeof emptyCopy;
  startChat?: () => void;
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
  const [title, text] = emptyCopy[emptyKind];
  if (!conversations.length)
    return (
      <div className={styles.listState}>
        {filtered ? (
          <EmptyState icon="search" title="No matches" text="Try another name or filter." />
        ) : (
          <EmptyState
            icon={
              emptyKind === 'groups'
                ? 'team'
                : emptyKind === 'archive'
                  ? 'archive'
                  : emptyKind === 'unread'
                    ? 'unread'
                    : 'chat'
            }
            title={title}
            text={text}
          >
            {startChat && (emptyKind === 'all' || emptyKind === 'private') && (
              <button
                type="button"
                className={styles.emptyAction}
                style={{ justifySelf: 'center' }}
                aria-haspopup="dialog"
                onClick={startChat}
              >
                New Chat
              </button>
            )}
          </EmptyState>
        )}
      </div>
    );
  return (
    <nav data-chat-arrows className={styles.listScroll} aria-label="Conversations">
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
  const list = useContext(ListContext);
  const prefs = list?.appearance ?? defaults;
  const selecting = list?.selection && live;
  const checked = list?.selection?.includes(conversation.id);
  const online = prefs.online && conversation.kind === 'private' && conversation.peer.online;
  const [menu, setMenu] = useState<MenuAnchor | null>(null);
  const press = useContextMenu(setMenu);
  const folders = useContext(Organization);
  const actions = folders ? (
    <OrganizationActions m={folders} id={conversation.id} close={() => setMenu(null)} />
  ) : null;
  const preview = usePreview();
  const body = (
    <>
      {' '}
      <ConversationAvatar
        conversation={
          conversation.kind === 'private' && !prefs.online
            ? { ...conversation, peer: { ...conversation.peer, online: false } }
            : conversation
        }
        size={prefs.avatar === 'Small' ? 'small' : prefs.avatar === 'Large' ? 'large' : 'medium'}
      />
      <span className={styles.itemBody}>
        <span className={styles.itemTop}>
          {prefs.types && (
            <span title={kindNames[conversation.kind]} className={personal.kind}>
              <Icon name="chat" />
            </span>
          )}
          <span className={styles.itemName}>{conversation.name}</span>
          {conversation.kind === 'private' && conversation.live ? null : (
            <span className={styles.previewTag}>Sample</span>
          )}
          {folders?.favorites.includes(conversation.id) && (
            <span title="Favorite" aria-label="Favorite">
              ★
            </span>
          )}
          {live?.pinnedAt ? <StateIcon name="pin" label="Pinned" /> : null}
          {live?.muted ? <StateIcon name="bellOff" label="Muted" /> : null}
          {prefs.time && <time className={styles.itemTime}>{conversation.time}</time>}
        </span>
        <span className={styles.itemBottom}>
          {prefs.previews && (
            <span className={styles.itemPreview}>
              <PreviewText live={live} text={conversation.preview} selected={selected} />
            </span>
          )}
          {!prefs.unread ? null : conversation.unread ? (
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
    </>
  );
  return (
    <li className={styles.itemRow}>
      {selecting && list ? (
        <label
          className={styles.item + ' ' + personal.entry}
          data-density={prefs.density}
          data-checked={checked}
        >
          <input
            data-chat-entry
            type="checkbox"
            checked={!!checked}
            aria-label={'Select ' + conversation.name}
            onChange={() => list.check(conversation.id)}
          />
          {body}
        </label>
      ) : preview?.active ? (
        <Link
          data-chat-entry
          href={`/chat/${conversation.id}`}
          className={styles.item + ' ' + personal.entry}
          aria-current={selected ? 'page' : undefined}
          style={{ width: '100%', textAlign: 'start' }}
          scroll={false}
        >
          {body}
        </Link>
      ) : (
        <Link
          data-chat-entry
          data-density={prefs.density}
          {...(live || folders ? press.handlers : {})}
          href={`/chat/${conversation.id}`}
          className={styles.item + ' ' + personal.entry}
          aria-current={selected ? 'page' : undefined}
          scroll={false}
        >
          {body}
        </Link>
      )}
      {!selecting && (live || folders) ? (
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
          {live ? (
            <ConversationMenu
              organization={actions}
              conversation={live}
              anchor={menu}
              onClose={() => setMenu(null)}
              selected={selected}
            />
          ) : menu ? (
            <FloatingMenu
              anchor={menu}
              label={'Options for ' + conversation.name}
              onClose={() => setMenu(null)}
            >
              {actions}
            </FloatingMenu>
          ) : null}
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
