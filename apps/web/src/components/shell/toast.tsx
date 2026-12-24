'use client';

import { useSyncExternalStore } from 'react';
import { fonts } from './fonts';
import styles from './toast.module.css';
import tokens from './tokens.module.css';

let message = '';
let timer: number | undefined;
const listeners = new Set<() => void>();
const publish = (next: string) => {
  message = next;
  listeners.forEach((listener) => listener());
};

/** One short line about what just happened. It is announced and leaves by itself. */
export function toast(text: string) {
  window.clearTimeout(timer);
  publish(text);
  timer = window.setTimeout(() => publish(''), 4000);
}

/** Copies the address of a screen of this product. */
export function copyLink(path: string) {
  navigator.clipboard.writeText(new URL(path, window.location.href).href).then(
    () => toast('Link copied.'),
    () => toast('The link could not be copied.'),
  );
}

/** Mounted once per page that can show a toast. */
export function Toaster() {
  const text = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => message,
    () => '',
  );
  return (
    <p
      role="status"
      className={`${tokens.app} ${fonts} ${styles.toast}`}
      data-visible={text ? 'true' : undefined}
    >
      {text}
    </p>
  );
}
