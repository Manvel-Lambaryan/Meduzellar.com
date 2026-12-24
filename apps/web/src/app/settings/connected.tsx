'use client';

/**
 * GitHub and LinkedIn for the professional profile. Both are preview flows with the same sample
 * accounts as the profile editor; no real account is connected.
 */
import { Icon } from '../../components/shell/icons';
import { Button, LinkButton, Tag } from '../../components/shell/ui';
import { toast } from '../../components/shell/toast';
import { myProfile } from '../../demo/profiles';
import { PanelHead, PreviewNote } from './panel';
import type { Account } from './source';
import s from './settings.module.css';

export function Connected({ account }: { account: Account }) {
  const profile = myProfile.use();
  const rows = [
    {
      id: 'github',
      name: 'GitHub',
      text: 'Show public repositories on your profile.',
      mark: <Icon name="branch" size={20} />,
      connected: profile.repositories !== null,
      action: { label: 'Connect', href: '/network/me/github' },
      disconnect: () => myProfile.set({ repositories: null }),
    },
    {
      id: 'linkedin',
      name: 'LinkedIn',
      text: 'Import experience, education and skills.',
      mark: <b>in</b>,
      connected: profile.linkedin !== null,
      action: { label: 'Import profile', href: '/network/me/linkedin' },
      disconnect: () => myProfile.set({ linkedin: null }),
    },
  ];
  return (
    <>
      <PanelHead
        title="Connected accounts"
        text="Optional. You choose what gets imported, and you can disconnect any time."
      />
      <ul className={`${s.rows} ${s.accounts}`}>
        {rows.map((row) => (
          <li key={row.id}>
            <span className={s.mark} aria-hidden="true">
              {row.mark}
            </span>
            <div>
              <strong>{row.name}</strong>
              <p>{row.text}</p>
            </div>
            <Tag tone={row.connected ? 'ok' : 'plain'} className={s.state}>
              {row.connected ? 'Connected' : 'Not connected'}
            </Tag>
            {row.connected ? (
              <Button
                className={s.rowButton}
                onClick={() => {
                  row.disconnect();
                  toast(`${row.name} disconnected.`);
                }}
              >
                Disconnect
              </Button>
            ) : (
              <LinkButton href={row.action.href} className={s.rowButton}>
                {row.action.label}
              </LinkButton>
            )}
          </li>
        ))}
      </ul>
      {account.kind === 'live' && <PreviewNote />}
    </>
  );
}
