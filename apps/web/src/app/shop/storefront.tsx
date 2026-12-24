'use client';

/**
 * A shop page as the approved design draws it (PDF 10.11–10.13). The public shop, the Shop
 * Studio canvas and the draft preview all draw this, so what a seller edits is what visitors get.
 */
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { Icon, type IconName } from '../../components/shell/icons';
import { cx } from '../../components/shell/ui';
import { toast } from '../../components/shell/toast';
import { pageNames, type Block, type PageId, type ShopDoc, pageIds } from '../../demo/shop-studio';
import styles from './storefront.module.css';

/** A product as a shop shows it. */
export type Shelf = {
  id: string;
  title: string;
  href: string;
  cover: string | null;
  category: string;
  version: string | null;
  price: string;
  amount: number;
  tags: string[];
  rating?: { average: number; count: number } | undefined;
  /** Newer releases come first when sorting by date; 0 when the date is not known. */
  stamp: number;
  /** What stands in for the rating of a product without reviews. */
  fresh?: string | undefined;
};

/** A live shop's own choices of the Shop Basic service. */
export type Look = {
  theme?: string | undefined;
  bannerStyle?: string | undefined;
  cardStyle?: string | undefined;
  layout?: string | undefined;
};

export type StorefrontProps = {
  doc: ShopDoc;
  page: PageId;
  products: Shelf[];
  /** `canvas` is the builder and the draft preview: nothing in it navigates. */
  mode?: 'public' | 'canvas' | undefined;
  /** Which canvas: the builder, the draft preview, or the phone builder's small one. */
  frame?: 'builder' | 'preview' | 'pocket' | undefined;
  device?: 'desktop' | 'tablet' | 'phone' | undefined;
  look?: Look | undefined;
  /** The builder marks and selects blocks through this. */
  wrap?: ((block: Block, node: ReactNode) => ReactNode) | undefined;
  onPage?: ((page: PageId) => void) | undefined;
  headingLevel?: 1 | 2 | undefined;
};

type Draw = Omit<StorefrontProps, 'page'> & { page: PageId; canvas: boolean };

export const pageHref = (slug: string, page: PageId) =>
  `/shop/${slug}${page === 'home' ? '' : page === 'shop' ? '/products' : '/about'}`;

export const Mark = ({ size = 22 }: { size?: number | undefined }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className={styles.mark}>
    <path d="M3 20.5 7.2 3.5h2.6L12 13l2.2-9.5h2.6L21 20.5h-3.7l-1.9-8.6-2 8.6h-2.8l-2-8.6-1.9 8.6Z" />
  </svg>
);

const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((part) => part.charAt(0))
    .slice(0, 2)
    .join('')
    .toUpperCase();

/** A link of the shop: inert in the builder, where pages change with the tabs instead. */
function To({
  draw,
  page,
  href,
  className,
  children,
}: {
  draw: Draw;
  page?: PageId | undefined;
  href: string;
  className?: string | undefined;
  children: ReactNode;
}) {
  if (!draw.canvas)
    return (
      <Link href={href} className={className}>
        {children}
      </Link>
    );
  // In the builder a click picks the section; only the preview changes pages.
  const preview = draw.frame === 'preview';
  return (
    <button
      type="button"
      className={cx(styles.inert, className)}
      tabIndex={preview ? 0 : -1}
      onClick={() => preview && page && draw.onPage?.(page)}
    >
      {children}
    </button>
  );
}

function Rating({ product }: { product: Shelf }) {
  if (!product.rating?.count)
    return <span className={styles.fresh}>{product.fresh ?? 'New release'}</span>;
  return (
    <span className={styles.rating}>
      <Icon name="starFilled" size={12} />
      <span>{product.rating.average.toFixed(1)}</span>
      <small>({product.rating.count})</small>
    </span>
  );
}

const Cover = ({ src }: { src: string | null }) => (
  <span className={styles.art}>{src ? <img src={src} alt="" /> : <Icon name="box" />}</span>
);

