'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Icon, type IconName } from './icons';
import styles from './chat.module.css';

const destinations: { label: string; icon: IconName; href: string }[] = [
  { label: 'Home', icon: 'home', href: '/home' },
  { label: 'Messages', icon: 'chats', href: '/chat' },
  { label: 'Calls', icon: 'phone', href: '/calls' },
  { label: 'Meetings', icon: 'calendar', href: '/calls?view=meetings' },
  { label: 'AI Assistant', icon: 'jellyfish', href: '/ai' },
];

/** The left column of the messaging screen: the sections a conversation leads to. */
export function NavigationRail() {
  const pathname = usePathname();
  return (
    <nav className={styles.rail} aria-label="Meduzellar">
      <ul>
        {destinations.map((destination) => (
          <li key={destination.label}>
            <Link
              href={destination.href}
              className={styles.railItem}
              aria-current={
                destination.label === 'Messages' && pathname.startsWith('/chat')
                  ? 'page'
                  : undefined
              }
            >
              <Icon name={destination.icon} />
              <span className={styles.railLabel}>{destination.label}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
