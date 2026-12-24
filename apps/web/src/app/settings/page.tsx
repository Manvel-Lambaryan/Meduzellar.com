'use client';

import { useEffect, useRef } from 'react';
import type { AccountStatus } from '../(auth)/api';
import { useMe } from '../../components/shell/account';
import { useAppliedTheme } from '../../components/shell/applied-theme';
import { AppShell } from '../../components/shell/app-shell';
import { Icon } from '../../components/shell/icons';
import { Avatar } from '../../components/shell/ui';
import { ThemeProvider, useTheme } from '../../components/theme/theme';
import { organization } from '../../demo/organization';
import { sampleDevices, settingsStore } from '../../demo/settings';
import { AccountPanel } from './account';
import { Appearance, themeCards } from './appearance';
import { Connected } from './connected';
import { Help } from './help';
import { PersonalInfo } from './info';
import { Language } from './language';
import { NotificationSettings } from './notifications';
import { Office, officeTitle } from './office';
import { SampleOffice } from './office-sample';
import { Organization } from './organization';
import { Loading, Problem } from './parts';
import { Plan } from './plan';
import { Privacy } from './privacy';
import { personalPages, useRoute, type PersonalId, type Route } from './routes';
import { Security } from './security';
import { Sessions } from './sessions';
import { useSource, type Account } from './source';
import s from './settings.module.css';

const panels: Record<PersonalId, (account: Account) => React.ReactNode> = {
  info: (account) => <PersonalInfo account={account} />,
  account: (account) => <AccountPanel account={account} />,
  privacy: (account) => <Privacy account={account} />,
  security: (account) => <Security account={account} />,
  appearance: () => <Appearance />,
  notifications: (account) => <NotificationSettings account={account} />,
  connected: (account) => <Connected account={account} />,
  language: (account) => <Language account={account} />,
  sessions: (account) => <Sessions account={account} />,
  organization: (account) => <Organization account={account} />,
  plan: (account) => <Plan account={account} />,
  help: () => <Help />,
};

/** The start page of phones: every screen with a line about it. */
function Index({ sample }: { sample: boolean }) {
  const me = useMe();
  const signedIn = sampleDevices.desk.length - settingsStore.use().signedOut.length;
  const { theme } = useTheme();
  const current = useAppliedTheme(theme);
  const org = organization.use();
  const name = me === 'loading' ? '' : (me.name ?? 'Your account');
  const lines: Record<Exclude<PersonalId, 'info'>, string> = {
    account: 'Workspaces, export, closure',
    privacy: 'Who sees your profile and CV',
    security: 'Two-step sign-in, password',
    appearance: themeCards.find((card) => card.id === current)?.name ?? '',
    notifications: 'What reaches you',
    connected: 'GitHub, LinkedIn',
    language: 'English',
    sessions: sample ? `${signedIn} ${signedIn === 1 ? 'device' : 'devices'}` : 'Devices signed in',
    organization: sample ? `${org.name} members` : 'Members and roles',
    plan: 'Free plan',
    help: 'Questions and support tickets',
  };
  return (
    <ul className={s.index}>
      <li>
        <a href="#personal/info" className={s.indexPerson}>
          <Avatar
            face={{ initials: me === 'loading' ? '' : me.initials, tone: 'blue' }}
            size={56}
          />
          <span>
            <strong>{name}</strong>
            <span>Personal info and professional profile</span>
          </span>
          <Icon name="chevronRight" size={16} />
        </a>
      </li>
      {personalPages.slice(1).map((page) => (
        <li key={page.id} data-gap={page.id === 'plan' || undefined}>
          <a href={`#personal/${page.id}`}>
            <Icon name={page.icon} size={20} />
            <span>
              <strong>{page.label}</strong>
              <span>{lines[page.id as Exclude<PersonalId, 'info'>]}</span>
            </span>
            <Icon name="chevronRight" size={16} />
          </a>
        </li>
      ))}
    </ul>
  );
}

function SideNav({ current }: { current: PersonalId }) {
  return (
    <nav className={s.side} aria-label="Settings">
      <p>Personal settings</p>
      <ul>
        {personalPages.map((page) => (
          <li key={page.id} data-gap={page.id === 'plan' || undefined}>
            <a
              href={`#personal/${page.id}`}
              aria-current={page.id === current ? 'page' : undefined}
            >
              <Icon name={page.icon} />
              {page.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

const keyOf = (route: Route) => (route.kind === 'index' ? '' : `${route.kind}/${route.id}`);

function SettingsScreen() {
  const route = useRoute();
  const status = useSource<AccountStatus>('/api/v1/auth/account');
  const panel = useRef<HTMLDivElement>(null);
  const key = keyOf(route);
  const shown = useRef<string | null>(null);

  // A newly chosen screen starts at its top, with focus on it.
  useEffect(() => {
    if (shown.current !== null && shown.current !== key) {
      window.scrollTo(0, 0);
      (panel.current ?? document.getElementById('content'))?.focus({ preventScroll: true });
    }
    shown.current = key;
  }, [key]);

  const page = route.kind === 'personal' ? route.id : 'info';
  const wide = route.kind === 'personal' && (route.id === 'plan' || route.id === 'help');
  const title =
    route.kind === 'index'
      ? 'Personal Settings'
      : route.kind === 'office'
        ? officeTitle(route.id)
        : personalPages.find((item) => item.id === route.id)!.label;

  const account: Account | null =
    status.state.kind === 'live'
      ? { kind: 'live', status: status.state.data, reload: status.reload }
      : status.state.kind === 'sample'
        ? { kind: 'sample' }
        : null;

  // The organization screens of the preview account bring their own header and bars.
  if (route.kind === 'office' && account?.kind === 'sample') return <SampleOffice id={route.id} />;

  return (
    <AppShell
      title={title}
      back={route.kind === 'index' ? '/home' : '/settings'}
      backToLast={route.kind === 'index'}
      bare
    >
      <div
        className={s.frame}
        data-view={route.kind}
        data-wide={wide || route.kind === 'office' || undefined}
      >
        {!wide && route.kind !== 'office' && <SideNav current={page} />}
        {route.kind === 'index' && <Index sample={account?.kind === 'sample'} />}
        <div key={key} ref={panel} className={s.panel} data-page={page} tabIndex={-1}>
          {status.state.kind === 'error' ? (
            <Problem
              error={status.state.error}
              status={status.state.status}
              retry={status.reload}
            />
          ) : !account ? (
            <Loading />
          ) : route.kind === 'office' ? (
            <Office id={route.id} />
          ) : (
            panels[page](account)
          )}
        </div>
      </div>
    </AppShell>
  );
}

export default function Settings() {
  return (
    <ThemeProvider>
      <SettingsScreen />
    </ThemeProvider>
  );
}
