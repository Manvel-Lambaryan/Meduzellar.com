'use client';

/**
 * AI Studio's frame: the sections for accounts with a studio role. The server decides the role;
 * without one the screens show nothing of the studio.
 */
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { createContext, useContext, type ReactNode } from 'react';
import { AppShell } from '../../../components/shell/app-shell';
import { ChipLinks } from '../../../components/shell/ui';
import type { Role } from './api';
import { DraftProvider } from './draft';
import { Notice, Resource } from './parts';
import { hrefOf, sections } from './sections';
import { useLoad } from './use-load';
import styles from './ai-studio.module.css';

type Me = { accountId: string; role: Role };

const Context = createContext<Me | null>(null);

export function useStudio(): Me {
  const me = useContext(Context);
  if (!me) throw new Error('useStudio outside the studio');
  return me;
}

export function StudioShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const current = pathname.split('/')[2] ?? 'overview';
  const me = useLoad<{ accountId: string; role: Role | null }>('me');
  const account = me.data;

  return (
    <AppShell active="ai" title="AI Studio" ownHeading back="/ai">
      <div className={styles.page}>
        {account === undefined ? (
          me.status === 404 ? (
            <Notice tone="info">AI Studio isn’t turned on for this server.</Notice>
          ) : (
            <Resource of={me}>{() => null}</Resource>
          )
        ) : account.role === null ? (
          <div className={styles.restricted}>
            <h1>AI Studio is restricted</h1>
            <p>
              Your account has no studio role. An owner can add you with this account ID:{' '}
              <code>{account.accountId}</code>
            </p>
            <Link href="/ai">Back to the assistant</Link>
          </div>
        ) : (
          <Context value={{ accountId: account.accountId, role: account.role }}>
            <DraftProvider>
              <ChipLinks
                label="AI Studio sections"
                current={current}
                items={sections.map(({ id, label }) => ({ id, label, href: hrefOf(id) }))}
              />
              <div className={styles.layout}>
                <nav className={styles.nav} aria-label="AI Studio">
                  <p>
                    AI Studio <span>{account.role}</span>
                  </p>
                  <ul>
                    {sections.map(({ id, label }) => (
                      <li key={id}>
                        <Link href={hrefOf(id)} aria-current={current === id ? 'page' : undefined}>
                          {label}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </nav>
                <div className={styles.content}>{children}</div>
              </div>
            </DraftProvider>
          </Context>
        )}
      </div>
    </AppShell>
  );
}
