'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { ThemeSwitcher } from '../../components/theme/theme';
import { api } from '../(auth)/api';
import { forgetHomeAnimation } from '../home/animation-session';
import { unavailable, useChat } from './chat-state';
import { Icon } from './icons';
import styles from './chat.module.css';

/** Compact global header: original logo, global search, notifications and the account menu. */
export function GlobalHeader() {
  const { announce } = useChat();
  const search = useRef<HTMLInputElement>(null);
  const searchId = useId();

  // ⌘K / Ctrl+K jumps to the global search, as the shortcut hint promises.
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
    announce(unavailable.search);
  }

  return (
    <header className={styles.header}>
      <Link href="/chat" className={styles.logo} aria-label="Meduzellar Chat">
        <Image
          src="/brand/welcome/wordmark.webp"
          alt=""
          width={720}
          height={100}
          priority
          unoptimized
        />
      </Link>
      <p
        className={styles.previewBadge}
        title="Private chats are real. Groups, channels and AI are samples: nothing there is sent or saved."
      >
        Preview<span className={styles.previewDetail}> · groups, channels and AI</span>
      </p>
      <form role="search" className={styles.globalSearch} onSubmit={submit}>
        <label htmlFor={searchId} className={styles.visuallyHidden}>
          Search messages, people, or workspaces
        </label>
        <Icon name="search" />
        <input
          ref={search}
          id={searchId}
          type="search"
          placeholder="Search messages, people, or workspaces…"
          autoComplete="off"
        />
        <kbd aria-hidden="true">⌘K</kbd>
      </form>
      <div className={styles.headerActions}>
        <button
          type="button"
          className={styles.iconButton}
          aria-label="Notifications"
          onClick={() => announce(unavailable.notifications)}
        >
          <Icon name="bell" />
        </button>
        <AccountMenu />
      </div>
    </header>
  );
}

function AccountMenu() {
  const router = useRouter();
  const { announce } = useChat();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menuId = useId();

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
        <span className={styles.accountAvatar} aria-hidden="true">
          <Icon name="user" />
          <span className={styles.presence} />
        </span>
        <span className={styles.visuallyHidden}>Account</span>
        <Icon name="chevronDown" className={styles.chevron} />
      </button>
      <div id={menuId} className={styles.accountPanel} hidden={!open}>
        <p className={styles.accountTitle}>Your account</p>
        <ThemeSwitcher className={styles.themeSwitch} />
        <button
          type="button"
          className={styles.menuItem}
          onClick={() => {
            setOpen(false);
            announce('Settings are coming soon.');
          }}
        >
          <Icon name="settings" />
          Settings
        </button>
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