export function ProductCard({
  product,
  draw,
  full,
  compact,
}: {
  product: Shelf;
  draw: Pick<Draw, 'canvas' | 'look' | 'onPage'>;
  full: boolean;
  /** A featured card: on a phone it keeps only its picture, name and price. */
  compact?: boolean | undefined;
}) {
  const title = draw.canvas ? (
    <span className={styles.cardTitle}>{product.title}</span>
  ) : (
    <Link href={product.href} className={styles.cardTitle}>
      {product.title}
    </Link>
  );
  return (
    <article
      className={styles.card}
      data-card={draw.look?.cardStyle}
      data-full={full || undefined}
      data-compact={(full && compact) || undefined}
    >
      <Cover src={product.cover} />
      <div className={styles.cardBody}>
        {full ? (
          <p className={styles.meta}>
            <span>
              {product.category}
              {product.version ? `, v${product.version}` : ''}
            </span>
            <Rating product={product} />
          </p>
        ) : null}
        <div className={styles.cardName}>
          <h3>{title}</h3>
          {full && !compact ? null : (
            <span className={cx(styles.price, full && styles.compactPrice)}>{product.price}</span>
          )}
        </div>
        {full ? (
          <>
            <ul className={styles.tags}>
              {product.tags.slice(0, 3).map((tag) => (
                <li key={tag}>{tag}</li>
              ))}
            </ul>
            <p className={styles.buy}>
              <span className={styles.price}>{product.price}</span>
              {draw.canvas ? (
                <span className={styles.view}>View product</span>
              ) : (
                <Link href={product.href} className={styles.view}>
                  View product
                </Link>
              )}
            </p>
          </>
        ) : null}
      </div>
    </article>
  );
}

function Hero({ block, draw }: { block: Extract<Block, { kind: 'hero' }>; draw: Draw }) {
  const [broken, setBroken] = useState('');
  const cover = block.cover && block.cover !== broken ? block.cover : '';
  const Title = draw.headingLevel === 2 ? 'h2' : 'h1';
  return (
    <header
      className={styles.hero}
      data-align={block.align}
      data-font={block.font}
      data-size={block.size}
      data-page={draw.page}
      data-banner={draw.look?.bannerStyle}
      data-layout={draw.look?.layout}
      data-cover={cover ? '' : undefined}
      style={{ ['--tall' as string]: block.height }}
    >
      {cover ? (
        <img
          className={styles.heroArt}
          src={cover}
          alt=""
          onError={() => setBroken(cover)}
          draggable={false}
        />
      ) : null}
      <div className={styles.heroText}>
        {block.showName ? <p className={styles.eyebrow}>{draw.doc.name}</p> : null}
        <Title className={styles.headline}>{block.headline}</Title>
        {block.text ? <p className={styles.supporting}>{block.text}</p> : null}
        {block.button ? (
          <To draw={draw} page="shop" href={pageHref(draw.doc.slug, 'shop')} className={styles.cta}>
            {block.button}
          </To>
        ) : null}
      </div>
    </header>
  );
}

const byIds = (products: Shelf[], ids: string[]) =>
  ids.flatMap((id) => products.filter((product) => product.id === id));

const and = (names: string[]) =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

const everything = 'All products';
const fresh = 'New releases';
const orders = ['Featured', 'Newest', 'Price: low to high', 'Price: high to low'] as const;
type Order = (typeof orders)[number];
const compare: Record<Order, ((a: Shelf, b: Shelf) => number) | null> = {
  Featured: null,
  Newest: (a, b) => b.stamp - a.stamp,
  'Price: low to high': (a, b) => a.amount - b.amount,
  'Price: high to low': (a, b) => b.amount - a.amount,
};

