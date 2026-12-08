'use client';

import { useCallback, useEffect, useState } from 'react';
import { api, type AccountStatus } from '../../(auth)/api';
import { PassportReport } from '../files';
import { imageUrl, marketplace, price, statusLabel, type Product } from '../seller';
import { SellerShell, useRefusal } from '../seller-shell';
import styles from '../seller.module.css';

function Queue() {
  const refusal = useRefusal();
  const [items, setItems] = useState<Product[] | null>(null);
  const [problem, setProblem] = useState('');
  const [message, setMessage] = useState('');
  const [notes, setNotes] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    const list = await api<{ items: Product[] }>(marketplace('review/products'));
    if (list.ok) return setItems(list.data.items);
    if (list.status === 403) {
      const account = await api<AccountStatus>('account');
      return setProblem(
        `Your account may not review. To allow it, add this id to MARKETPLACE_REVIEWER_IDS and restart the API: ${
          account.ok ? account.data.accountId : 'unknown'
        }`,
      );
    }
    setProblem(refusal(list.status, list.error));
  }, [refusal]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  async function decide(item: Product, decision: 'approve' | 'reject') {
    const note = notes[item.id]?.trim() ?? '';
    if (decision === 'reject' && !note) return setMessage('Write why, so the seller can fix it.');
    const result = await api(marketplace(`review/products/${item.id}`), {
      method: 'POST',
      ifMatch: item.version,
      body: { decision, note },
    });
    setMessage(result.ok ? 'Done.' : 'It changed meanwhile or was refused. The list is reloaded.');
    await load();
  }

  return (
    <>
      <h1>Review</h1>
      <p role="status">{message}</p>
      {problem ? (
        <p role="alert">{problem}</p>
      ) : !items ? (
        <p>Loading…</p>
      ) : !items.length ? (
        <p>Nothing waits for review.</p>
      ) : (
        items.map((item) => (
          <section key={item.id} className={styles.panel} aria-label={item.title}>
            <header>
              <h2>{item.title}</h2>
              <small>{statusLabel[item.status]}</small>
            </header>
            <span>
              {price(item)} · {item.details.sellerName}
            </span>
            <span>{item.summary}</span>
            <p className={styles.description}>{item.description}</p>
            {/* Plain text on purpose: open a seller's link only after reading it. */}
            <span>{[item.details.demoUrl, item.details.docsUrl].filter(Boolean).join(' ')}</span>
            <span>{item.details.tags?.join(', ')}</span>
            <div className={styles.thumbs}>
              {item.images.map((sha256, index) => (
                <img key={sha256} src={imageUrl(item.id, sha256)} alt={`Image ${index + 1}`} />
              ))}
            </div>
            {item.package ? (
              <>
                <PassportReport passport={item.package} />
                <a href={marketplace(`review/products/${item.id}/package`)} download>
                  Download the code (do not run it before reading it)
                </a>
              </>
            ) : null}
            <label>
              Note to the seller
              <input
                value={notes[item.id] ?? ''}
                maxLength={500}
                onChange={(event) => setNotes({ ...notes, [item.id]: event.target.value })}
              />
            </label>
            <div className={styles.actions}>
              {item.status === 'PENDING' ? (
                <button
                  type="button"
                  className={styles.primary}
                  onClick={() => void decide(item, 'approve')}
                >
                  Approve
                </button>
              ) : null}
              <button
                type="button"
                className={styles.secondary}
                onClick={() => void decide(item, 'reject')}
              >
                {item.status === 'PENDING' ? 'Reject' : 'Take down'}
              </button>
            </div>
          </section>
        ))
      )}
    </>
  );
}

export function ReviewQueue() {
  return (
    <SellerShell>
      <Queue />
    </SellerShell>
  );
}
