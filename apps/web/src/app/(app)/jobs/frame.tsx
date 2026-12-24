'use client';

import type { ReactNode } from 'react';
import { AppShell, SecondNav, type ShellProps } from '../../../components/shell/app-shell';
import { LinkButton } from '../../../components/shell/ui';
import { useSavedJobs } from '../../../demo/jobs';

export type JobsTab = 'find' | 'saved' | 'applications' | 'recruiting';

/** Jobs pages: the shell with the section's own second row. */
export function JobsFrame({
  tab,
  children,
  ...shell
}: Omit<ShellProps, 'active' | 'second' | 'tab'> & {
  /** Pages opened from the section have no second row. */
  tab?: JobsTab | undefined;
  children: ReactNode;
}) {
  const saved = useSavedJobs();
  return (
    <AppShell
      active="jobs"
      second={
        tab ? (
          <SecondNav
            label="Jobs"
            current={tab}
            items={[
              { id: 'find', label: 'Find jobs', href: '/jobs', icon: 'search' },
              {
                id: 'saved',
                label: 'Saved',
                href: '/jobs/saved',
                icon: 'bookmark',
                count: saved.length,
              },
              {
                id: 'applications',
                label: 'My applications',
                href: '/jobs/applications',
                icon: 'briefcase',
              },
            ]}
          >
            <LinkButton
              href="/jobs/recruiting"
              icon="people"
              kind={tab === 'recruiting' ? 'primary' : 'outline'}
              aria-current={tab === 'recruiting' ? 'page' : undefined}
            >
              Recruiting
            </LinkButton>
            <LinkButton href="/jobs/recruiting/new" icon="plus">
              Post a job
            </LinkButton>
          </SecondNav>
        ) : null
      }
      {...shell}
    >
      {children}
    </AppShell>
  );
}
