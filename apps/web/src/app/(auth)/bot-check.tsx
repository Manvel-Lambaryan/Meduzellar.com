'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { identityConfig } from './api';
import styles from './auth.module.css';

/** The forms the API checks (Turnstile `action`; the API compares it in production). */
export type BotAction = 'register' | 'recovery' | 'phone';

type TurnstileApi = {
  render(container: HTMLElement, options: Record<string, unknown>): string;
  reset(widgetId: string): void;
  remove(widgetId: string): void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

/** Cloudflare requires this exact URL (no proxying or caching). Explicit rendering. */
const scriptUrl = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
/** How long a submit waits for an invisible check to finish before asking the person. */
const tokenWait = 8000;

let loading: Promise<TurnstileApi> | null = null;

/**
 * Loads Turnstile once per page. The page CSP is nonce-based with `strict-dynamic`, so a
 * script inserted by our own (nonced) code is trusted; the nonce is passed on so Turnstile
 * can propagate it to what it loads.
 */
function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  loading ??= new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = scriptUrl;
    script.async = true;
    const nonce = document.querySelector<HTMLScriptElement>('script[nonce]')?.nonce;
    if (nonce) script.nonce = nonce;
    script.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error()));
    script.onerror = () => {
      loading = null;
      script.remove();
      reject(new Error('Turnstile unavailable'));
    };
    document.head.appendChild(script);
  });
  return loading;
}

function siteTheme(): 'light' | 'dark' | 'auto' {
  const theme = document.documentElement.dataset.theme;
  // Turnstile has light and dark only; Midnight is a dark theme.
  return theme === 'light' ? 'light' : theme === 'dark' || theme === 'midnight' ? 'dark' : 'auto';
}

/**
 * Cloudflare Turnstile for one form. When the API reports no site key (local development
 * without keys) nothing renders and `token()` resolves to `undefined`. Otherwise the widget
 * runs invisibly and shows itself only if Cloudflare needs an interaction.
 *
 * `token()` resolves to the token, or `null` when none could be obtained in time. Tokens are
 * single-use: call `reset()` after every request that sent one.
 */
export function useBotCheck(action: BotAction) {
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const [siteKey, setSiteKey] = useState<string | null | undefined>(undefined);
  const widget = useRef<string | null>(null);
  const current = useRef<string | null>(null);
  /** The check failed (script blocked, Cloudflare error): a submit answers at once. */
  const failed = useRef(false);
  const waiting = useRef<Array<(token: string | null) => void>>([]);

  const settle = useCallback((token: string | null) => {
    const waiters = waiting.current;
    waiting.current = [];
    for (const resolve of waiters) resolve(token);
  }, []);

  useEffect(() => {
    let active = true;
    void identityConfig().then((config) => {
      if (active) setSiteKey(config?.turnstileSiteKey ?? null);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!siteKey || !element) return;
    let cancelled = false;
    let id: string | null = null;
    loadTurnstile().then(
      (turnstile) => {
        if (cancelled) return;
        id = turnstile.render(element, {
          sitekey: siteKey,
          action,
          appearance: 'interaction-only',
          theme: siteTheme(),
          size: 'flexible',
          callback: (token: string) => {
            current.current = token;
            failed.current = false;
            settle(token);
          },
          'expired-callback': () => {
            current.current = null;
          },
          'error-callback': () => {
            current.current = null;
            failed.current = true;
            settle(null);
            // Handled here: the submit shows a message instead of a console error.
            return true;
          },
        });
        widget.current = id;
      },
      () => {
        if (cancelled) return;
        failed.current = true;
        settle(null);
      },
    );
    return () => {
      cancelled = true;
      if (id) window.turnstile?.remove(id);
      widget.current = null;
      current.current = null;
      settle(null);
    };
  }, [siteKey, element, action, settle]);

  const token = useCallback(async (): Promise<string | null | undefined> => {
    const key =
      siteKey === undefined ? ((await identityConfig())?.turnstileSiteKey ?? null) : siteKey;
    if (!key) return undefined;
    if (current.current) return current.current;
    if (failed.current) return null;
    return new Promise<string | null>((resolve) => {
      const timer = window.setTimeout(() => {
        waiting.current = waiting.current.filter((entry) => entry !== done);
        resolve(null);
      }, tokenWait);
      const done = (value: string | null) => {
        window.clearTimeout(timer);
        resolve(value);
      };
      waiting.current.push(done);
    });
  }, [siteKey]);

  const reset = useCallback(() => {
    current.current = null;
    failed.current = false;
    if (widget.current) window.turnstile?.reset(widget.current);
  }, []);

  const view = siteKey ? <div ref={setElement} className={styles.botCheck} /> : null;
  return { view, token, reset };
}
