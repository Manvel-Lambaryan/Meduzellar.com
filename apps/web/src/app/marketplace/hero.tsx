'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useState, type PointerEvent } from 'react';
import { Icon, type IconName } from '../seller/icons';
import styles from './hero.module.css';
import { Ocean } from './ocean';

const kinds: [IconName, string][] = [
  ['rocket', 'Projects'],
  ['file', 'Source Code'],
  ['box', 'Plugins'],
  ['image', 'Designs'],
  ['layers', 'Templates'],
  ['gear', 'Tools'],
  ['spark', 'Digital Assets'],
];

const art = '/brand/marketplace/hero-ocean.webp';

/** The cursor drives the spotlight and the tilt. Custom properties only, so nothing re-renders. */
function follow(event: PointerEvent<HTMLDivElement>) {
  const card = event.currentTarget;
  const box = card.getBoundingClientRect();
  const x = event.clientX - box.left;
  const y = event.clientY - box.top;
  card.style.setProperty('--x', `${x}px`);
  card.style.setProperty('--y', `${y}px`);
  card.style.setProperty('--tx', String(x / box.width - 0.5));
  card.style.setProperty('--ty', String(y / box.height - 0.5));
}

/** The catalog's opening banner. Only real numbers are shown. */
export function Hero({
  products,
  categories,
}: {
  products?: number | undefined;
  categories?: number | undefined;
}) {
  const [still, setStill] = useState(false);
  const facts = [
    products === undefined ? '' : `${products} ${products === 1 ? 'product' : 'products'}`,
    categories ? `${categories} categories` : '',
    'Basic code checks',
  ].filter(Boolean);
  return (
    <section className={styles.hero} data-still={still || undefined}>
      <div className={styles.card} onPointerMove={follow}>
        {/* Decoration only: the scene, light from above, bubbles. */}
        <div className={styles.backdrop} aria-hidden="true">
          <div className={styles.scene}>
            <Image src={art} alt="" fill sizes="100vw" unoptimized priority />
            <Ocean still={still} />
          </div>
          <span className={styles.rays} />
          {[1, 2, 3, 4, 5, 6, 7, 8].map((bubble) => (
            <i key={bubble} className={styles.bubble} />
          ))}
          <span className={styles.spotlight} />
        </div>
        <span className={styles.beam} aria-hidden="true" />

        <div className={styles.copy}>
          <p className={styles.badge}>{facts.join(' · ')}</p>
          <h1>
            <span>Global</span> <span>Digital</span> <span>Marketplace</span>
          </h1>
          <p lang="hy">թվային արտադրանքների գնման և վաճառքի հարթակ</p>
          <a className={styles.browse} href="#products">
            Browse products ↓
          </a>
        </div>

        {/* The categories sliding past; the second copy makes the loop seamless. */}
        <div className={styles.marquee} aria-hidden="true">
          <div>
            {[...kinds, ...kinds].map(([icon, name], index) => (
              <span key={`${name}-${index}`}>
                <Icon name={icon} />
                {name}
              </span>
            ))}
          </div>
        </div>

        <button type="button" className={styles.pause} onClick={() => setStill(!still)}>
          {still ? 'Play animations' : 'Pause animations'}
        </button>
      </div>
      <div className={styles.notch}>
        <Link className={styles.publish} href="/seller/products/new">
          + Publish Product
        </Link>
      </div>
    </section>
  );
}
