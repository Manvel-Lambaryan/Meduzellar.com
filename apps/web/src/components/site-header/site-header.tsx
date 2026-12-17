'use client';

import Image from 'next/image';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { api } from '../../app/(auth)/api';
import { Icon, type IconName } from '../../app/chat/icons';
import { forgetHomeAnimation } from '../../app/home/animation-session';
import { ThemeSwitcher } from '../theme/theme';
import styles from './site-header.module.css';

type Entry = {
  label: string;
  icon: IconName;
  /** Only pages that exist get a link; the others say they are coming. */
  href?: string;
  pending?: string;
};

/** The Home Page's real navigation. Modules that are not built yet say so instead of 404ing. */
export const entries: Entry[] = [
  { label: 'Home', icon: 'home', href: '/home' },
  { label: 'Marketplace', icon: 'store', href: '/marketplace' },
  {
    label: 'Jobs & Recruitment',
    icon: 'briefcase',
    pending: 'Jobs & Recruitment isn’t available yet.',
  },
  { label: 'Messages', icon: 'chat', href: '/chat' },
  { label: 'Calls & Meetings', icon: 'phone', pending: 'Calls & Meetings aren’t available yet.' },
  { label: 'AI Assistant', icon: 'sparkle', href: '/chat/meduzellar-ai' },
];

/** Which entry is the page the person is on. Marketplace covers its product pages and shops. */
function current(pathname: string, href: string) {
  if (href === '/home') return pathname === '/home';
  if (href === '/marketplace') {
    return (
      pathname.startsWith('/marketplace') ||
      pathname.startsWith('/seller') ||
      pathname.startsWith('/shop')
    );
  }
  if (href === '/chat/meduzellar-ai') return pathname === href;
  if (href === '/chat') return pathname.startsWith('/chat') && pathname !== '/chat/meduzellar-ai';
  return pathname === href;
}

export type SiteSearch = { value: string; onChange: (value: string) => void };

type Props = {
  /** Lets a page filter its own content from the search box; otherwise search says it is not ready. */
  search?: SiteSearch | undefined;
  /** Pages behind a sign-in know it; the others ask the API. */
  signedIn?: boolean | undefined;
  /** A small label next to the logo: what the page is, with detail where there is room. */
  badge?: { label: string; detail?: string } | undefined;
};

