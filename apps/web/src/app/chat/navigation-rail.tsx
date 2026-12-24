'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useOpenSettings } from '../../components/site-header/site-header';
import { useChat } from './chat-state';
import { Icon, type IconName } from './icons';
import styles from './chat.module.css';

type Destination = {
  label: string;
  icon: IconName;
  /** Only destinations that exist get a link; the others say they are coming. */
  href?: string;
  action?: () => void;
  /** Also shown in the mobile bottom bar. */
  mobile?: boolean;
  isCurrent?: (pathname: string) => boolean;
};

const destinations: Destination[] = [
  // The Home Page prototype (MA-DEC-023).
  { label: 'Home', icon: 'home', href: '/home', mobile: true },
  { label: 'Marketplace', icon: 'store' },
  { label: 'Jobs', icon: 'briefcase' },
  {
    label: 'Chat',
    icon: 'chat',
    href: '/chat',
    mobile: true,
    isCurrent: (pathname) => pathname.startsWith('/chat') && pathname !== '/chat/meduzellar-ai',
  },
  { label: 'Calls', icon: 'phone', mobile: true },
  { label: 'Meetings', icon: 'calendar' },
  {
    label: 'AI Assistant',
    icon: 'sparkle',
    href: '/chat/meduzellar-ai',
    mobile: true,
    isCurrent: (pathname) => pathname === '/chat/meduzellar-ai',
  },
];

export function NavigationRail() {
  const pathname = usePathname();
  const openSettings = useOpenSettings();
  const { announce } = useChat();

  function item(destination: Destination) {
    const current = destination.isCurrent?.(pathname) ?? false;
    const content = (
      <>
        <Icon name={destination.icon} />
        <span className={styles.railLabel}>{destination.label}</span>
      </>
    );
    return (
      <li key={destination.label} data-mobile={destination.mobile || undefined}>
        {destination.href ? (
          <Link
            href={destination.href}
            className={styles.railItem}
            aria-current={current ? 'page' : undefined}
            title={destination.label}
          >
            {content}
          </Link>
        ) : (
          <button
            type="button"
            className={styles.railItem}
            aria-disabled={destination.action ? undefined : true}
            title={destination.action ? destination.label : `${destination.label} (coming soon)`}
            onClick={destination.action ?? (() => announce(`${destination.label} is coming soon.`))}
          >
            {content}
          </button>
        )}
      </li>
    );
  }

  return (
    <nav className={styles.rail} aria-label="Meduzellar">
      <ul>{destinations.map(item)}</ul>
      <ul className={styles.railEnd}>
        {item({ label: 'Settings', icon: 'settings', mobile: true, action: openSettings })}
      </ul>
    </nav>
  );
}
