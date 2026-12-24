'use client';

/** The narrow left column of the communication screens (Calls, Meetings). */
import Link from 'next/link';
import { Icon, type IconName } from './icons';
import styles from './section-rail.module.css';

const sections: { id: string; label: string; icon: IconName; href: string }[] = [
  { id: 'home', label: 'Home', icon: 'home', href: '/home' },
  { id: 'messages', label: 'Messages', icon: 'chats', href: '/chat' },
  { id: 'calls', label: 'Calls', icon: 'phone', href: '/calls' },
  { id: 'meetings', label: 'Meetings', icon: 'calendar', href: '/calls?view=meetings' },
  { id: 'ai', label: 'AI Assistant', icon: 'jellyfish', href: '/ai' },
];

export function SectionRail({ current }: { current: string }) {
  return (
    <nav className={styles.rail} aria-label="Meduzellar">
      <ul>
        {sections.map((section) => (
          <li key={section.id}>
            <Link href={section.href} aria-current={current === section.id ? 'page' : undefined}>
              <Icon name={section.icon} size={20} />
              <span>{section.label}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
