'use client';

/** Seller workspace, the products (PDF 9.2). */
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { usePhone } from '../../components/shell/account-menu';
import { Icon } from '../../components/shell/icons';
import { toast } from '../../components/shell/toast';
import {
  Chips,
  Count,
  LinkButton,
  PageHead,
  Select,
  Tabs,
  Tag,
  cx,
  ui,
} from '../../components/shell/ui';
import { toggleListing } from '../../demo/seller';
import { useSellerData, type Listing, type SellerData } from './data';
import { StateTag, Thumb } from './parts';
import { Gate, SellerFrame } from './workspace';
import styles from './workspace.module.css';

const tabs = ['All', 'Published', 'Drafts', 'In review', 'Unlisted'] as const;
type TabName = (typeof tabs)[number];
const inTab: Record<TabName, (item: Listing) => boolean> = {
  All: () => true,
  Published: (item) => item.state === 'Published',
  Drafts: (item) => item.state === 'Draft' || item.state === 'Not approved',
  'In review': (item) => item.state === 'In review',
  Unlisted: (item) => item.state === 'Unlisted',
};
const orders = ['Last updated', 'Title', 'Price'] as const;
type Order = (typeof orders)[number];
const compare: Record<Order, (a: Listing, b: Listing) => number> = {
  'Last updated': (a, b) => b.stamp - a.stamp,
  Title: (a, b) => a.title.localeCompare(b.title),
  Price: (a, b) => b.amount - a.amount,
};
const everything = 'All categories';

const editor = (item: Listing) => `/seller/products/${item.id}`;

function Actions({ data, item }: { data: SellerData; item: Listing }) {
  const listed = item.state !== 'Unlisted';
  return (
    <span className={styles.rowActions}>
      <Link href={item.view ?? editor(item)}>View</Link>
      <LinkButton href={editor(item)}>
        {item.state === 'Published' || item.state === 'Unlisted' ? 'Edit release' : 'Edit draft'}
      </LinkButton>
      {item.state === 'Published' || item.state === 'Unlisted' ? (
        <button
          type="button"
          // Taking a live product off the marketplace has no service yet.
          disabled={!data.sample}
          title={data.sample ? undefined : 'Unlisting isn’t available yet'}
          onClick={() => {
            toggleListing(item.id);
            toast(
              listed
                ? `${item.title} is unlisted in this preview.`
                : `${item.title} is listed again in this preview.`,
            );
          }}
        >
          {listed ? 'Unlist' : 'List'}
        </button>
      ) : (
        <span />
      )}
    </span>
  );
}

function Rows({ data, rows }: { data: SellerData; rows: Listing[] }) {
  return (
    <ul className={styles.products} aria-label="Your products">
      {rows.map((item) => (
        <li key={item.id}>
          <Thumb src={item.cover} />
          <span>
            <Link href={editor(item)} className={styles.title}>
              {item.title}
            </Link>
            <span className={styles.sub}>
              {item.category}
              {item.version ? `, v${item.version}` : ''}
            </span>
          </span>
          <span className={styles.amount}>{item.price}</span>
          <span>
            <StateTag state={item.state} dot />
          </span>
          <span className={styles.date}>{item.updated}</span>
          <Actions data={data} item={item} />
        </li>
      ))}
    </ul>
  );
}