/** The Shop page: every published product, filtered and sorted. */
function Grid({ block, draw }: { block: Extract<Block, { kind: 'grid' }>; draw: Draw }) {
  const [kind, setKind] = useState(everything);
  const [order, setOrder] = useState<Order>('Featured');
  const newest = Math.max(0, ...draw.products.map((product) => product.stamp));
  // Released within the last three days of the newest one.
  const recent = (product: Shelf) => product.stamp > newest - 3 * 86_400_000;
  const kinds = [...new Set(draw.products.map((product) => product.category))];
  const chips = [everything, ...kinds.slice(0, 4), ...(newest ? [fresh] : [])];
  const matching = draw.products.filter((product) =>
    kind === everything ? true : kind === fresh ? recent(product) : product.category === kind,
  );
  const sort = compare[order];
  const shown = sort ? [...matching].sort(sort) : matching;
  const Title = draw.page === 'shop' && draw.headingLevel !== 2 ? 'h1' : 'h2';
  return (
    <section className={styles.grid} data-page={draw.page}>
      <Title className={styles.pageTitle}>{block.title}</Title>
      {block.text ? <p className={styles.lead}>{block.text}</p> : null}
      {draw.products.length ? (
        <>
          <div className={styles.chips} role="group" aria-label="Filter by category">
            {chips.map((name) => (
              <button
                key={name}
                type="button"
                aria-pressed={kind === name}
                onClick={() => setKind(name)}
              >
                {name}
              </button>
            ))}
          </div>
          <div className={styles.sortRow}>
            <p role="status">
              {shown.length} {shown.length === 1 ? 'product' : 'products'}
            </p>
            <label className={styles.sort}>
              <span>Sort by</span>
              <span className={styles.select}>
                <select value={order} onChange={(event) => setOrder(event.target.value as Order)}>
                  {orders.map((name) => (
                    <option key={name}>{name}</option>
                  ))}
                </select>
                <Icon name="chevronDown" size={14} />
              </span>
            </label>
          </div>
          <ul className={styles.shelf}>
            {shown.map((product) => (
              <li key={product.id}>
                <ProductCard product={product} draw={draw} full />
              </li>
            ))}
          </ul>
          <p className={styles.fine}>
            Product details and checkout open in the Meduzellar marketplace.
          </p>
        </>
      ) : (
        <div className={styles.soon}>
          <h2>Opening soon</h2>
          <p>This shop has no published products yet. Check back shortly.</p>
        </div>
      )}
    </section>
  );
}

