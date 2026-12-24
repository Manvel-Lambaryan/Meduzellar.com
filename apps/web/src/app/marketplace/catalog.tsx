'use client';

import { useCallback, useEffect, useState } from 'react';
import { api } from '../(auth)/api';
import { label, marketplace, type Listing, type Options } from '../seller/seller';
import { SellerShell } from '../seller/seller-shell';
import { Hero } from './hero';
import { ProductCard } from './product-card';
import styles from '../seller/seller.module.css';

export function Catalog() {
  const [data, setData] = useState<{ items: Listing[]; options: Options } | null>(null);
  const [failed, setFailed] = useState(false);
  const [type, setType] = useState('');
  const [query, setQuery] = useState('');

  const load = useCallback(async () => {
    setFailed(false);
    const [list, options] = await Promise.all([
      api<{ items: Listing[] }>(marketplace('catalog')),
      api<Options>(marketplace('options')),
    ]);
    if (!list.ok || !options.ok) return setFailed(true);
    setData({ items: list.data.items, options: options.data });
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      // A search can be asked for by the address (`?q=`), as the AI Assistant does.
      const asked = new URLSearchParams(window.location.search).get('q');
      if (asked) setQuery(asked.slice(0, 80));
      void load();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const needle = query.trim().toLowerCase();
  const shown = data?.items.filter(
    (item) =>
      (!type || item.type === type) &&
      (!needle ||
        [item.title, item.summary, ...item.technologies, ...(item.details.tags ?? [])]
          .join(' ')
          .toLowerCase()
          .includes(needle)),
  );
  const yours = shown?.filter((item) => item.forYou) ?? [];
  const others = shown?.filter((item) => !item.forYou) ?? [];

  const grid = (items: Listing[], options: Options) => (
    <ul className={styles.listings}>
      {items.map((item) => (
        <li key={item.id}>
          <ProductCard item={item} category={label(options.types, item.type)} />
        </li>
      ))}
    </ul>
  );

  return (
    <SellerShell search={{ value: query, onChange: setQuery }}>
      <Hero products={data?.items.length} categories={data?.options.types.length} />
      {failed ? (
        <>
          <p role="alert">The marketplace isn’t available right now.</p>
          <button type="button" className={styles.secondary} onClick={() => void load()}>
            Try again
          </button>
        </>
      ) : !data || !shown ? (
        <p role="status">Loading products…</p>
      ) : (
        <>
          <div id="products" className={styles.filters} role="group" aria-label="Category">
            {[{ code: '', labels: { en: 'All' } }, ...data.options.types].map((term) => (
              <button
                key={term.code}
                type="button"
                aria-pressed={type === term.code}
                onClick={() => setType(term.code)}
              >
                {term.labels.en}
              </button>
            ))}
          </div>
          {!shown.length ? (
            <p>{data.items.length ? 'Nothing matches.' : 'No published products yet.'}</p>
          ) : yours.length ? (
            <>
              <h2 className={styles.section}>For your field</h2>
              {grid(yours, data.options)}
              {others.length ? (
                <>
                  <h2 className={styles.section}>Other fields</h2>
                  {grid(others, data.options)}
                </>
              ) : null}
            </>
          ) : (
            grid(others, data.options)
          )}
        </>
      )}
    </SellerShell>
  );
}
