'use client';

/** What reaches a person. No delivery service reads these yet, so they stay in this browser. */
import { Switch } from '../../components/shell/ui';
import { settingsStore, type NotificationKey } from '../../demo/settings';
import { PanelHead, PreviewNote, Setting } from './panel';
import type { Account } from './source';
import s from './settings.module.css';

const choices: { key: NotificationKey; title: string; text: string }[] = [
  { key: 'mentions', title: 'Mentions', text: 'When someone mentions you in a post or comment.' },
  { key: 'messages', title: 'Messages', text: 'New messages and missed calls.' },
  {
    key: 'applications',
    title: 'Application updates',
    text: 'When an employer moves your application.',
  },
  { key: 'orders', title: 'Marketplace orders', text: 'Purchases, sales and license changes.' },
  { key: 'products', title: 'Product updates', text: 'New versions of products you bought.' },
  { key: 'digest', title: 'Weekly digest', text: 'A short email each Monday.' },
];

export function NotificationSettings({ account }: { account: Account }) {
  const { notifications } = settingsStore.use();
  return (
    <>
      <PanelHead title="Notifications" text="Choose what reaches you." />
      <ul className={s.rows}>
        {choices.map(({ key, title, text }) => (
          <Setting key={key} title={title} text={text}>
            <Switch
              label={title}
              checked={notifications[key]}
              onChange={(value) =>
                settingsStore.set({ notifications: { ...notifications, [key]: value } })
              }
            />
          </Setting>
        ))}
      </ul>
      {account.kind === 'live' && <PreviewNote />}
    </>
  );
}
