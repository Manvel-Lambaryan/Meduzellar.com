'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { api } from '../../app/(auth)/api';
import { forgetHomeAnimation } from '../../app/home/animation-session';
import { forgetAssistant, useAllowance } from '../../app/(app)/ai/conversations';
import { useInvitationNote } from '../../demo/jobs';
import { useMissedCallNote } from '../../demo/calls';
import { themes, useTheme, type Theme } from '../theme/theme';
import { useAppliedTheme } from './applied-theme';
import { forgetMe, settingsHref, useMe, type Me } from './account';
import { fonts } from './fonts';
import { Icon, type IconName } from './icons';
import { toast } from './toast';
import styles from './account-menu.module.css';
import tokens from './tokens.module.css';

/** The phone composition starts below this width, everywhere in the signed-in product. */
export const phoneQuery = '(max-width: 63.99rem)';

export function usePhone() {
  return useSyncExternalStore(
    (listener) => {
      const query = window.matchMedia(phoneQuery);
      query.addEventListener('change', listener);
      return () => query.removeEventListener('change', listener);
    },
    () => window.matchMedia(phoneQuery).matches,
    () => false,
  );
}

const themeNames: Record<Theme, string> = { light: 'Light', dark: 'Dark', midnight: 'Midnight' };
const themeIcons: Record<Theme, IconName> = { light: 'sun', dark: 'moon', midnight: 'moonStar' };

function useSignOut() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function signOut() {
    if (busy) return;
    setBusy(true);
    const result = await api('sessions/current', { method: 'DELETE' });
    // 401: the session had already ended, which is what signing out wants.
    if (result.ok || result.status === 401) {
      forgetHomeAnimation();
      forgetAssistant();
      forgetMe();
      router.replace('/login');
      return;
    }
    setBusy(false);
    toast('We couldn’t sign you out. Check your connection and try again.');
  }
  return { busy, signOut: () => void signOut() };
}

function Identity({ me }: { me: Me | 'loading' }) {
  const loading = me === 'loading';
  const name = loading ? '' : (me.name ?? 'Your account');
  return (
    <div
      className={styles.identity}
      data-testid="account-identity"
      aria-busy={loading || undefined}
    >
      <span className={styles.avatar} aria-hidden="true">
        {loading ? null : me.initials || <Icon name="person" size={20} />}
      </span>
      <span className={styles.who}>
        <span className={styles.name} title={name || undefined}>
          {loading ? <span className={tokens.unseen}>Loading your account…</span> : name}
        </span>
        {loading ? null : (
          <span className={styles.meta}>
            {me.username ? `@${me.username}, ` : ''}
            Free plan
          </span>
        )}
      </span>
    </div>
  );
}

/** My Library belongs to the buyer Marketplace, which has no library page in this version yet. */
const noLibrary = () => toast('My Library isn’t available yet.');

type Props = { id: string; open: boolean; onClose: () => void };

/**
 * The account menu behind the avatar: a dropdown next to it on desktop, a full "Menu" sheet on
 * phones. Render it inside the positioned element that holds the trigger. Escape, an outside
 * click and every choice close it; focus goes back to whatever opened it.
 */
export function AccountMenu({ id, open, onClose }: Props) {
  const phone = usePhone();
  return phone ? (
    <MenuSheet id={id} open={open} onClose={onClose} />
  ) : (
    <Dropdown id={id} open={open} onClose={onClose} />
  );
}

