'use client';

/** Seller workspace, support cases (PDF 9.10). */
import { useState } from 'react';
import { usePhone } from '../../components/shell/account-menu';
import tokens from '../../components/shell/tokens.module.css';
import { Button, PageHead, Tag, cx } from '../../components/shell/ui';
import { CaseDialog, NewCase, stateTone } from '../../components/support/dialogs';
import { useCases } from '../../components/support/use-cases';
import type { Ticket } from '../../demo/support';
import { SellerFrame } from './workspace';
import styles from './workspace.module.css';

function Support() {
  const cases = useCases();
  const phone = usePhone();
  const [writing, setWriting] = useState(false);
  const [open, setOpen] = useState<Ticket | null>(null);
  return (
    <>
      <PageHead title="Support cases" text="Conversations with Meduzellar support." />
      <div className={styles.supportTop}>
        <Button icon="plus" size={phone ? 'lg' : 'sm'} onClick={() => setWriting(true)}>
          New case
        </Button>
      </div>
      {cases.state === 'loading' ? (
        <p className={styles.note} role="status">
          Loading your cases…
        </p>
      ) : cases.state === 'error' ? (
        <div className={styles.empty}>
          <p role="alert">{cases.message}</p>
          <Button onClick={() => void cases.retry()}>Try again</Button>
        </div>
      ) : !cases.tickets.length ? (
        <div className={cx(styles.card, styles.empty, styles.cases)}>
          <p>You have no support cases.</p>
        </div>
      ) : (
        <ul className={cx(styles.card, styles.cases)} aria-label="Your support cases">
          {cases.tickets.map((ticket) => (
            <li key={ticket.id}>
              {phone ? (
                <>
                  <span className={styles.meta}>
                    <span className={styles.caseId}>{ticket.id}</span>
                    {ticket.category}, {ticket.when}
                  </span>
                  <span className={styles.subject}>{ticket.subject}</span>
                  <span className={styles.state}>
                    <Tag tone={stateTone[ticket.state]}>{ticket.state}</Tag>
                  </span>
                </>
              ) : (
                <>
                  <span className={styles.caseId}>{ticket.id}</span>
                  <span>
                    <span className={styles.title}>{ticket.subject}</span>
                    <span className={styles.sub}>{ticket.category}</span>
                  </span>
                  <span>
                    <Tag tone={stateTone[ticket.state]}>
                      <i className={styles.pillDot} aria-hidden="true" />
                      {ticket.state}
                    </Tag>
                  </span>
                  <span className={styles.date}>{ticket.when}</span>
                </>
              )}
              <button type="button" onClick={() => setOpen(ticket)}>
                Open<span className={tokens.unseen}> {ticket.id}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <NewCase cases={cases} open={writing} onClose={() => setWriting(false)} />
      <CaseDialog ticket={open} onClose={() => setOpen(null)} />
    </>
  );
}

export function SupportPage() {
  return (
    <SellerFrame section="support" quietNew>
      <Support />
    </SellerFrame>
  );
}
