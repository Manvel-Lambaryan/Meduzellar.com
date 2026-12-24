'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useId, useState, type MouseEvent, type ReactNode } from 'react';
import { useUnread } from '../../demo/notifications';
import { useAppliedTheme } from './applied-theme';
import { moveThemeFocus, themeLabels, themes, useTheme, type Theme } from '../theme/theme';
import { useMe } from './account';
import { AccountMenu, usePhone } from './account-menu';
import { fonts } from './fonts';
import { Icon, type IconName } from './icons';
import { useDisplayPreferences } from './preferences';
import styles from './shell.module.css';
import { SystemBody } from './system-body';
import { Toaster, toast } from './toast';
import tokens from './tokens.module.css';

export type Destination = 'home' | 'network' | 'marketplace' | 'jobs' | 'messages' | 'calls' | 'ai';

const destinations: { id: Destination; label: string; href: string }[] = [
  { id: 'home', label: 'Home', href: '/home' },
  { id: 'network', label: 'Network', href: '/network' },
  { id: 'marketplace', label: 'Marketplace', href: '/marketplace' },
  { id: 'jobs', label: 'Jobs & Recruitment', href: '/jobs' },
  { id: 'messages', label: 'Messages', href: '/chat' },
  { id: 'calls', label: 'Calls & Meetings', href: '/calls' },
  { id: 'ai', label: 'AI Assistant', href: '/ai' },
];

const phoneTabs: { id: Destination; label: string; href: string; icon: IconName }[] = [
  { id: 'home', label: 'Home', href: '/home', icon: 'home' },
  { id: 'network', label: 'Network', href: '/network', icon: 'network' },
  { id: 'marketplace', label: 'Marketplace', href: '/marketplace', icon: 'box' },
  { id: 'messages', label: 'Messages', href: '/chat', icon: 'chats' },
];

/** Unread chats of the sample inbox, as the Messages tab shows them. */
const unreadChats = 2;

const themeIcons: Record<Theme, IconName> = { light: 'sun', dark: 'moon', midnight: 'moonStar' };

/** Light, Dark and Midnight in the header, over the same saved preference as every page. */
export function ThemeTrio() {
  const { theme, selectTheme } = useTheme();
  const current = useAppliedTheme(theme);
  return (
    <div className={styles.theme} role="group" aria-label="Color theme" onKeyDown={moveThemeFocus}>
      {themes.map((option) => (
        <button
          key={option}
          type="button"
          aria-label={themeLabels[option]}
          title={themeLabels[option]}
          aria-pressed={current === option}
          data-theme-option={option}
          onClick={(event) => selectTheme(option, event.currentTarget)}
        >
          <Icon name={themeIcons[option]} size={16} />
        </button>
      ))}
    </div>
  );
}

/** The small wave of the open section: one period in the header, two on the phone bar. */
const Wave = ({ double }: { double?: boolean }) => (
  <svg viewBox="0 0 30 6" className={styles.wave} aria-hidden="true" focusable="false">
    <path
      d={
        double
          ? 'M1 3.6C3.6 1 6.2 1.2 8.7 2.9s4.7 1.9 7.1.1 4.7-1.7 6.9 0 4 1.7 6.3.2'
          : 'M1 4.2C4.7 1 9.5 1 15 3.2s10.3 2.3 14-.9'
      }
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
    />
  </svg>
);

/** The arrow of an inner phone screen. */
export function BackLink({ href, last }: { href: string; last?: boolean | undefined }) {
  const router = useRouter();
  return (
    <Link
      href={href}
      className={styles.backLink}
      aria-label="Back"
      onClick={(event) => {
        // A tab that was opened on this screen has nowhere to return to.
        if (!last || window.history.length < 2) return;
        event.preventDefault();
        router.back();
      }}
    >
      <Icon name="back" size={20} />
    </Link>
  );
}

export type ShellProps = {
  /** The highlighted top destination; screens such as Search have none. */
  active?: Destination | undefined;
  /** Phone title. It is the page's `h1` there; desktop pages bring their own heading. */
  title?: string | undefined;
  /** The page draws its own `h1` on phones too, so the bar title is plain text. */
  ownHeading?: boolean | undefined;
  /** Inner phone screens go back instead of showing the brand mark. */
  back?: string | undefined;
  /** Search and Notifications open from anywhere, so their arrow returns to that screen. */
  backToLast?: boolean | undefined;
  /** The right side of the phone bar: search, bell and avatar, or nothing on inner screens. */
  phoneEnd?: ReactNode;
  /** Replaces the whole phone title area (Search). */
  phoneBar?: ReactNode;
  /** Second desktop row. */
  second?: ReactNode;
  /** One-screen layout: the panes scroll, not the page. */
  fit?: boolean | undefined;
  /** Phone screens without the bottom bar. */
  bare?: boolean | undefined;
  /** Phone screens that draw their own top and bottom bars (an open conversation). */
  quietPhone?: boolean | undefined;
  /** The children bring their own `main` (Messages). */
  frame?: boolean | undefined;
  /** Unread chats shown on the Messages tab; the sample count unless the page knows better. */
  unreadChats?: number | undefined;
  /** The floating jellyfish that opens the AI Assistant (desktop). */
  mascot?: boolean | undefined;
  /** Which phone tab is lit; by default the active destination, or Menu for the others. */
  tab?: Destination | 'menu' | 'none' | undefined;
  /**
   * The frame of a full screen that opens over a page (a call): the same header, without the
   * things the page underneath already owns (skip link, `content`, the search shortcut).
   */
  layer?: boolean | undefined;
  className?: string | undefined;
  children: ReactNode;
};