function Faq({ block }: { block: Extract<Block, { kind: 'faq' }> }) {
  const [open, setOpen] = useState(0);
  return (
    <section className={styles.faq}>
      <h2 className={styles.sectionTitle}>{block.title}</h2>
      <ul>
        {block.items.map((item, index) => (
          <li key={item.q}>
            <h3>
              <button
                type="button"
                aria-expanded={open === index}
                onClick={() => setOpen(open === index ? -1 : index)}
              >
                {item.q}
                <Icon name={open === index ? 'close' : 'plus'} size={16} />
              </button>
            </h3>
            {open === index ? <p>{item.a}</p> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Seller({ block, draw }: { block: Extract<Block, { kind: 'seller' }>; draw: Draw }) {
  return (
    <aside className={styles.seller} aria-label="About the seller">
      <p className={styles.person}>
        <span aria-hidden="true">{initials(block.name)}</span>
        <span>
          <strong>{block.name}</strong>
          <small>{block.role}</small>
        </span>
      </p>
      <p className={styles.bio}>{block.bio}</p>
      {block.email ? (
        <p className={styles.mail}>
          <Icon name="link" size={15} className={styles.mailLink} />
          <Icon name="mail" size={16} className={styles.mailEnvelope} />
          {block.email}
        </p>
      ) : null}
      {draw.doc.messages ? (
        draw.canvas ? (
          <span className={styles.message}>
            <Icon name="chats" size={16} />
            Message the studio
          </span>
        ) : (
          <Link href="/chat" className={styles.message}>
            <Icon name="chats" size={16} />
            Message the studio
          </Link>
        )
      ) : null}
    </aside>
  );
}

const highlightIcon = (icon: string): IconName =>
  icon === 'code' || icon === 'file' || icon === 'help'
    ? icon
    : icon === 'box'
      ? 'box'
      : icon === 'shield'
        ? 'shield'
        : 'check';

function Section({ block, draw }: { block: Block; draw: Draw }) {
  switch (block.kind) {
    case 'hero':
      return <Hero block={block} draw={draw} />;
    case 'highlights':
      return block.items.length ? (
        <ul className={styles.highlights} aria-label="Why shop here">
          {block.items.map((item) => (
            <li key={item.title}>
              <Icon name={highlightIcon(item.icon)} size={18} />
              <span>
                <strong>{item.title}</strong>
                {item.text ? <small>{item.text}</small> : null}
              </span>
            </li>
          ))}
        </ul>
      ) : null;
    case 'featured': {
      const chosen = block.ids.length ? byIds(draw.products, block.ids) : draw.products.slice(0, 6);
      return chosen.length ? (
        <section className={styles.section}>
          <div className={styles.sectionHead}>
            <h2 className={styles.sectionTitle}>{block.title}</h2>
            <To draw={draw} page="shop" href={pageHref(draw.doc.slug, 'shop')}>
              <span className={styles.wideOnly}>View all products</span>
              <span className={styles.narrowOnly}>View all</span>
            </To>
          </div>
          <ul className={styles.featured}>
            {chosen.map((product) => (
              <li key={product.id}>
                <ProductCard product={product} draw={draw} full={!draw.canvas} compact />
              </li>
            ))}
          </ul>
        </section>
      ) : null;
    }
    case 'grid':
      return <Grid block={block} draw={draw} />;
    case 'collections':
      return (
        <section className={styles.section} id="collections">
          <h2 className={styles.sectionTitle}>{block.title}</h2>
          <ul className={styles.collections}>
            {block.items.map((item) => {
              const members = byIds(draw.products, item.ids);
              return (
                <li key={item.title}>
                  <span className={styles.pair}>
                    {members.slice(0, 2).map((product) => (
                      <Cover key={product.id} src={product.cover} />
                    ))}
                  </span>
                  <h3>{item.title}</h3>
                  <p>{item.text}</p>
                  <small>{and(members.map((product) => product.title))}</small>
                </li>
              );
            })}
          </ul>
        </section>
      );
    case 'categories': {
      const counts = new Map<string, number>();
      for (const product of draw.products)
        counts.set(product.category, (counts.get(product.category) ?? 0) + 1);
      return counts.size ? (
        <section className={styles.section}>
          <h2 className={styles.sectionTitle}>{block.title}</h2>
          <ul className={styles.categories}>
            {[...counts].map(([name, count]) => (
              <li key={name}>
                <To draw={draw} page="shop" href={pageHref(draw.doc.slug, 'shop')}>
                  <strong>{name}</strong>
                  <small>
                    {count} {count === 1 ? 'product' : 'products'}
                  </small>
                </To>
              </li>
            ))}
          </ul>
        </section>
      ) : null;
    }
    case 'gallery':
      return (
        <section className={styles.section}>
          <h2 className={styles.sectionTitle}>{block.title}</h2>
          <ul className={styles.gallery}>
            {block.items.map((item) => (
              <li key={item.caption}>
                <img src={item.src} alt="" />
                <p>{item.caption}</p>
              </li>
            ))}
          </ul>
        </section>
      );
    case 'text':
      return (
        <section className={styles.text}>
          <h2>{block.title}</h2>
          <p>{block.text}</p>
          {block.action ? (
            <To
              draw={draw}
              page="shop"
              href={pageHref(draw.doc.slug, 'shop')}
              className={styles.view}
            >
              {block.action}
            </To>
          ) : null}
        </section>
      );
    case 'image':
      return (
        <figure className={styles.picture}>
          <img src={block.src} alt={block.alt} />
        </figure>
      );
    case 'button':
      return (
        <p className={styles.lone}>
          <To draw={draw} page="shop" href={pageHref(draw.doc.slug, 'shop')} className={styles.cta}>
            {block.label}
          </To>
        </p>
      );
    case 'faq':
      return <Faq block={block} />;
    case 'seller':
      return <Seller block={block} draw={draw} />;
    case 'promo':
      return (
        <section className={styles.promo}>
          <div>
            <h2>{block.title}</h2>
            {block.text ? <p>{block.text}</p> : null}
          </div>
          {block.button ? (
            <To
              draw={draw}
              page="shop"
              href={pageHref(draw.doc.slug, 'shop')}
              className={styles.cta}
            >
              {block.button}
            </To>
          ) : null}
        </section>
      );
    case 'divider':
      return <hr className={styles.divider} />;
  }
}

/** The shop's own header inside the builder and the preview; the public page has it in the frame. */
function ShopHeader({ draw }: { draw: Draw }) {
  return (
    <div className={styles.shopHeader} data-shop-part="header">
      <span className={styles.brand}>
        <Mark />
        {draw.doc.name}
      </span>
      <nav aria-label="Shop pages">
        {pageIds.map((id) => (
          <button
            key={id}
            type="button"
            aria-current={draw.page === id ? 'page' : undefined}
            onClick={() => draw.onPage?.(id)}
          >
            {pageNames[id]}
          </button>
        ))}
      </nav>
      {draw.doc.followButton ? (
        <button
          type="button"
          className={styles.follow}
          onClick={() => toast('Visitors use this button on your public shop.')}
        >
          Follow shop
        </button>
      ) : (
        <span />
      )}
    </div>
  );
}

function ShopFooter({ draw }: { draw: Draw }) {
  return (
    <footer className={styles.footer} data-shop-part="footer">
      <div>
        <strong>{draw.doc.name}</strong>
        <p>{draw.doc.tagline}</p>
      </div>
      <nav aria-label="Shop footer">
        {pageIds.map((id) => (
          <To key={id} draw={draw} page={id} href={pageHref(draw.doc.slug, id)}>
            {pageNames[id]}
          </To>
        ))}
      </nav>
      <small>Powered by Meduzellar</small>
    </footer>
  );
}

export function Storefront(props: StorefrontProps) {
  const canvas = props.mode === 'canvas';
  const draw: Draw = { ...props, canvas };
  // The builder keeps hidden sections so they can be shown again; visitors never see them.
  const editing = canvas && props.frame !== 'preview';
  const blocks = props.doc.pages[props.page].filter((block) => editing || !block.hidden);
  const wrapped = (block: Block) => {
    const node = <Section block={block} draw={draw} />;
    return props.wrap ? props.wrap(block, node) : node;
  };
  // Questions sit beside the seller, and on About the story does.
  const rows: ReactNode[] = [];
  for (let index = 0; index < blocks.length; index += 1) {
    const block = blocks[index]!;
    const next = blocks[index + 1];
    if (block.kind === 'faq' && next?.kind === 'seller') {
      rows.push(
        <div key={block.id} className={styles.split} data-with="faq">
          {wrapped(block)}
          {wrapped(next)}
        </div>,
      );
      index += 1;
      continue;
    }
    if (block.kind === 'text') {
      let end = index;
      while (blocks[end]?.kind === 'text') end += 1;
      const after = blocks[end];
      if (after?.kind === 'seller') {
        rows.push(
          <div key={block.id} className={styles.split} data-with="story">
            <div>
              {blocks.slice(index, end).map((item) => (
                <div key={item.id}>{wrapped(item)}</div>
              ))}
            </div>
            {wrapped(after)}
          </div>,
        );
        index = end;
        continue;
      }
    }
    rows.push(<div key={block.id}>{wrapped(block)}</div>);
  }
  return (
    <div
      className={styles.shop}
      data-mode={canvas ? 'canvas' : 'public'}
      data-frame={props.frame}
      data-device={props.device}
      data-page={props.page}
      data-shop-theme={props.look?.theme ?? props.doc.theme}
      data-layout={props.look?.layout}
      data-live={props.look ? '' : undefined}
    >
      {canvas ? <ShopHeader draw={draw} /> : null}
      <div className={styles.blocks}>{rows}</div>
      <ShopFooter draw={draw} />
    </div>
  );
}
