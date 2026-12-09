import { useMemo, useState, type CSSProperties } from 'react';
import { Icon, type IconName } from '../seller/icons';
import { label, price, type Listing, type Options, type PublicShop } from '../seller/seller';
import { ShopCard, symbolOf } from './shop-card';
import styles from './shop.module.css';

/** What decides how a shop looks: the same for the public page and the editor's preview. */
export type ShopLook = Pick<
  PublicShop,
  | 'slug'
  | 'name'
  | 'tagline'
  | 'about'
  | 'theme'
  | 'bannerStyle'
  | 'cardStyle'
  | 'bannerTitle'
  | 'bannerText'
  | 'layout'
  | 'storefront'
>;

type Props = {
  shop: ShopLook;
  items: Listing[];
  options: Pick<Options, 'types' | 'currency'>;
  /** The banner picture, as a URL the browser can show (stored, or chosen but not saved yet). */
  bannerSrc: string | null;
};

/** What the shop sells, most products first. Only what is really listed. */
function categories(items: Listing[]) {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(item.type, (counts.get(item.type) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]);
}

function Banner({ shop, items, options, bannerSrc: wanted }: Props) {
  // A picture that cannot be loaded gives way to the chosen style instead of an empty banner.
  const [broken, setBroken] = useState<string | null>(null);
  const bannerSrc = wanted && wanted !== broken ? wanted : null;
  const kinds = categories(items);
  const [copied, setCopied] = useState(false);
  const floating = (kinds.length ? kinds.map(([type]) => symbolOf(type)) : ['spark' as const])
    .concat('spark', 'layers', 'spark')
    .slice(0, 5);
  const cheapest = items
    .map((item) => item.priceMinor)
    .filter((value): value is number => value !== null)
    .sort((a, b) => a - b)[0];
  const title = shop.bannerTitle.trim() || shop.name;
  const text = shop.bannerText.trim() || shop.tagline;

  async function copy() {
    await navigator.clipboard?.writeText(window.location.href).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  }

  return (
    <header
      className={styles.banner}
      data-banner={shop.bannerStyle}
      data-layout={shop.layout}
      data-cover={!!bannerSrc || undefined}
    >
      {bannerSrc ? (
        <>
          <img
            className={styles.cover}
            src={bannerSrc}
            alt=""
            onError={() => setBroken(bannerSrc)}
          />
          <div className={styles.scrim} aria-hidden="true" />
        </>
      ) : null}
      <div className={styles.aurora} aria-hidden="true" />
      <div className={styles.dots} aria-hidden="true" />
      <div className={styles.waves} aria-hidden="true" />
      <div className={styles.lines} aria-hidden="true" />
      <div className={styles.art} aria-hidden="true" />
      <div className={styles.floating} aria-hidden="true">
        {floating.map((name, index) => (
          <span key={index} style={{ '--n': index } as CSSProperties}>
            <Icon name={name} />
          </span>
        ))}
      </div>
      <div className={styles.identity}>
        <span className={styles.logo} aria-hidden="true">
          {shop.name.slice(0, 1).toUpperCase() || '?'}
        </span>
        <div>
          <p className={styles.eyebrow}>{shop.name || 'Meduzellar Shop'}</p>
          <h1>{title || 'Your shop'}</h1>
          {text ? <p className={styles.tagline}>{text}</p> : null}
        </div>
      </div>
      <ul className={styles.facts}>
        <li>
          <strong>{items.length}</strong> {items.length === 1 ? 'product' : 'products'}
        </li>
        {kinds.length ? (
          <li>
            <strong>{kinds.length}</strong> {kinds.length === 1 ? 'category' : 'categories'}
          </li>
        ) : null}
        {cheapest !== undefined ? (
          <li>
            from{' '}
            <strong>
              {price({ priceMinor: cheapest, currency: items[0]?.currency ?? options.currency })}
            </strong>
          </li>
        ) : null}
      </ul>
      <div className={styles.actions}>
        {items.length ? (
          <a className={styles.cta} href="#shop-products">
            {shop.layout === 'storefront' ? 'Shop now' : 'Browse products'}{' '}
            <span aria-hidden="true">{shop.layout === 'storefront' ? '→' : '↓'}</span>
          </a>
        ) : null}
        {shop.layout === 'storefront' && shop.storefront.categories && kinds.length ? (
          <a className={styles.ghost} href="#shop-categories">
            Browse categories
          </a>
        ) : null}
        <button type="button" className={styles.ghost} onClick={() => void copy()}>
          <Icon name="file" />
          <span aria-live="polite">{copied ? 'Link copied' : 'Share shop'}</span>
        </button>
      </div>
    </header>
  );
}