function Desktop({ data }: { data: SellerData }) {
  const [tab, setTab] = useState<TabName>('All');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState(everything);
  const [order, setOrder] = useState<Order>('Last updated');
  const categories = useMemo(
    () => [everything, ...new Set(data.rows.map((item) => item.category))],
    [data.rows],
  );
  const shown = data.rows
    .filter(inTab[tab])
    .filter((item) => category === everything || item.category === category)
    .filter((item) => item.title.toLowerCase().includes(query.trim().toLowerCase()))
    .sort(compare[order]);

  return (
    <>
      <PageHead
        title="Products"
        text="Manage what you sell. Editing a published product creates a new release."
      />
      <Tabs
        className={styles.tabs}
        label="Product states"
        panelId="product-rows"
        value={tab}
        onChange={setTab}
        tabs={tabs.map((id) => ({
          id,
          label: (
            <>
              {id}
              <Count>{data.rows.filter(inTab[id]).length}</Count>
            </>
          ),
        }))}
      />
      <div className={styles.toolbar}>
        <label className={styles.find}>
          <Icon name="search" size={16} />
          <input
            type="search"
            aria-label="Search your products"
            placeholder="Search your products"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <Select
          className={styles.category}
          label="Category"
          quiet
          value={category}
          onChange={setCategory}
          options={categories}
        />
        <div className={styles.sort}>
          <span aria-hidden="true">Sort by</span>
          <Chips label="Sort by" options={orders} value={order} onChange={setOrder} />
        </div>
      </div>
      <div id="product-rows" role="tabpanel">
        {shown.length ? (
          <Rows data={data} rows={shown} />
        ) : (
          <div className={styles.empty}>
            <p>{data.rows.length ? 'No products match.' : 'You have no products yet.'}</p>
            {data.rows.length ? null : (
              <LinkButton kind="primary" href="/seller/products/new">
                Create your first product
              </LinkButton>
            )}
          </div>
        )}
      </div>
    </>
  );
}

function Phone({ data }: { data: SellerData }) {
  const count = (tab: TabName) => data.rows.filter(inTab[tab]).length;
  const rows = [...data.rows].sort(compare['Last updated']);
  const shopLine = !data.shop
    ? 'Not opened yet'
    : data.shop.published
      ? `Storefront live, v${data.shop.version}`
      : 'Storefront not published';
  return (
    <>
      <dl className={styles.counts}>
        {[
          ['Published', count('Published')],
          ['Drafts', count('Drafts')],
          ['In review', count('In review')],
          ['Sales', '$0'],
        ].map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <nav className={styles.jumps} aria-label="Selling">
        <Link href="/seller/shop">
          <Icon name="building" size={20} />
          <span>
            <span className={styles.title}>Shop Studio</span>
            <span className={styles.sub}>{shopLine}</span>
          </span>
          <Icon name="chevronRight" size={16} />
        </Link>
        <Link href="/seller">
          <Icon name="grid" size={20} />
          <span>
            <span className={styles.title}>Seller workspace</span>
            <span className={styles.sub}>Releases, review, orders and earnings</span>
          </span>
          <Icon name="chevronRight" size={16} />
        </Link>
      </nav>
      {rows.length ? (
        <ul className={styles.rows} aria-label="Your products">
          {rows.slice(0, data.sample ? 6 : rows.length).map((item) => (
            <li key={item.id}>
              <Link href={editor(item)}>
                <Thumb src={item.cover} />
                <span className={styles.body}>
                  <span className={styles.title}>{item.title}</span>
                  <span className={styles.sub}>
                    {item.price}
                    {item.version ? `, v${item.version}` : ''}
                  </span>
                </span>
                {item.state === 'Published' ? (
                  <Tag tone="ok">Live</Tag>
                ) : (
                  <StateTag state={item.state} />
                )}
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <div className={styles.empty}>
          <p>You have no products yet.</p>
          <LinkButton kind="primary" href="/seller/products/new">
            Create your first product
          </LinkButton>
        </div>
      )}
      <p className={styles.footnote}>A new release is checked by review before buyers see it.</p>
    </>
  );
}

export function ProductList() {
  const data = useSellerData();
  const phone = usePhone();
  return (
    <SellerFrame
      section="products"
      className={cx(styles.narrow)}
      {...(phone
        ? {
            title: 'My Products',
            noPills: true,
            phoneEnd: (
              <>
                {data.shop?.published ? (
                  <Link
                    href={`/shop/${data.shop.slug}`}
                    className={ui.iconButton}
                    aria-label="View public shop"
                  >
                    <Icon name="external" size={20} />
                  </Link>
                ) : null}
                <Link
                  href="/seller/products/new"
                  className={ui.iconButton}
                  aria-label="New product"
                >
                  <Icon name="plus" size={22} />
                </Link>
              </>
            ),
          }
        : {})}
    >
      <Gate data={data}>{phone ? <Phone data={data} /> : <Desktop data={data} />}</Gate>
    </SellerFrame>
  );
}
