'use client';

import { useId, useLayoutEffect, useRef, type ReactNode } from 'react';
import { Icon } from '../icons';
import styles from '../chat.module.css';

/** Opens a `<dialog>` while the component is there, and returns the focus afterwards. */
export function useModalDialog() {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const before = document.activeElement;
    if (!element.open) element.showModal();
    // React doesn't write the autofocus attribute that showModal looks for.
    element.querySelector<HTMLElement>('[data-first-focus]')?.focus();
    return () => {
      if (element.open) element.close();
      if (before instanceof HTMLElement && before.isConnected) before.focus();
    };
  }, []);
  return dialog;
}

/** A modal dialog in the page only while open; closing it returns focus by itself. */
export function Modal({
  title,
  onClose,
  children,
  testId,
  className = '',
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  testId?: string;
  className?: string | undefined;
}) {
  const dialog = useModalDialog();
  const titleId = useId();
  return (
    <dialog
      ref={dialog}
      className={`${styles.dialog} ${className}`}
      aria-labelledby={titleId}
      data-testid={testId}
      onClose={(event) => {
        // React's development double mount closes and reopens the dialog (see people.tsx).
        if (!event.currentTarget.open) onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className={styles.dialogBody}>
        <header className={styles.dialogHeader}>
          <h2 id={titleId}>{title}</h2>
          <button
            type="button"
            className={styles.actionButton}
            aria-label="Close"
            onClick={onClose}
          >
            <Icon name="close" />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

/** A question with its answers; Cancel is always there and gets the focus first. */
export function ConfirmDialog({
  title,
  text,
  actions,
  onClose,
}: {
  title: string;
  text: string;
  actions: Array<{ label: string; danger?: boolean; run: () => void }>;
  onClose: () => void;
}) {
  return (
    <Modal title={title} onClose={onClose} testId="confirm-dialog">
      <p className={styles.dialogNote}>{text}</p>
      <div className={styles.dialogActions}>
        <button type="button" className={styles.secondaryButton} data-first-focus onClick={onClose}>
          Cancel
        </button>
        {actions.map((action) => (
          <button
            key={action.label}
            type="button"
            className={action.danger ? styles.dangerButton : styles.primaryButton}
            onClick={() => {
              onClose();
              action.run();
            }}
          >
            {action.label}
          </button>
        ))}
      </div>
    </Modal>
  );
}