function Products({
  shop,
  items,
  options,
  kind,
  setKind,
}: Props & { kind: string | null; setKind: (kind: string | null) => void }) {
  const kinds = useMemo(() => categories(items), [items]);
  const shown = kind ? items.filter((item) => item.type === kind) : items;

  if (!items.length) {
    return (
      <section className={styles.empty} aria-labelledby="no-products">
        <svg viewBox="0 0 120 90" aria-hidden="true">
          <rect x="14" y="30" width="92" height="52" rx="10" />
          <path d="M26 30l8-16h52l8 16M46 52h28" />
          <circle cx="92" cy="18" r="4" />
          <circle cx="24" cy="12" r="2.5" />
        </svg>
        <h2 id="no-products">Opening soon</h2>
        <p>This shop has no published products yet. Check back shortly.</p>
      </section>
    );
  }

  return (
    <section id="shop-products" aria-labelledby="products-heading" className={styles.products}>
      <div className={styles.toolbar}>
        <h2 id="products-heading">{shop.layout === 'storefront' ? 'All products' : 'Products'}</h2>
        {kinds.length > 1 ? (
          <div className={styles.filters} role="group" aria-label="Filter by category">
            <button type="button" aria-pressed={kind === null} onClick={() => setKind(null)}>
              All <small>{items.length}</small>
            </button>
            {kinds.map(([type, count]) => (
              <button
                key={type}
                type="button"
                aria-pressed={kind === type}
                onClick={() => setKind(type)}
              >
                <Icon name={symbolOf(type)} />
                {label(options.types, type)} <small>{count}</small>
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <ul className={styles.grid} data-card={shop.cardStyle}>
        {shown.map((item, index) => (
          <li key={item.id} style={{ '--n': index } as CSSProperties}>
            <ShopCard
              item={item}
              category={label(options.types, item.type)}
              look={shop.cardStyle}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The storefront layout: category tiles, a featured row, highlights and a promo block. */
function Storefront({
  shop,
  items,
  options,
  onKind,
}: Props & { onKind: (kind: string | null) => void }) {
  const { storefront } = shop;
  const kinds = useMemo(() => categories(items), [items]);
  const featured = items.slice(0, 6);
  const promo = storefront.promo;
  return (
    <>
      {storefront.categories && kinds.length ? (
        <section id="shop-categories" className={styles.tiles} aria-labelledby="tiles-heading">
          <h2 id="tiles-heading">Shop by category</h2>
          <ul>
            {kinds.map(([type, count]) => (
              <li key={type}>
                <a
                  href="#shop-products"
                  onClick={() => {
                    onKind(type);
                  }}
                >
                  <span className={styles.tileArt} aria-hidden="true">
                    <Icon name={symbolOf(type)} />
                  </span>
                  <span className={styles.tileText}>
                    <strong>{label(options.types, type)}</strong>
                    <small>
                      {count} {count === 1 ? 'product' : 'products'}
                    </small>
                  </span>
                  <span className={styles.tileGo} aria-hidden="true">
                    →
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {storefront.featured && featured.length ? (
        <section className={styles.featured} aria-labelledby="featured-heading">
          <h2 id="featured-heading">{storefront.featuredTitle || 'Featured products'}</h2>
          <ul>
            {featured.map((item) => (
              <li key={item.id}>
                <ShopCard item={item} category={label(options.types, item.type)} look="classic" />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {storefront.highlights.length ? (
        <ul className={styles.highlights} aria-label="Why shop here">
          {storefront.highlights.map((item, index) => (
            <li key={index}>
              <span aria-hidden="true">
                <Icon name={item.icon as IconName} />
              </span>
              <div>
                <strong>{item.title}</strong>
                {item.text ? <small>{item.text}</small> : null}
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      {promo.enabled && promo.title ? (
        <section className={styles.promo} aria-labelledby="promo-heading">
          <span aria-hidden="true">
            <Icon name="spark" />
          </span>
          <div>
            <h2 id="promo-heading">{promo.title}</h2>
            {promo.text ? <p>{promo.text}</p> : null}
          </div>
          {promo.button && items.length ? (
            <a className={styles.cta} href="#shop-products">
              {promo.button} <span aria-hidden="true">→</span>
            </a>
          ) : null}
        </section>
      ) : null}
    </>
  );
}

/** The whole shop page. The public page and the editor's live preview both draw this. */
export function ShopPage(props: Props) {
  const { shop } = props;
  const [kind, setKind] = useState<string | null>(null);
  return (
    <div className={styles.shop} data-shop-theme={shop.theme} data-layout={shop.layout}>
      <Banner {...props} />
      {shop.layout === 'storefront' ? <Storefront {...props} onKind={setKind} /> : null}
      <Products {...props} kind={kind} setKind={setKind} />
    </div>
  );
}
