'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../(auth)/api';
import {
  imageUrl,
  label,
  marketplace,
  price,
  statusLabel,
  type Options,
  type Product,
} from './seller';
import { SellerShell, useRefusal } from './seller-shell';
import styles from './seller.module.css';

function List() {
  const refusal = useRefusal();
  const [data, setData] = useState<{ items: Product[]; options: Options } | null>(null);
  const [problem, setProblem] = useState('');

  const load = useCallback(async () => {
    setProblem('');
    const [list, options] = await Promise.all([
      api<{ items: Product[] }>(marketplace('seller/products')),
      api<Options>(marketplace('options')),
    ]);
    if (!list.ok) return setProblem(refusal(list.status, list.error));
    if (!options.ok) return setProblem(refusal(options.status, options.error));
    setData({ items: list.data.items, options: options.data });
  }, [refusal]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  return (
    <>
      <h1>Your products</h1>
      <Link className={styles.secondary} href="/seller/products/new">
        Add Product
      </Link>
      <p>Only approved products are public.</p>
      {problem ? (
        <>
          <p role="alert">{problem}</p>
          <button type="button" className={styles.secondary} onClick={() => void load()}>
            Try again
          </button>
        </>
      ) : !data ? (
        <p role="status">Loading your products…</p>
      ) : (
        <>
          {data.items.length ? (
            <ul className={styles.grid}>
              {data.items.map((item) => (
                <li key={item.id}>
                  <Link href={`/seller/products/${item.id}`}>
                    <span className={styles.art} data-type={item.type} aria-hidden="true">
                      {item.images[0] ? (
                        <img src={imageUrl(item.id, item.images[0])} alt="" />
                      ) : null}
                    </span>
                    <span className={styles.cardBody}>
                      <strong>{item.title}</strong>
                      <span>{label(data.options.types, item.type)}</span>
                      <span className={styles.cardFoot}>
                        <em>{statusLabel[item.status]}</em>
                        <b>{price(item)}</b>
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className={styles.empty}>
              <p>You have no products yet.</p>
              <Link className={styles.primary} href="/seller/products/new">
                Create your first product
              </Link>
            </div>
          )}
        </>
      )}
    </>
  );
}

export function ProductList() {
  return (
    <SellerShell>
      <List />
    </SellerShell>
  );
}
