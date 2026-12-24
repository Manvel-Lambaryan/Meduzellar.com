import type { Metadata } from 'next';
import { NotificationsPage } from './notifications';

export const metadata: Metadata = { title: 'Notifications · Meduzellar' };

export default function Page() {
  return <NotificationsPage />;
}
