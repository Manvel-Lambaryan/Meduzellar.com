'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { AppShell, SecondNav, type ShellProps } from '../../../components/shell/app-shell';
import { Icon } from '../../../components/shell/icons';
import { ChipLinks } from '../../../components/shell/ui';
import { network } from '../../../demo/network';
import styles from './network.module.css';

export type NetworkTab = 'feed' | 'discover' | 'connections' | 'me' | 'saved';

/** Network pages: the shell with the section's own second row. */
export function NetworkFrame({
  tab,
  plain,
  chips,
  children,
  ...shell
}: Omit<ShellProps, 'active' | 'second' | 'tab'> & {
  tab: NetworkTab;
  /** Pages opened from the section (company, project, connect flows) have no second row. */
  plain?: boolean | undefined;
  chips?: boolean | undefined;
  children: ReactNode;
}) {
  const { requests } = network.use();
  return (
    <AppShell
      active="network"
      second={
        plain ? null : (
          <SecondNav
            label="Network"
            current={tab}
            items={[
              { id: 'feed', label: 'Feed', href: '/network' },
              { id: 'discover', label: 'Discover', href: '/network/discover' },
              {
                id: 'connections',
                label: 'My network',
                href: '/network/connections',
                count: requests.length,
              },
              { id: 'me', label: 'My profile', href: '/network/me' },
              { id: 'saved', label: 'Saved', href: '/network/saved' },
            ]}
          >
            <Link href="/network/discover" className={styles.find}>
              <Icon name="search" size={16} />
              Find people and projects
            </Link>
          </SecondNav>
        )
      }
      {...shell}
    >
      {chips ? (
        <ChipLinks
          label="Network"
          current={tab}
          items={[
            { id: 'feed', label: 'Feed', href: '/network' },
            { id: 'discover', label: 'Discover', href: '/network/discover' },
            { id: 'connections', label: 'Requests', href: '/network/connections?show=requests' },
            { id: 'saved', label: 'Saved', href: '/network/saved' },
          ]}
        />
      ) : null}
      {children}
    </AppShell>
  );
}