function Dropdown({ id, open, onClose }: Props) {
  const me = useMe();
  const panel = useRef<HTMLDivElement>(null);
  const { busy, signOut } = useSignOut();
  const router = useRouter();

  useEffect(() => {
    if (!open) return;
    const root = panel.current?.parentElement;
    const trigger = root?.querySelector('button');
    function onPointer(event: PointerEvent) {
      if (!root?.contains(event.target as Node)) onClose();
    }
    function onKey(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      // This Escape is spent here: a call screen around the menu must stay open.
      event.preventDefault();
      onClose();
      trigger?.focus();
    }
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  const settings = () => {
    onClose();
    const href = settingsHref();
    if (window.location.pathname === '/settings') window.location.hash = href.split('#')[1] ?? '';
    else router.push(href);
  };

  return (
    <div
      ref={panel}
      id={id}
      hidden={!open}
      className={`${tokens.app} ${fonts} ${styles.dropdown}`}
      data-testid="account-menu"
    >
      <Identity me={me} />
      <hr />
      <Link href="/network/me" className={styles.entry} onClick={onClose}>
        Profile <small>Your professional identity</small>
      </Link>
      <button type="button" className={styles.entry} onClick={settings}>
        Personal Settings <small>Account, security and privacy</small>
      </button>
      <Link href="/seller/products" className={styles.entry} onClick={onClose}>
        My Products <small>Manage what you sell</small>
      </Link>
      <Link href="/seller/shop" className={styles.entry} onClick={onClose}>
        My Shop <small>Design your storefront in Shop Studio</small>
      </Link>
      <button
        type="button"
        className={styles.entry}
        onClick={() => {
          onClose();
          noLibrary();
        }}
      >
        My Library <small>Products you bought</small>
      </button>
      <hr />
      <div className={styles.foot}>
        <Link href="/settings#personal/plan" onClick={onClose}>
          Plan &amp; Usage
        </Link>
        <Link href="/settings#personal/help" onClick={onClose}>
          Help &amp; Support
        </Link>
        <button type="button" onClick={signOut} aria-disabled={busy || undefined}>
          {busy ? 'Signing out…' : 'Sign Out'}
        </button>
      </div>
    </div>
  );
}

function MenuSheet({ id, open, onClose }: Props) {
  const me = useMe();
  const dialog = useRef<HTMLDialogElement>(null);
  const { theme, selectTheme } = useTheme();
  const current = useAppliedTheme(theme);
  const { busy, signOut } = useSignOut();
  const invitation = useInvitationNote();
  const missed = useMissedCallNote();
  const allowance = useAllowance(open);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    else if (!open && element.open) element.close();
  }, [open]);

  const rows: [IconName, string, string | null, string | null][][] = [
    [
      ['briefcase', 'Jobs & Recruitment', invitation, '/jobs'],
      ['calls', 'Calls & Meetings', missed, '/calls'],
      [
        'jellyfish',
        'AI Assistant',
        allowance ? `${allowance.remaining} of ${allowance.limit} messages left` : null,
        '/ai',
      ],
    ],
    [
      // As on desktop, an Office account opens on its workspace.
      ['gear', 'Personal Settings', null, settingsHref()],
      ['box', 'My Products', null, '/seller/products'],
      ['building', 'My Shop', 'Shop Studio', '/seller/shop'],
      ['download', 'My Library', null, null],
      ['card', 'Plan & Usage', null, '/settings#personal/plan'],
      ['help', 'Help & Support', null, '/settings#personal/help'],
    ],
  ];

  return (
    <dialog
      ref={dialog}
      id={id}
      className={`${tokens.app} ${fonts} ${styles.sheet}`}
      aria-label="Menu"
      data-testid="account-menu"
      onClose={onClose}
      onClick={(event) => {
        // Only the backdrop is the dialog element itself.
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className={styles.scroll}>
        <header className={styles.top}>
          <h2>Menu</h2>
          <button type="button" aria-label="Close" onClick={onClose}>
            <Icon name="close" size={20} />
          </button>
        </header>
        <div className={styles.whoRow}>
          <Identity me={me} />
          <Link href="/network/me" className={styles.profile} onClick={onClose}>
            Profile
          </Link>
        </div>
        {rows.map((group) => (
          <ul key={group[0]![1]} className={styles.group}>
            {group.map(([icon, label, detail, href]) => {
              const body = (
                <>
                  <span className={styles.tile}>
                    <Icon name={icon} />
                  </span>
                  <span className={styles.rowText}>
                    {label}
                    {detail ? <small>{detail}</small> : null}
                  </span>
                  <Icon name="chevronRight" size={16} className={styles.go} />
                </>
              );
              return (
                <li key={label}>
                  {href ? (
                    <Link href={href} className={styles.row} onClick={onClose}>
                      {body}
                    </Link>
                  ) : (
                    <button
                      type="button"
                      className={styles.row}
                      onClick={() => {
                        onClose();
                        noLibrary();
                      }}
                    >
                      {body}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        ))}
        <div className={styles.themes} role="group" aria-label="Color theme">
          <h3>Theme</h3>
          <div>
            {themes.map((option) => (
              <button
                key={option}
                type="button"
                aria-label={`${themeNames[option]} mode`}
                title={`${themeNames[option]} mode`}
                aria-pressed={current === option}
                onClick={(event) => selectTheme(option, event.currentTarget)}
              >
                <Icon name={themeIcons[option]} size={16} />
                {themeNames[option]}
              </button>
            ))}
          </div>
        </div>
        <button
          type="button"
          className={styles.signOut}
          onClick={signOut}
          aria-disabled={busy || undefined}
        >
          {busy ? 'Signing out…' : 'Sign Out'}
        </button>
      </div>
    </dialog>
  );
}
