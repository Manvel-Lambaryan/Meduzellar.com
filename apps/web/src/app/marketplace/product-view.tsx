'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { api } from '../(auth)/api';
import { Icon, type IconName } from '../seller/icons';
import { imageUrl, label, marketplace, price, type Listing, type Options } from '../seller/seller';
import { SellerShell } from '../seller/seller-shell';
import { About, PassportPanel } from './details';
import { ReviewPanel } from './reviews';
import { ratingText, Stars } from './stars';
import { useFavourite } from './product-card';
import styles from './product-view.module.css';

type Data = { item: Listing; options: Options };

function Gallery({ item, category }: { item: Listing; category: string }) {
  const [shown, setShown] = useState(0);
  const stage = useRef<HTMLDivElement>(null);
  const image = item.images[shown];
  return (
    <div className={styles.gallery}>
      <div className={styles.thumbs}>
        {item.images.map((sha256, index) => (
          <button
            key={sha256}
            type="button"
            aria-label={`Show image ${index + 1}`}
            aria-pressed={index === shown}
            onClick={() => setShown(index)}
          >
            <img src={imageUrl(item.id, sha256)} alt="" />
          </button>
        ))}
      </div>
      <div className={styles.stage} ref={stage}>
        {image ? (
          <>
            <img src={imageUrl(item.id, image)} alt={`${item.title}, image ${shown + 1}`} />
            <button
              type="button"
              className={styles.expand}
              aria-label="View full screen"
              onClick={() => void stage.current?.requestFullscreen?.().catch(() => {})}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
              </svg>
            </button>
          </>
        ) : (
          <span>{category}</span>
        )}
      </div>
    </div>
  );
}

function Product({ item, options }: Data) {
  const [saved, toggleSaved] = useFavourite(item.id);
  const [copied, setCopied] = useState(false);
  const [rating, setRating] = useState(item.rating);
  const { details } = item;
  const category = label(options.types, item.type);
  const pick = (terms: Options['types'], code: string | undefined) =>
    code ? label(terms, code) : 'Not stated';
  const features: [IconName, string, string][] = [
    ['file', 'License', pick(options.details.license, details.license)],
    ['upload', 'Delivery', pick(options.details.delivery, details.delivery)],
    ['layers', 'Version', details.release || 'Not stated'],
    ['gear', 'Updates', pick(options.details.updates, details.updates)],
  ];
  // Only things that are true of this product today.
  const promises: [IconName, string, string][] = [
    ['list', 'Checked code', item.package ? 'Passed basic checks' : 'Not checked'],
    ['box', 'Digital product', 'No shipping'],
    ['chat', 'Seller support', pick(options.details.support, details.support)],
    ['calendar', 'Buying', 'Not open yet'],
  ];
  async function copy() {
    await navigator.clipboard?.writeText(window.location.href).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  }

  return (
    <>
      <nav aria-label="Breadcrumb" className={styles.crumbs}>
        <Link href="/marketplace">Marketplace</Link>
        <span aria-hidden="true">›</span>
        <span>{category}</span>
        <span aria-hidden="true">›</span>
        <span aria-current="page">{item.title}</span>
      </nav>
      <div className={styles.top}>
        <Gallery item={item} category={category} />
        <div className={styles.info}>
          <span className={styles.tag}>{category}</span>
          <h1>{item.title}</h1>
          <p className={styles.stars}>
            <Stars value={rating?.average ?? 0} /> {ratingText(rating)}
          </p>
          <p className={styles.price}>
            <strong>{price(item)}</strong>
            {item.package ? <span className={styles.tag}>Passport ✓</span> : null}
          </p>
          <p>{item.summary}</p>
          {details.sellerName ? <p>by {details.sellerName}</p> : null}
          <ul className={styles.features}>
            {features.map(([icon, name, value]) => (
              <li key={name}>
                <Icon name={icon} />
                <span>
                  <small>{name}</small>
                  {value}
                </span>
              </li>
            ))}
          </ul>
          {details.platforms?.length ? (
            <p>
              <b>Platforms:</b>{' '}
              {details.platforms.map((code) => label(options.details.platforms, code)).join(', ')}
            </p>
          ) : null}
          {/* The API accepts https links only; this is the seller's own site. */}
          {details.demoUrl ? (
            <a
              className={styles.demo}
              href={details.demoUrl}
              target="_blank"
              rel="noopener noreferrer nofollow"
            >
              <Icon name="rocket" />
              Live Demo
              <small>opens the seller’s site ↗</small>
            </a>
          ) : null}
          <div className={styles.buttons}>
            <button type="button" className={styles.cart} disabled title="Buying is not open yet">
              <Icon name="bag" />
              Add to Cart
            </button>
            <button type="button" className={styles.buy} disabled title="Buying is not open yet">
              <Icon name="rocket" />
              Buy Now
            </button>
          </div>
          <div className={styles.extra}>
            <button type="button" aria-pressed={saved} onClick={toggleSaved}>
              <Icon name="heart" />
              {saved ? 'In your Wishlist' : 'Add to Wishlist'}
            </button>
            <button type="button" onClick={() => void copy()}>
              <Icon name="file" />
              <span aria-live="polite">{copied ? 'Link copied' : 'Share: copy link'}</span>
            </button>
          </div>
        </div>
      </div>
      <ul className={styles.promises}>
        {promises.map(([icon, name, value]) => (
          <li key={name}>
            <Icon name={icon} />
            <span>
              <b>{name}</b>
              <small>{value}</small>
            </span>
          </li>
        ))}
      </ul>
      <div className={styles.more}>
        <div className={styles.column}>
          <About item={item} options={options} />
          <ReviewPanel productId={item.id} onRated={setRating} />
        </div>
        <PassportPanel passport={item.package} />
      </div>
    </>
  );
}

function Page({ productId }: { productId: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const load = async () => {
      const [item, options] = await Promise.all([
        api<Listing>(marketplace(`catalog/${encodeURIComponent(productId)}`)),
        api<Options>(marketplace('options')),
      ]);
      if (!item.ok || !options.ok) return setFailed(true);
      setData({ item: item.data, options: options.data });
    };
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [productId]);

  return data ? (
    <Product {...data} />
  ) : (
    <>
      <h1>Product</h1>
      {failed ? <p role="alert">This product isn’t available.</p> : <p role="status">Loading…</p>}
    </>
  );
}

export function ProductView({ productId }: { productId: string }) {
  return (
    <SellerShell className={styles.page}>
      <Page productId={productId} />
    </SellerShell>
  );
}