/** The one navigation bar of the signed-in product: logo, links, search, theme and account. */
export function SiteHeader({ search: filter, signedIn: known, badge }: Props) {
  const search = useRef<HTMLInputElement>(null);
  const searchId = useId();
  const pathname = usePathname();
  const [focused, setFocused] = useState(false);
  const [message, setMessage] = useState('');
  const [signedIn, setSignedIn] = useState<boolean | null>(known ?? null);
  const timer = useRef<number | undefined>(undefined);

  const announce = useCallback((text: string) => {
    window.clearTimeout(timer.current);
    setMessage(text);
    timer.current = window.setTimeout(() => setMessage(''), 4000);
  }, []);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  // Marketplace pages are public, so they ask whether this browser holds a session.
  useEffect(() => {
    if (known !== undefined) return;
    const load = async () => {
      const account = await api('account');
      setSignedIn(account.ok ? true : account.status === 401 ? false : null);
    };
    const wait = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(wait);
  }, [known]);

  // ⌘K / Ctrl+K jumps to the search, as the hint promises.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        search.current?.focus();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!filter) announce('Search isn’t available here yet.');
  }

  return (
    <header className={styles.header}>
      <Link href="/home" className={styles.logo} aria-label="Meduzellar Home">
        <Image
          src="/brand/welcome/wordmark.webp"
          alt=""
          width={720}
          height={100}
          priority
          unoptimized
        />
      </Link>
      {badge ? (
        <p className={styles.badge}>
          {badge.label}
          {badge.detail ? <span className={styles.badgeDetail}> · {badge.detail}</span> : null}
        </p>
      ) : null}
      <nav className={styles.nav} aria-label="Main">
        <ul>
          {entries.map((entry) => (
            <li key={entry.label}>
              {entry.href ? (
                <Link
                  href={entry.href}
                  className={styles.link}
                  aria-current={current(pathname, entry.href) ? 'page' : undefined}
                >
                  <Icon name={entry.icon} />
                  {entry.label}
                </Link>
              ) : (
                <button
                  type="button"
                  className={styles.link}
                  onClick={() => announce(entry.pending ?? '')}
                >
                  <Icon name={entry.icon} />
                  {entry.label}
                </button>
              )}
            </li>
          ))}
        </ul>
      </nav>
      {focused ? <div className={styles.backdrop} aria-hidden="true" /> : null}
      <form
        role="search"
        className={styles.search}
        onSubmit={submit}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
      >
        <label htmlFor={searchId} className={styles.visuallyHidden}>
          Search Meduzellar
        </label>
        <Icon name="search" />
        <input
          ref={search}
          id={searchId}
          type="search"
          placeholder="Search"
          autoComplete="off"
          {...(filter
            ? { value: filter.value, onChange: (event) => filter.onChange(event.target.value) }
            : {})}
          onKeyDown={(event) => {
            if (event.key === 'Escape') event.currentTarget.blur();
          }}
        />
        <kbd aria-hidden="true">⌘K</kbd>
      </form>
      <div className={styles.actions}>
        <button
          type="button"
          className={styles.iconButton}
          aria-label="Notifications"
          onClick={() => announce('Notifications aren’t available yet.')}
        >
          <Icon name="bell" />
        </button>
        <ThemeSwitcher className={styles.theme} />
        {signedIn === true ? <AccountMenu announce={announce} /> : null}
        {signedIn === false ? (
          <Link className={styles.signIn} href="/login">
            Sign in
          </Link>
        ) : null}
      </div>
      <p aria-live="polite" className={styles.toast} data-visible={message ? 'true' : undefined}>
        {message}
      </p>
    </header>
  );
}

/** What the account menu shows: the person's own data only (MA-DEC-028). */
type Me = {
  name: string | null;
  initials: string;
  username: string | null;
  type: string | null;
};

type OwnProfile = {
  givenName: string | null;
  familyName: string | null;
  displayName: string | null;
  accountType: 'PERSONAL' | 'ORGANIZATION' | null;
};

const accountTypes = { PERSONAL: 'Personal account', ORGANIZATION: 'Organization account' };

/** "Ani Hakobyan" → "AH", "Տիգրան" → "Տ"; the first letters of the first two words. */
export function initialsOf(name: string | null): string {
  return (name ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => [...word][0]!.toLocaleUpperCase())
    .join('');
}

/**
 * The signed-in person's name and account type (Identity, their own account only) and their
 * public username (Messenger), if they have one. Nothing is invented when a part is missing.
 */
function useMe(): Me | 'loading' {
  const [me, setMe] = useState<Me | 'loading'>('loading');
  useEffect(() => {
    let live = true;
    void Promise.all([
      api<OwnProfile>('account/profile'),
      api<{ profile: { username: string; displayName: string } | null }>(
        '/api/v1/messenger/profile',
      ),
    ]).then(([own, messenger]) => {
      if (!live) return;
      const profile = own.ok ? own.data : null;
      const handle = messenger.ok ? messenger.data?.profile : null;
      // A provider account without a name still has the public name it chose for Messenger.
      const name = profile?.displayName ?? handle?.displayName ?? null;
      if (profile?.accountType === 'PERSONAL') settingsHref = '/settings#personal/account';
      else if (profile?.accountType === 'ORGANIZATION') settingsHref = '/settings#office/workspace';
      setMe({
        name,
        initials: initialsOf(name),
        username: handle?.username ?? null,
        type: profile?.accountType ? accountTypes[profile.accountType] : null,
      });
    });
    return () => {
      live = false;
      settingsHref = '/settings';
    };
  }, []);
  return me;
}

