'use client';

/**
 * The Shop Studio's own frame (PDF 10.1–10.10): a slim header, the eight tools as tabs on
 * desktop and as chips on phones, and the phone's bottom bar.
 */
import Image from 'next/image';
import Link from 'next/link';
import { useCallback, useId, useState, type ReactNode } from 'react';
import { useMe } from '../../../components/shell/account';
import { AccountMenu, usePhone } from '../../../components/shell/account-menu';
import { BackLink } from '../../../components/shell/app-shell';
import { fonts } from '../../../components/shell/fonts';
import { Icon } from '../../../components/shell/icons';
import tokens from '../../../components/shell/tokens.module.css';
import { Toaster } from '../../../components/shell/toast';
import { BottomBar, cx } from '../../../components/shell/ui';
import styles from './frame.module.css';

export const tabs = [
  { id: 'overview', label: 'Overview' },
  { id: 'pages', label: 'Pages' },
  { id: 'builder', label: 'Visual Builder' },
  { id: 'developer', label: 'Developer' },
  { id: 'media', label: 'Media Library' },
  { id: 'animations', label: 'Animations' },
  { id: 'versions', label: 'Versions' },
  { id: 'settings', label: 'Settings' },
] as const;
export type TabId = (typeof tabs)[number]['id'];

export const tabHref = (id: TabId) => `/seller/shop?view=${id}`;

export type StudioStatus = { label: string; tone: 'ok' | 'warn' };

export type FrameProps = {
  tab: TabId;
  /** The shop's name, shown beside the logo. */
  name: string;
  live: { label: string; on: boolean };
  status?: StudioStatus | undefined;
  /** Desktop header buttons, before the avatar. */
  actions?: ReactNode;
  phone: {
    title: string;
    sub?: string | undefined;
    actions?: ReactNode;
    /** Where the arrow goes when there is no earlier screen. */
    back: string;
  };
  /** Right end of the desktop tab row. */
  tabsEnd?: ReactNode;
  /** The tool chips of the phone; the builder and the preview have their own page chips. */
  chips?: boolean | undefined;
  /** The phone's fixed bottom bar. */
  bottom?: ReactNode;
  /** One screen whose panes scroll: on desktop, or everywhere. */
  fit?: 'desktop' | 'all' | undefined;
  children: ReactNode;
};

function Account() {
  const me = useMe();
  const phone = usePhone();
  const menuId = useId();
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  return (
    <div className={styles.me}>
      <button
        type="button"
        aria-label="Account"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((value) => !value)}
      >
        <span aria-hidden="true">
          {me === 'loading' ? '' : me.initials || <Icon name="person" size={16} />}
        </span>
      </button>
      {phone ? null : <AccountMenu id={menuId} open={open} onClose={close} />}
    </div>
  );
}

export function StudioFrame({
  tab,
  name,
  live,
  status,
  actions,
  phone,
  tabsEnd,
  chips = true,
  bottom,
  fit,
  children,
}: FrameProps) {
  const at = tabs.findIndex((item) => item.id === tab);
  // The phone's row starts with the tool before the open one.
  const start = Math.max(0, at - 1);
  const rotated = [...tabs.slice(start), ...tabs.slice(0, start)];
  return (
    <div className={cx(tokens.app, fonts, styles.studio)} data-fit={fit}>
      <a href="#content" className={styles.skip}>
        Skip to content
      </a>

      <header className={styles.header}>
        <Link href="/home" className={styles.logo} aria-label="Meduzellar Home">
          <Image src="/art/nr-logo.webp" alt="" width={96} height={48} unoptimized />
        </Link>
        <Link href="/seller" className={styles.workspace}>
          <Icon name="back" size={16} />
          Seller workspace
        </Link>
        <p className={styles.shop}>
          <strong>{name}</strong>
          <span>Shop Studio</span>
        </p>
        <span className={styles.live} data-on={live.on || undefined}>
          {live.label}
        </span>
        {status ? (
          <span className={styles.status} data-tone={status.tone}>
            {status.label}
          </span>
        ) : null}
        <div className={styles.actions}>
          {actions}
          <Account />
        </div>
      </header>

      <div className={styles.tabs}>
        <nav aria-label="Shop Studio">
          {tabs.map((item) => (
            <Link
              key={item.id}
              href={tabHref(item.id)}
              aria-current={item.id === tab ? 'page' : undefined}
              scroll={false}
            >
              {item.label}
            </Link>
          ))}
        </nav>
        {tabsEnd ? <div className={styles.tabsEnd}>{tabsEnd}</div> : null}
      </div>

      <header className={styles.phoneBar}>
        <BackLink href={phone.back} last />
        <p aria-hidden="true">
          <strong>{phone.title}</strong>
          {phone.sub ? <span>{phone.sub}</span> : null}
        </p>
        <div className={styles.phoneActions}>{phone.actions}</div>
      </header>
      {chips ? (
        <nav className={styles.chips} aria-label="Shop Studio tools">
          {rotated.map((item) => (
            <Link
              key={item.id}
              href={tabHref(item.id)}
              aria-current={item.id === tab ? 'page' : undefined}
              scroll={false}
            >
              {item.label}
            </Link>
          ))}
        </nav>
      ) : null}

      <main id="content" tabIndex={-1} className={styles.main}>
        {children}
      </main>
      {bottom ? <BottomBar>{bottom}</BottomBar> : null}
      <Toaster />
    </div>
  );
}
