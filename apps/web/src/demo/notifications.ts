import { createStore } from './store';

export type NotificationFilter = 'Jobs' | 'Messages' | 'Marketplace' | 'Mentions' | 'System';

export type Notice = {
  id: string;
  kind: NotificationFilter;
  icon: 'chats' | 'briefcase' | 'download' | 'comment' | 'shield' | 'box' | 'info';
  title: string;
  text: string;
  when: string;
  href: string;
};

export const notices: Notice[] = [
  {
    id: 'leo-message',
    kind: 'Messages',
    icon: 'chats',
    title: 'Leo Kim sent you a message',
    text: '“Sure, sending it now.”',
    when: '6 min ago',
    href: '/chat/leo-kim',
  },
  {
    id: 'interview',
    kind: 'Jobs',
    icon: 'briefcase',
    title: 'Your application moved to Interview',
    text: 'Lumen Labs invited you to an interview for Mobile Developer.',
    when: '1 h ago',
    href: '/jobs/applications',
  },
  {
    id: 'download',
    kind: 'Marketplace',
    icon: 'download',
    title: 'Purchase ready to download',
    text: 'Aurora Dashboard Kit is available in your library.',
    when: '3 h ago',
    href: '/marketplace',
  },
  {
    id: 'mention',
    kind: 'Mentions',
    icon: 'comment',
    title: 'Ani Melkonyan mentioned you in a post',
    text: '“Great teardown of the checkout flow, @mira.tester.”',
    when: 'Yesterday',
    href: '/network/profiles/ani-melkonyan',
  },
  {
    id: 'sign-in',
    kind: 'System',
    icon: 'shield',
    title: 'New sign-in on a Windows device',
    text: 'If this was not you, review your sessions.',
    when: 'Yesterday',
    href: '/settings#personal/sessions',
  },
  {
    id: 'job-match',
    kind: 'Jobs',
    icon: 'briefcase',
    title: '3 new jobs match “Product Designer”',
    text: 'Kestrel Studio, Northline Software and one more.',
    when: 'Dec 14',
    href: '/jobs',
  },
  {
    id: 'price',
    kind: 'Marketplace',
    icon: 'box',
    title: 'A product you saved changed its price',
    text: 'Signal Charts Plugin is now $19.00.',
    when: 'Dec 13',
    href: '/marketplace',
  },
  {
    id: 'terms',
    kind: 'System',
    icon: 'info',
    title: 'Terms update',
    text: 'We updated the Terms of Service. No action is needed.',
    when: 'Dec 10',
    href: '/terms',
  },
];

export const inbox = createStore('notifications', {
  unread: ['leo-message', 'interview', 'download'] as string[],
});

export const useUnread = () => inbox.use().unread.length;
export const markRead = (id: string) =>
  inbox.set(({ unread }) => ({ unread: unread.filter((other) => other !== id) }));
export const markAllRead = () => inbox.set({ unread: [] });
