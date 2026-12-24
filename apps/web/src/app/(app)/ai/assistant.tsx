'use client';

/**
 * The AI Assistant (PDF section 8). Google Gemini answers through Meduzellar's API
 * (MA-DEC-043); the history stays in this browser.
 */
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useCalls } from '../../../components/calls/call-provider';
import { usePhone } from '../../../components/shell/account-menu';
import { AppShell } from '../../../components/shell/app-shell';
import { Icon } from '../../../components/shell/icons';
import { Dialog, IconButton, LinkButton } from '../../../components/shell/ui';
import { useTheme } from '../../../components/theme/theme';
import { attachActionHost } from './actions';
import { Composer } from './composer';
import {
  newConversation,
  openAssistant,
  openConversation,
  starters,
  useAssistant,
} from './conversations';
import { History } from './history';
import { disclosure, planHref, Thread } from './thread';
import styles from './assistant.module.css';

export function Assistant() {
  const state = useAssistant();
  const phone = usePhone();
  const router = useRouter();
  const params = useSearchParams();
  const [settings, setSettings] = useState(false);
  const [history, setHistory] = useState(false);
  const asked = params.get('c');
  const start = params.get('start');
  const { loaded, status } = state;
  const calls = useCalls();
  const { selectTheme } = useTheme();
  const latest = useRef({ calls, selectTheme });
  useLayoutEffect(() => {
    latest.current = { calls, selectTheme };
  });

  // While this page is on screen, the actions it shows can open pages, call and change theme.
  useEffect(
    () =>
      attachActionHost({
        navigate: (href) => router.push(href),
        calls: () => latest.current.calls,
        setTheme: (theme) => latest.current.selectTheme(theme),
      }),
    [router],
  );
  useEffect(() => void openAssistant(), []);
  // Once the history is read: a starting point, or a conversation asked for by the address.
  useEffect(() => {
    if (!loaded) return;
    if (start) {
      const starter = starters.find((entry) => entry.id === start);
      if (starter) newConversation(starter.draft);
      router.replace('/ai');
    } else if (asked) openConversation(asked);
  }, [loaded, asked, start, router]);

  const current = loaded
    ? state.conversations.find((entry) => entry.id === state.current)
    : undefined;
  const title = current?.title ?? 'New conversation';
  const service = typeof status === 'object' && status.configured ? status : null;
  const provider =
    status === 'loading'
      ? 'Connecting…'
      : status === 'unavailable'
        ? 'Unavailable'
        : status.configured
          ? 'Google Gemini'
          : 'Not set up';
  const thread = current ? (
    <Thread key={current.id} conversation={current} />
  ) : (
    <div className={styles.scroll} aria-busy="true" />
  );

  const studio = typeof status === 'object' ? status : null;
  const settingsDialog = (
    <Dialog
      open={settings}
      onClose={() => setSettings(false)}
      title="Assistant settings"
      footer={
        <>
          {studio?.studio ? <LinkButton href="/ai-studio">AI Studio</LinkButton> : null}
          <LinkButton href={planHref}>Plan &amp; usage</LinkButton>
        </>
      }
    >
      <p>
        {studio?.name ? `${studio.name} is Meduzellar’s assistant. ` : ''}Google Gemini, a model
        made by Google, writes the answers. Meduzellar didn’t create or train it.
        {studio ? ` Model: ${studio.model}.` : ''}
      </p>
      {studio?.name !== undefined ? (
        <p>
          When you rate or report an answer, that question and answer are sent to the Meduzellar
          team. Actions such as sending a message or calling always ask you first.
        </p>
      ) : null}
      <p>
        Your conversations are kept only in this browser and are removed when you sign out.
        Meduzellar passes the text to Google and doesn’t store it.
      </p>
      <p>
        On Google’s free tier, what you send and the answers may be used to improve Google’s
        products and may be read by human reviewers. Don’t enter personal or confidential
        information.{' '}
        <a
          className={styles.terms}
          href="https://ai.google.dev/gemini-api/terms"
          target="_blank"
          rel="noopener noreferrer"
        >
          Gemini API terms
        </a>
      </p>
    </Dialog>
  );

  if (phone)
    return (
      <AppShell
        active="ai"
        title="AI Assistant"
        back="/home"
        backToLast
        bare
        fit
        frame
        phoneEnd={
          <>
            <IconButton
              icon="history"
              label="Conversation history"
              size={20}
              onClick={() => setHistory(true)}
            />
            <IconButton
              icon="plus"
              label="New conversation"
              size={20}
              onClick={() => newConversation()}
            />
          </>
        }
      >
        <main className={styles.phone}>
          <header className={styles.phoneHead}>
            <h2>{title}</h2>
            <span>
              <Icon name="info" size={14} />
              {provider}
            </span>
            <IconButton
              icon="sliders"
              label="Assistant settings"
              onClick={() => setSettings(true)}
            />
          </header>
          {thread}
          <footer className={styles.dock}>
            <Composer phone />
            <p>
              {service
                ? `${service.allowance.remaining} of ${service.allowance.limit} messages left this month`
                : null}{' '}
              <a href={planHref}>Plan &amp; usage</a>
            </p>
          </footer>
        </main>
        <Dialog open={history} onClose={() => setHistory(false)} title="Conversation history">
          <div className={styles.sheet}>
            <History onPick={() => setHistory(false)} />
          </div>
        </Dialog>
        {settingsDialog}
      </AppShell>
    );

  return (
    <AppShell active="ai" title="AI Assistant" ownHeading fit frame>
      <div className={styles.layout}>
        <aside className={styles.history} aria-label="Conversation history">
          <History />
        </aside>
        <main className={styles.main}>
          <header className={styles.head}>
            <h1>{title}</h1>
            <span>
              <Icon name="info" size={14} />
              {service ? `Powered by ${provider}` : provider}
            </span>
            <IconButton
              icon="sliders"
              label="Assistant settings"
              onClick={() => setSettings(true)}
            />
          </header>
          {thread}
          <div className={styles.entryDock}>
            <Composer phone={false} />
            <p>{disclosure}</p>
          </div>
        </main>
      </div>
      {settingsDialog}
    </AppShell>
  );
}