// The rail is a sibling of the header. Share only the destination while the menu is mounted.
let settingsHref = '/settings';

export function useOpenSettings() {
  const router = useRouter();
  return () => {
    // Settings listens for native hash changes when already on the page.
    if (window.location.pathname !== '/settings') router.push(settingsHref);
    else if (settingsHref !== '/settings')
      window.location.hash = settingsHref.slice('/settings'.length);
    else if (window.location.hash) window.location.hash = '';
  };
}

/** The top of the account menu: who is signed in. */
function AccountIdentity({ me }: { me: Me | 'loading' }) {
  if (me === 'loading')
    return (
      <div className={styles.identity} aria-busy="true">
        <span className={styles.identityAvatar} aria-hidden="true" />
        <span className={styles.identityText} aria-hidden="true">
          <span className={styles.skeleton} />
          <span className={styles.skeleton} data-short="true" />
        </span>
        <span className={styles.visuallyHidden}>Loading your account…</span>
      </div>
    );
  return (
    <div className={styles.identity} data-testid="account-identity">
      <span className={styles.identityAvatar} aria-hidden="true">
        {me.initials || <Icon name="user" />}
      </span>
      <span className={styles.identityText}>
        <span className={styles.identityName} title={me.name ?? undefined}>
          {me.name ?? 'Your account'}
        </span>
        {me.username ? <span className={styles.identityMeta}>@{me.username}</span> : null}
        {me.type ? <span className={styles.identityType}>{me.type}</span> : null}
      </span>
    </div>
  );
}

function AccountMenu({ announce }: { announce: (message: string) => void }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const me = useMe();
  const openSettings = useOpenSettings();

  useEffect(() => {
    if (!open) return;
    function onPointer(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false);
        trigger.current?.focus();
      }
    }
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  async function signOut() {
    if (busy) return;
    setBusy(true);
    const result = await api('sessions/current', { method: 'DELETE' });
    // 401: the session had already ended, which is what signing out wants.
    if (result.ok || result.status === 401) {
      forgetHomeAnimation();
      router.replace('/login');
      return;
    }
    setBusy(false);
    announce('We couldn’t sign you out. Check your connection and try again.');
  }

  return (
    <div className={styles.account} ref={root}>
      <button
        ref={trigger}
        type="button"
        className={styles.accountTrigger}
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((value) => !value)}
      >
        <span className={styles.avatar} aria-hidden="true">
          <Icon name="user" />
        </span>
        <span className={styles.visuallyHidden}>Account</span>
        <Icon name="chevronDown" className={styles.chevron} />
      </button>
      <div id={menuId} className={styles.panel} hidden={!open}>
        <AccountIdentity me={me} />
        <hr className={styles.separator} />
        <button
          type="button"
          className={styles.menuItem}
          onClick={() => {
            setOpen(false);
            announce('Your profile is coming soon.');
          }}
        >
          <Icon name="user" />
          Profile
        </button>
        <Link href="/seller" className={styles.menuItem} onClick={() => setOpen(false)}>
          <Icon name="store" />
          My products
        </Link>
        <Link href="/seller/shop" className={styles.menuItem} onClick={() => setOpen(false)}>
          <Icon name="briefcase" />
          My shop
        </Link>
        <button
          type="button"
          className={styles.menuItem}
          onClick={() => {
            setOpen(false);
            openSettings();
          }}
        >
          <Icon name="settings" />
          Settings
        </button>
        <hr className={styles.separator} />
        <button
          type="button"
          className={styles.menuItem}
          onClick={() => void signOut()}
          aria-disabled={busy || undefined}
        >
          <Icon name="signOut" />
          {busy ? 'Signing out…' : 'Sign out'}
        </button>
      </div>
    </div>
  );
}
