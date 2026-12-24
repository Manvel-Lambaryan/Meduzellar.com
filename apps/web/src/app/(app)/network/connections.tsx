'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { Icon } from '../../../components/shell/icons';
import { toast } from '../../../components/shell/toast';
import {
  Avatar,
  Button,
  Empty,
  Field,
  IconButton,
  MoreMenu,
  Tabs,
  cx,
  ui,
} from '../../../components/shell/ui';
import { startCall } from '../../../demo/calls';
import { companyById } from '../../../demo/companies';
import { answerRequest, mustPerson, network, toggleFollow } from '../../../demo/network';
import { NetworkFrame } from './frame';
import styles from './network.module.css';

const tabs = ['connections', 'requests', 'following', 'followers'] as const;
type Tab = (typeof tabs)[number];
const names: Record<Tab, string> = {
  connections: 'Connections',
  requests: 'Requests',
  following: 'Following',
  followers: 'Followers',
};

/** A row is a person or, under Following, a company or project. */
function entry(id: string) {
  const company = id.startsWith('company:') ? companyById(id.slice(8)) : undefined;
  if (company)
    return {
      face: company,
      name: company.name,
      line: company.line,
      href: `/network/companies/${company.id}`,
      square: true,
    };
  if (id.startsWith('project:'))
    return {
      face: { initials: '{ }', tone: 'steel' },
      name: id.slice(8),
      line: 'Project',
      href: `/network/projects/${id.slice(8)}`,
      square: true,
    };
  const person = mustPerson(id);
  return {
    face: person,
    name: person.name,
    line: person.headline,
    href: `/network/profiles/${id}`,
    square: false,
  };
}

export function Connections() {
  const state = network.use();
  const router = useRouter();
  const asked = useSearchParams().get('show');
  const [tab, setTab] = useState<Tab>(tabs.find((id) => id === asked) ?? 'connections');
  const [query, setQuery] = useState('');
  const words = query.trim().toLowerCase();
  const ids = state[tab].filter((id) => {
    const { name, line } = entry(id);
    return !words || `${name} ${line}`.toLowerCase().includes(words);
  });

  function remove(id: string) {
    network.set(({ connections }) => ({ connections: connections.filter((own) => own !== id) }));
    toast(`${mustPerson(id).name} is no longer a connection.`);
  }
  return (
    <NetworkFrame tab="connections" title="My network" back="/network">
      <div className={styles.narrow}>
        <header className={cx(styles.title, ui.deskOnly)}>
          <h1>My network</h1>
          <p>People you are connected with, and requests waiting for you.</p>
        </header>
        <Tabs
          label="My network"
          className={styles.peopleTabs}
          value={tab}
          onChange={setTab}
          tabs={tabs.map((id) => ({
            id,
            label: (
              <>
                {names[id]}
                <span
                  className={styles.badge}
                  data-new={(id === 'requests' && state.requests.length > 0) || undefined}
                  data-plain={id === 'following' || id === 'followers' || undefined}
                >
                  {state[id].length}
                </span>
              </>
            ),
          }))}
        />
        <Field
          quiet
          label="Search your connections"
          placeholder="Search your connections"
          icon="search"
          type="search"
          className={styles.peopleSearch}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <p className={cx(styles.phoneNote, ui.phoneOnly)}>
          People you are connected with, and requests waiting for you.
        </p>
        <ul className={styles.contacts}>
          {ids.map((id) => {
            const { face, name, line, href, square } = entry(id);
            const person = square ? null : mustPerson(id);
            return (
              <li key={id}>
                <Avatar face={face} square={square} />
                <div>
                  <Link href={href}>{name}</Link>
                  <p>{line}</p>
                  {tab === 'connections' ? (
                    <small>Connected in {person?.connected ?? 'December 2026'}</small>
                  ) : person ? (
                    <small>{person.mutual} mutual connections</small>
                  ) : null}
                </div>
                {tab === 'connections' ? (
                  <>
                    <Button
                      icon="chats"
                      className={ui.deskOnly}
                      onClick={() => router.push(`/chat/${id}`)}
                    >
                      Message
                    </Button>
                    <IconButton
                      icon="chats"
                      label={`Message ${name}`}
                      className={ui.phoneOnly}
                      onClick={() => router.push(`/chat/${id}`)}
                    />
                    <button
                      type="button"
                      className={cx(styles.round, ui.deskOnly)}
                      aria-label={`Call ${name}`}
                      onClick={() => startCall(id)}
                    >
                      <Icon name="phone" size={16} />
                    </button>
                    <MoreMenu
                      label={`More about ${name}`}
                      items={[
                        {
                          label: 'View profile',
                          icon: 'person',
                          onSelect: () => router.push(href),
                        },
                        { label: 'Call', icon: 'phone', onSelect: () => startCall(id) },
                        {
                          label: 'Remove connection',
                          icon: 'trash',
                          danger: true,
                          onSelect: () => remove(id),
                        },
                      ]}
                    />
                  </>
                ) : tab === 'requests' ? (
                  <>
                    <Button
                      kind="primary"
                      onClick={() => {
                        answerRequest(id, true);
                        toast(`You and ${name} are now connected.`);
                      }}
                    >
                      Accept
                    </Button>
                    <Button onClick={() => answerRequest(id, false)}>Ignore</Button>
                  </>
                ) : (
                  <Button onClick={() => toggleFollow(id)}>
                    {state.following.includes(id) ? 'Following' : 'Follow back'}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
        {ids.length ? null : (
          <Empty
            title={words ? 'No one matches' : `No ${names[tab].toLowerCase()} yet`}
            text={
              words
                ? 'Try another name or role.'
                : tab === 'requests'
                  ? 'New connection requests appear here.'
                  : 'Find people and projects in Discover.'
            }
          />
        )}
      </div>
    </NetworkFrame>
  );
}
