'use client';

import Image from 'next/image';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ThemeProvider, ThemeSwitcher, useTheme } from '../../components/theme/theme';
import { api, generalMessage, type ApiError } from '../(auth)/api';
import auth from '../(auth)/auth.module.css';
import { Icon, type IconName } from './icons';
import styles from './seller.module.css';

// Entries without an href are areas of the product that do not exist yet.
const nav: [IconName, string, string?][] = [
  ['home', 'Home'],
  ['bag', 'Marketplace', '/marketplace'],
  ['list', 'My Products', '/seller'],
  ['box', 'My Shop', '/seller/shop'],
  ['jobs', 'Jobs'],
  ['chat', 'Communities'],
  ['phone', 'Messages'],
  ['spark', 'Notifications'],
  ['heart', 'Profile'],
  ['gear', 'Settings'],
];

export type Search = { value: string; onChange: (value: string) => void };

/** Says whether this browser holds a session. The API enforces access; this only shows it. */
function Account() {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);

  useEffect(() => {
    const load = async () => {
      const account = await api('account');
      setSignedIn(account.ok ? true : account.status === 401 ? false : null);
    };
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, []);

  async function signOut() {
    const result = await api('sessions/current', { method: 'DELETE' });
    if (result.ok) window.location.assign('/marketplace');
  }

  if (signedIn === null) return null;
  return signedIn ? (
    <button type="button" className={styles.secondary} onClick={() => void signOut()}>
      Sign out
    </button>
  ) : (
    <Link className={styles.primary} href="/login">
      Sign in
    </Link>
  );
}

type Props = { children: ReactNode; search?: Search | undefined; className?: string | undefined };

function Page({ children, search, className = '' }: Props) {
  const { theme } = useTheme();
  const path = usePathname();
  const entry = ([icon, text, href]: [IconName, string, string?]) =>
    href ? (
      <Link
        key={text}
        href={href}
        aria-current={
          path === href || (href === '/marketplace' && path.startsWith('/marketplace/'))
            ? 'page'
            : undefined
        }
      >
        <Icon name={icon} />
        {text}
      </Link>
    ) : (
      <span key={text} title="Not available yet">
        <Icon name={icon} />
        {text}
      </span>
    );
  return (
    <div className={`${auth.page} ${styles.page} ${className}`} data-theme={theme ?? 'system'}>
      <div className={styles.layout}>
        <aside className={styles.sidebar}>
          <div className={styles.brand}>
            <Image
              src="/brand/welcome/meduza-480.webp"
              alt=""
              width={480}
              height={480}
              unoptimized
              priority
            />
            <strong>Meduzellar</strong>
          </div>
          <nav aria-label="Marketplace" className={styles.nav}>
            {nav.map(entry)}
          </nav>
          <div className={styles.ecosystem}>
            <Icon name="layers" />
            <strong>Meduzellar Ecosystem</strong>
            <span>Marketplace for digital products and IT services</span>
          </div>
        </aside>
        <div className={styles.column}>
          <header className={styles.topbar}>
            <label className={styles.search}>
              <Icon name="search" />
              <input
                type="search"
                aria-label="Search in Marketplace"
                placeholder="Search in Marketplace…"
                disabled={!search}
                value={search?.value ?? ''}
                onChange={(event) => search?.onChange(event.target.value)}
              />
            </label>
            <div className={styles.account}>
              <ThemeSwitcher className={`${auth.theme} ${styles.theme}`} />
              <Account />
            </div>
          </header>
          <main className={styles.main}>{children}</main>
        </div>
      </div>
    </div>
  );
}

export function SellerShell({ children, search, className }: Props) {
  return (
    <ThemeProvider>
      <Page search={search} className={className}>
        {children}
      </Page>
    </ThemeProvider>
  );
}

/**
 * What to do with a refused call: an ended session goes to sign-in; everything else is
 * explained in place, so there is never a redirect loop.
 */
export function useRefusal() {
  const router = useRouter();
  return useCallback(
    (status: number, error: ApiError): string => {
      if (status === 401) {
        router.replace('/login?outcome=expired');
        return '';
      }
      if (status === 403) return 'Selling is open to active personal (User) accounts only.';
      if (status === 404) return 'This product doesn’t exist, or selling isn’t available yet.';
      return generalMessage(error);
    },
    [router],
  );
}
