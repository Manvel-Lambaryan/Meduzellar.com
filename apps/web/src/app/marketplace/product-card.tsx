'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { imageUrl, price, type Listing } from '../seller/seller';
import styles from './product-card.module.css';
import { ratingText, Stars } from './stars';

const savedKey = 'mz:favorites';

function readSaved(): string[] {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(savedKey) ?? '[]');
    return Array.isArray(value) ? value.filter((item) => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

/** Favourites stay in this browser until there is a server-side list. */
export function useFavourite(id: string): [boolean, () => void] {
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSaved(readSaved().includes(id)), 0);
    return () => window.clearTimeout(timer);
  }, [id]);
  const toggle = () => {
    const others = readSaved().filter((item) => item !== id);
    window.localStorage.setItem(savedKey, JSON.stringify(saved ? others : [...others, id]));
    setSaved(!saved);
  };
  return [saved, toggle];
}

type Props = {
  item: Pick<
    Listing,
    'id' | 'title' | 'type' | 'priceMinor' | 'currency' | 'images' | 'details' | 'package'
  > & { rating?: Listing['rating'] | undefined };
  category: string;
  /** The seller's own preview: no link, no actions. */
  preview?: boolean;
};

export function ProductCard({ item, category, preview = false }: Props) {
  const [shown, setShown] = useState(0);
  const [saved, toggleSaved] = useFavourite(item.id);
  const [copied, setCopied] = useState(false);
  const href = `/marketplace/${item.id}`;
  const image = item.images[shown] ?? item.images[0];

  async function share() {
    const url = new URL(href, window.location.origin).href;
    await navigator.clipboard?.writeText(url).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  }

  const picture = (
    <span className={styles.picture} data-type={item.type} data-empty={!image || undefined}>
      {image ? <img src={imageUrl(item.id, image)} alt="" /> : <span>{category}</span>}
    </span>
  );

  return (
    <article className={styles.card}>
      {preview ? (
        picture
      ) : (
        <Link href={href} aria-label={`Preview ${item.title}`}>
          {picture}
        </Link>
      )}
      {preview ? null : (
        <div className={styles.side}>
          <button
            type="button"
            aria-pressed={saved}
            aria-label={`Save ${item.title}`}
            onClick={toggleSaved}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true" data-fill={saved || undefined}>
              <path d="M12 20S4 15 4 9a4 4 0 018-1 4 4 0 018 1c0 6-8 11-8 11z" />
            </svg>
          </button>
          <button
            type="button"
            aria-label={`Copy link to ${item.title}`}
            onClick={() => void share()}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M8 11l8-5M8 13l8 5M6 14a2 2 0 100-4 2 2 0 000 4zM18 7a2 2 0 100-4 2 2 0 000 4zM18 21a2 2 0 100-4 2 2 0 000 4z" />
            </svg>
          </button>
        </div>
      )}
      <div className={styles.dots}>
        {item.images.length > 1
          ? item.images.map((sha256, index) => (
              <button
                key={sha256}
                type="button"
                aria-label={`Show image ${index + 1}`}
                aria-pressed={index === shown}
                onClick={() => setShown(index)}
              />
            ))
          : null}
      </div>
      <div className={styles.body}>
        <h3>{item.title}</h3>
        <strong>{price(item)}</strong>
        <span className={styles.meta}>
          {category}
          {item.details.sellerName ? ` · by ${item.details.sellerName}` : ''}
          {item.package ? ' · Passport ✓' : ''}
        </span>
        <span className={styles.stars}>
          <Stars value={item.rating?.average ?? 0} /> {ratingText(item.rating)}
        </span>
        <span role="status" className={styles.copied}>
          {copied ? 'Link copied' : ''}
        </span>
      </div>
      <button type="button" className={styles.buy} disabled title="Buying is not open yet">
        Add To Cart
      </button>
    </article>
  );
}
