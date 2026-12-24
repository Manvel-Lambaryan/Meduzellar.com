'use client';

/** The question box. Only text is sent: files can't be attached to the assistant yet. */
import { useLayoutEffect, useRef } from 'react';
import { Icon } from '../../../components/shell/icons';
import { toast } from '../../../components/shell/toast';
import { send, setDraft, useAssistant } from './conversations';
import styles from './assistant.module.css';

export function Composer({ phone }: { phone: boolean }) {
  const { draft, writing, status } = useAssistant();
  const input = useRef<HTMLTextAreaElement>(null);
  const service = typeof status === 'object' ? status : null;
  const closed = service !== null && (!service.configured || service.allowance.remaining <= 0);
  const ready = Boolean(draft.trim()) && !closed && !writing;

  // The box is on the page before its script runs: text typed by then is kept.
  useLayoutEffect(() => {
    if (input.current?.value) setDraft(input.current.value);
  }, []);

  useLayoutEffect(() => {
    const element = input.current;
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${element.scrollHeight}px`;
  }, [draft]);

  return (
    <form
      className={styles.composer}
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) send();
        else input.current?.focus();
      }}
    >
      <button
        type="button"
        className={styles.attach}
        aria-label="Attach a file"
        title="Attach a file"
        onClick={() => toast('Files can’t be sent to the assistant yet. Paste the text instead.')}
      >
        <Icon name="clip" size={18} />
      </button>
      <div className={styles.field}>
        <textarea
          id="assistant-message"
          ref={input}
          rows={1}
          maxLength={4000}
          aria-label="Message to Meduzellar AI"
          placeholder="Ask Meduzellar AI anything…"
          value={draft}
          enterKeyHint="send"
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            if (ready) send();
          }}
        />
      </div>
      <button
        type="submit"
        className={styles.send}
        disabled={phone ? closed : !ready}
        aria-label="Send"
      >
        <Icon name="send" size={16} />
        {phone ? null : <span aria-hidden="true">Send</span>}
      </button>
    </form>
  );
}