/**
 * Opening a page without a connection would replace what is already loaded with a browser
 * error. Instead the loaded page stays mounted behind the offline message, and Retry goes on
 * to the page that was asked for.
 */
function useOfflineGate() {
  const router = useRouter();
  const [wanted, setWanted] = useState<string | null>(null);
  const onClickCapture = (event: MouseEvent) => {
    if (navigator.onLine || event.metaKey || event.ctrlKey) return;
    const link = (event.target as Element).closest<HTMLAnchorElement>('a[href^="/"]');
    if (!link) return;
    event.preventDefault();
    event.stopPropagation();
    // The page that is already loaded can still be read.
    setWanted(link.pathname === window.location.pathname ? null : link.getAttribute('href'));
  };
  const retry = () => {
    if (!navigator.onLine) return toast('You’re still offline.');
    setWanted(null);
    if (wanted) router.push(wanted);
  };
  return { offline: wanted !== null, onClickCapture, retry };
}

/** The frame of the signed-in product: header, phone bars, account menu and messages. */
export function AppShell(props: ShellProps) {
  useDisplayPreferences();
  const { offline, onClickCapture, retry } = useOfflineGate();
  const { children, className } = props;
  const {
    active,
    title,
    ownHeading,
    back,
    backToLast,
    phoneEnd,
    phoneBar,
    second,
    fit,
    mascot,
    tab,
  } = offline ? ({ title: 'Meduzellar', ownHeading: true, tab: 'none' } as ShellProps) : props;
  const bare = !offline && (props.bare || props.quietPhone);
  const quiet = !offline && props.quietPhone;
  const unreadTabs = props.unreadChats ?? unreadChats;
  const Content = props.frame && !offline ? 'div' : 'main';
  const router = useRouter();
  const me = useMe();
  const unread = useUnread();
  const phone = usePhone();
  const menuId = useId();
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const toggle = () => setOpen((value) => !value);
  const initials = me === 'loading' ? '' : me.initials;
  const lit = tab ?? (active && phoneTabs.some((item) => item.id === active) ? active : 'menu');

  // ⌘K / Ctrl+K opens the search, as the hint promises.
  useEffect(() => {
    if (props.layer) return;
    function onKey(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        router.push('/search');
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [router, props.layer]);

  const bell = unread ? `Notifications, ${unread} unread` : 'Notifications';
  return (
    <div
      className={`${tokens.app} ${fonts} ${styles.page}`}
      data-shell={props.layer ? 'layer' : 'page'}
      data-fit={fit || undefined}
      data-bare={bare || undefined}
      data-quiet={quiet || undefined}
      onClickCapture={onClickCapture}
    >
      {props.layer ? null : (
        <a href="#content" className={styles.skip}>
          Skip to content
        </a>
      )}
      <header className={styles.header}>
        <Link href="/home" className={styles.logo} aria-label="Meduzellar Home">
          <Image
            src="/brand/welcome/wordmark.webp"
            alt=""
            width={720}
            height={100}
            priority
            unoptimized
            className={styles.word}
          />
          <Image
            src="/art/nr-logo.webp"
            alt=""
            width={96}
            height={48}
            unoptimized
            className={styles.markOnly}
          />
        </Link>
        <nav className={styles.nav} aria-label="Main">
          <ul>
            {destinations.map(({ id, label, href }) => (
              <li key={id}>
                <Link href={href} aria-current={active === id ? 'page' : undefined}>
                  {label}
                  {active === id ? <Wave /> : null}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className={styles.tools}>
          <Link
            href="/search"
            className={styles.searchPill}
            aria-label="Search"
            aria-keyshortcuts="Meta+K Control+K"
          >
            <Icon name="search" size={16} />
            <span>Search</span>
            {/* Drawn by CSS: the shortcut is a hint, not part of the link's name. */}
            <kbd aria-hidden="true" data-keys="⌘K" />
          </Link>
          <Link href="/marketplace" className={styles.tool} aria-label="Wishlist">
            <Icon name="heart" />
          </Link>
          <Link href="/notifications" className={styles.tool} aria-label={bell}>
            <Icon name="bell" />
            {unread ? <span className={styles.count}>{unread}</span> : null}
          </Link>
          <ThemeTrio />
          <div className={styles.me}>
            <button
              type="button"
              className={styles.meTrigger}
              aria-label="Account"
              aria-expanded={open}
              aria-controls={menuId}
              onClick={toggle}
            >
              <span className={styles.avatarSmall} aria-hidden="true">
                {initials || <Icon name="person" size={16} />}
              </span>
              <Icon name="chevronDown" size={14} />
            </button>
            {phone ? null : <AccountMenu id={menuId} open={open} onClose={close} />}
          </div>
        </div>
      </header>
      {second ? <div className={styles.second}>{second}</div> : null}

      <header className={styles.phoneBar}>
        {phoneBar ?? (
          <>
            {back ? (
              <BackLink href={back} last={backToLast} />
            ) : (
              <Image
                src="/art/nr-logo.webp"
                alt=""
                width={96}
                height={48}
                unoptimized
                className={styles.mark}
              />
            )}
            {ownHeading ? <p className={styles.title}>{title}</p> : <h1>{title}</h1>}
            <div className={styles.phoneEnd}>
              {phoneEnd ??
                (back ? null : (
                  <>
                    <Link href="/search" className={styles.tool} aria-label="Search">
                      <Icon name="search" />
                    </Link>
                    <Link href="/notifications" className={styles.tool} aria-label={bell}>
                      <Icon name="bell" />
                      {unread ? <span className={styles.count}>{unread}</span> : null}
                    </Link>
                    <button
                      type="button"
                      className={styles.tool}
                      aria-label="Account"
                      aria-expanded={open}
                      onClick={toggle}
                    >
                      <span className={styles.avatarSmall} aria-hidden="true">
                        {initials || <Icon name="person" size={16} />}
                      </span>
                    </button>
                  </>
                ))}
            </div>
          </>
        )}
      </header>

      {offline ? (
        <main id="content" tabIndex={-1} className={styles.main}>
          <SystemBody kind="offline" onRetry={retry} />
        </main>
      ) : null}
      {/* Kept, not unmounted: drafts and scroll positions survive the interruption. */}
      <Content
        id={offline || props.layer ? undefined : 'content'}
        tabIndex={-1}
        className={`${styles.main} ${className ?? ''}`}
        hidden={offline}
      >
        {children}
      </Content>

      {bare ? null : (
        <nav className={styles.phoneNav} aria-label="Main">
          {phoneTabs.map(({ id, label, href, icon }) => (
            <Link key={id} href={href} aria-current={lit === id ? 'page' : undefined}>
              {lit === id ? <Wave double /> : null}
              <Icon name={icon} size={22} />
              {label}
              {id === 'messages' && unreadTabs ? (
                <span className={styles.count} aria-label={`${unreadTabs} unread chats`}>
                  {unreadTabs}
                </span>
              ) : null}
            </Link>
          ))}
          <button
            type="button"
            aria-expanded={open}
            aria-current={lit === 'menu' ? 'true' : undefined}
            onClick={toggle}
          >
            {lit === 'menu' ? <Wave double /> : null}
            <Icon name="menu" size={22} />
            Menu
          </button>
        </nav>
      )}
      {/* The phone sheet lives outside the desktop header, which phones do not render. */}
      {phone ? <AccountMenu id={menuId} open={open} onClose={close} /> : null}
      {mascot ? (
        <Link href="/ai" className={styles.mascot} aria-label="Open the AI Assistant">
          <Image src="/brand/app/jellyfish.webp" alt="" width={150} height={150} unoptimized />
        </Link>
      ) : null}
      <Toaster />
    </div>
  );
}

/** Tabs of the second desktop row, with an optional link on the right. */
export function SecondNav({
  label,
  current,
  items,
  children,
}: {
  label: string;
  current: string;
  items: {
    id: string;
    label: string;
    href: string;
    count?: number | undefined;
    icon?: IconName | undefined;
  }[];
  children?: ReactNode;
}) {
  return (
    <>
      <nav aria-label={label}>
        {items.map((item) => (
          <Link
            key={item.id}
            href={item.href}
            aria-current={current === item.id ? 'page' : undefined}
          >
            {item.icon ? <Icon name={item.icon} /> : null}
            {item.label}
            {item.count ? <span className={styles.pill}>{item.count}</span> : null}
          </Link>
        ))}
      </nav>
      {children ? <div className={styles.secondEnd}>{children}</div> : null}
    </>
  );
}
