'use client';

/** Seller workspace, the overview (PDF 9.1). */
import Link from 'next/link';
import { Icon } from '../../components/shell/icons';
import tokens from '../../components/shell/tokens.module.css';
import { LinkButton, PageHead, Tag, cx, ui } from '../../components/shell/ui';
import { checklist, sampleActivity } from '../../demo/seller';
import { useSellerData, type Listing, type SellerData } from './data';
import { Thumb } from './parts';
import { Gate, SellerFrame } from './workspace';
import styles from './workspace.module.css';

const editor = (item: Listing) => item.view ?? `/seller/products/${item.id}`;

function Metrics({ rows }: { rows: Listing[] }) {
  const count = (...states: Listing['state'][]) =>
    String(rows.filter((item) => states.includes(item.state)).length);
  const figures = [
    [
      'Published',
      'Published, live in the marketplace',
      count('Published'),
      'Live in the marketplace',
    ],
    ['Drafts', 'Drafts, not submitted', count('Draft', 'Not approved'), 'Not submitted'],
    ['In review', 'In review', count('In review'), 'Waiting for approval'],
    ['Gross sales', 'Gross sales, all time', '$0', 'All time, demo data'],
  ] as const;
  return (
    <dl className={styles.metrics}>
      {figures.map(([label, phone, value, note]) => (
        <div key={label}>
          <dt>
            <span className={ui.deskOnly}>{label}</span>
            <span className={ui.phoneOnly}>{phone}</span>
          </dt>
          <dd>{value}</dd>
          <p className={ui.deskOnly}>{note}</p>
        </div>
      ))}
    </dl>
  );
}

function Performance({ rows }: { rows: Listing[] }) {
  const shown = [...rows]
    .filter((item) => item.state !== 'Unlisted')
    .sort((a, b) => b.stamp - a.stamp);
  return (
    <section aria-labelledby="performance">
      <div className={styles.sectionHead}>
        <h2 id="performance">Product performance</h2>
        {rows.length ? (
          <Link className={styles.textLink} href="/seller/products">
            <span className={ui.deskOnly}>Manage all {rows.length} products</span>
            <span className={ui.phoneOnly}>All {rows.length}</span>
          </Link>
        ) : null}
      </div>
      {rows.length ? (
        <ul className={styles.performance}>
          {shown.slice(0, 6).map((item, index) => (
            <li key={item.id} className={index > 3 ? ui.deskOnly : undefined}>
              <Link href={editor(item)}>
                <Thumb src={item.cover} />
                <span>
                  <span className={styles.title}>{item.title}</span>
                  <span className={styles.sub}>
                    {item.category}
                    {item.version ? `, v${item.version}` : ''}
                  </span>
                </span>
                <span className={styles.price}>{item.price}</span>
                <span className={styles.sales}>
                  {item.sales} sales<span className={ui.phoneOnly}>, $0</span>
                </span>
                <span className={cx(styles.revenue, ui.deskOnly)}>$0</span>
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
    </section>
  );
}

function Storefront({ data }: { data: SellerData }) {
  const { shop } = data;
  if (!shop)
    return (
      <section className={cx(styles.card, styles.storeBody)}>
        <p className={styles.title}>Storefront</p>
        <p className={styles.sub}>You haven’t opened a shop yet.</p>
        <div className={styles.storeActions}>
          <LinkButton icon="edit" href="/seller/shop">
            Open Shop Studio
          </LinkButton>
        </div>
      </section>
    );
  return (
    <section className={styles.store} aria-label="Storefront">
      <div className={styles.storeArt}>
        {shop.cover ? <img src={shop.cover} alt="" /> : null}
        <p>
          <span>{shop.name}</span>
          <strong>{shop.headline}</strong>
        </p>
      </div>
      <div className={styles.storeBody}>
        <div className={styles.storeLine}>
          <div>
            <p className={styles.title}>Storefront</p>
            <p className={styles.sub}>/shop/{shop.slug}</p>
          </div>
          <Tag tone={shop.published ? 'ok' : 'plain'}>
            <i className={styles.pillDot} aria-hidden="true" />
            {shop.published ? `Published v${shop.version}` : 'Not published'}
          </Tag>
        </div>
        <div className={styles.storeActions}>
          <LinkButton icon="edit" href="/seller/shop">
            Edit storefront
          </LinkButton>
          {shop.published ? (
            <Link className={styles.textLink} href={`/shop/${shop.slug}`}>
              <Icon name="external" size={14} /> View public shop
            </Link>
          ) : null}
        </div>
      </div>
    </section>
  );
}

function Aside({ data }: { data: SellerData }) {
  const done = [
    Boolean(data.shop),
    Boolean(data.shop),
    data.rows.length > 0,
    Boolean(data.shop?.published),
  ];
  return (
    <div>
      <Storefront data={data} />
      <section className={styles.checklist} aria-labelledby="checklist">
        <h2 id="checklist">Publishing checklist</h2>
        <ul>
          {checklist.map((step, index) => (
            <li key={step} data-done={done[index]}>
              <Icon name={done[index] ? 'check' : 'more'} size={14} />
              {step}
              <span className={tokens.unseen}>{done[index] ? ', done' : ', not done'}</span>
            </li>
          ))}
        </ul>
      </section>
      {data.sample ? (
        <>
          <section className={styles.activity} aria-labelledby="activity">
            <h2 id="activity">Recent activity</h2>
            <ol>
              {sampleActivity.map((entry) => (
                <li key={entry.at}>
                  <Icon name="history" size={14} />
                  <span>
                    {entry.text}
                    <small>{entry.at}</small>
                  </span>
                </li>
              ))}
            </ol>
          </section>
          <p className={styles.eligible}>
            <Icon name="shield" size={14} />
            Seller eligible for new publications (demo).
          </p>
        </>
      ) : null}
    </div>
  );
}

function Overview() {
  const data = useSellerData();
  const { shop } = data;
  const where = !shop
    ? 'You haven’t opened a shop yet.'
    : shop.published
      ? `Your shop is live at /shop/${shop.slug}.`
      : 'Your shop isn’t public yet.';
  return (
    <Gate data={data}>
      <PageHead
        className={styles.overviewHead}
        title={shop?.name ?? 'Your shop'}
        text={data.sample ? `Demo seller. ${where}` : where}
      >
        {shop?.published ? (
          <LinkButton className={ui.deskOnly} size="lg" icon="external" href={`/shop/${shop.slug}`}>
            View public shop
          </LinkButton>
        ) : null}
      </PageHead>
      <Metrics rows={data.rows} />
      <div className={styles.overview}>
        <div>
          <Performance rows={data.rows} />
          <section className={styles.orders} aria-labelledby="orders">
            <h2 id="orders">Recent orders</h2>
            <p>No orders yet. New orders appear here with the buyer, licence and payment status.</p>
          </section>
        </div>
        <Aside data={data} />
      </div>
    </Gate>
  );
}

export function OverviewPage() {
  return (
    <SellerFrame section="overview">
      <Overview />
    </SellerFrame>
  );
}
