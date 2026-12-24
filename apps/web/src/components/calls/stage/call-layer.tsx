'use client';

/**
 * The one simulated call of the product, mounted above the route tree: the full screen while
 * it is open, the small bar while it is minimized, nothing when there is no call. A route
 * change never restarts it — the clock counts from the moment it connected. No camera,
 * microphone or connection is opened here; real calls are components/calls/call-provider.
 */
import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
import {
  call,
  endCall,
  minimizeCall,
  receiveCall,
  resumeCall,
  takeOpeningRoute,
  type CallSession,
} from '../../../demo/calls';
import { contactById } from '../../../demo/call-data';
import { AppShell } from '../../shell/app-shell';
import { ThemeProvider } from '../../theme/theme';
import { CallBar } from './call-bar';
import { Incoming, Outgoing } from './ringing';
import { Setup } from './setup';
import { Active } from './active';
import { Translated } from './translated';
import styles from './stage.module.css';

/** Signed-in pages. A call never shows on the public or account pages. */
const appPaths =
  /^\/(home|chat|marketplace|seller|shop|onboarding|calls|network|jobs|notifications|search|ai|settings|admin)(\/|$)/;

const screenOf = (session: CallSession) => {
  if (session.phase === 'setup') return <Setup session={session} />;
  if (session.phase === 'incoming') return <Incoming session={session} />;
  if (session.phase === 'outgoing') return <Outgoing session={session} />;
  return session.kind === 'ai' ? <Translated session={session} /> : <Active session={session} />;
};

/** Folds the screen into the bar; an unsent setup just closes. */
const fold = () => (call.get().phase === 'setup' ? endCall() : minimizeCall());

function CallStage({ session }: { session: CallSession }) {
  const dialog = useRef<HTMLDialogElement>(null);

  // A modal dialog: the page underneath is inert and keeps its state and scroll position.
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    element.querySelector<HTMLElement>('main')?.focus();
    const root = document.documentElement;
    const overflow = root.style.overflow;
    root.style.overflow = 'hidden';
    return () => {
      root.style.overflow = overflow;
      element.close();
    };
  }, []);

  const name = session.title || contactById(session.personId).name;
  return (
    <dialog
      ref={dialog}
      className={styles.layer}
      aria-label={`Call with ${name}`}
      data-testid="call-stage"
      data-phase={session.phase}
      onCancel={(event) => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        fold();
      }}
      onClose={(event) => {
        // The browser can force a modal shut: keep the call, as the bar.
        const element = event.currentTarget;
        if (event.target === element && element.isConnected && !element.open) fold();
      }}
    >
      {/* The page's theme provider is below the root layout; the call screen needs its own. */}
      <ThemeProvider>
        <AppShell
          layer
          frame
          fit
          quietPhone
          active={session.phase === 'active' ? 'calls' : 'messages'}
        >
          <main tabIndex={-1} className={styles.stage}>
            {screenOf(session)}
          </main>
        </AppShell>
      </ThemeProvider>
    </dialog>
  );
}

export function CallLayer() {
  const session = call.use();
  const pathname = usePathname();
  const previous = useRef(pathname);

  useEffect(() => resumeCall(), []);

  // The incoming call of the approved screens can be opened by address, without a menu.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('preview') === 'incoming-call')
      receiveCall('leo-kim');
  }, [pathname]);

  // Going elsewhere keeps the call.
  useEffect(() => {
    if (previous.current === pathname) return;
    previous.current = pathname;
    if (takeOpeningRoute() !== pathname && call.get().phase !== 'idle') fold();
  }, [pathname]);

  if (!appPaths.test(pathname) || session.phase === 'idle') return null;
  return session.minimized && session.phase !== 'setup' ? (
    <CallBar session={session} />
  ) : (
    <CallStage session={session} />
  );
}
