'use client';

/**
 * Settings keeps one address, `/settings`, and picks the screen from the fragment:
 * `#personal/<page>`, `#office/<page>`, or nothing for the start page.
 */
import { useEffect, useSyncExternalStore } from 'react';
import type { IconName } from '../../components/shell/icons';

export const personalPages = [
  { id: 'info', label: 'Personal info', icon: 'person' },
  { id: 'account', label: 'Account', icon: 'building' },
  { id: 'privacy', label: 'Privacy', icon: 'eye' },
  { id: 'security', label: 'Security', icon: 'shield' },
  { id: 'appearance', label: 'Appearance', icon: 'sun' },
  { id: 'notifications', label: 'Notifications', icon: 'bell' },
  { id: 'connected', label: 'Connected accounts', icon: 'link' },
  { id: 'language', label: 'Language', icon: 'compass' },
  { id: 'sessions', label: 'Sessions', icon: 'desktop' },
  { id: 'organization', label: 'Organization', icon: 'people' },
  { id: 'plan', label: 'Plan & usage', icon: 'card' },
  { id: 'help', label: 'Help & support', icon: 'help' },
] as const satisfies readonly { id: string; label: string; icon: IconName }[];

export type PersonalId = (typeof personalPages)[number]['id'];

/** Addresses that older links still use. */
const aliases: Record<string, PersonalId> = {
  devices: 'sessions',
  payments: 'plan',
  ai: 'plan',
  storage: 'account',
  chat: 'privacy',
  calls: 'privacy',
  marketplace: 'account',
};

export type Route =
  { kind: 'index' } | { kind: 'personal'; id: PersonalId } | { kind: 'office'; id: string };

export function routeOf(hash: string): Route {
  const [group, id = ''] = hash.split('/');
  if (group === 'office') return { kind: 'office', id: id || 'workspace' };
  if (group !== 'personal' || !id) return { kind: 'index' };
  const known = personalPages.find((page) => page.id === id)?.id ?? aliases[id];
  return { kind: 'personal', id: known ?? 'info' };
}

/** Settings pages opened from within Settings, so "Back" can return to the one before. */
let opened = 0;

function open(url: URL) {
  if (url.hash === window.location.hash) return;
  if (url.hash) {
    opened += 1;
    window.location.hash = url.hash;
  } else if (opened > 0) {
    opened = 0;
    window.history.back();
  } else {
    window.history.pushState(null, '', url.pathname);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  }
}

function subscribe(listener: () => void) {
  window.addEventListener('hashchange', listener);
  window.addEventListener('popstate', listener);
  return () => {
    window.removeEventListener('hashchange', listener);
    window.removeEventListener('popstate', listener);
  };
}

export function useRoute(): Route {
  const hash = useSyncExternalStore(
    subscribe,
    () => window.location.hash.slice(1),
    () => '',
  );
  // Next's client links move between fragments without telling the page, so links that stay on
  // /settings are followed here instead.
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = (event.target as Element).closest?.<HTMLAnchorElement>('a[href]');
      if (!link || link.target) return;
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin || url.pathname !== '/settings') return;
      event.preventDefault();
      open(url);
    };
    document.addEventListener('click', onClick, true);
    return () => {
      document.removeEventListener('click', onClick, true);
      opened = 0;
    };
  }, []);
  return routeOf(hash);
}
