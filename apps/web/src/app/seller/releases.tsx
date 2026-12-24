'use client';

/** Seller workspace, the releases (PDF 9.5). */
import Link from 'next/link';
import { usePhone } from '../../components/shell/account-menu';
import tokens from '../../components/shell/tokens.module.css';
import { LinkButton, PageHead } from '../../components/shell/ui';
import { useSellerData, type Listing } from './data';
import { StateTag, Thumb } from './parts';
import { Gate, SellerFrame } from './workspace';
import styles from './workspace.module.css';

const version = (item: Listing) => (item.version ? `v${item.version}` : '—');

function Releases() {
  const data = useSellerData();
  const phone = usePhone();
  const rows = [...data.rows].sort((a, b) => b.stamp - a.stamp);
  return (
    <Gate data={data}>
      <PageHead title="Releases" text="The latest version of every product." />
      {!rows.length ? (
        <div className={styles.empty}>
          <p>You have no products yet.</p>
          <LinkButton kind="primary" href="/seller/products/new">
            Create your first product
          </LinkButton>
        </div>
      ) : phone ? (
        <ul className={styles.releaseRows} aria-label="Releases">
          {rows.map((item) => (
            <li key={item.id}>
              <Thumb src={item.cover} />
              <span className={styles.body}>
                <span className={styles.title}>{item.title}</span>
                <span className={styles.sub}>
                  {version(item)}
                  {item.updated ? `, ${item.updated}` : ''}
                </span>
              </span>
              <span className={styles.end}>
                <StateTag state={item.state} />
                <Link href={`/seller/products/${item.id}`}>
                  New release<span className={tokens.unseen}> of {item.title}</span>
                </Link>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <table className={styles.table}>
          <colgroup>
            <col style={{ width: '8rem' }} />
            <col />
            <col style={{ width: '6.5625rem' }} />
            <col style={{ width: '9.125rem' }} />
            <col style={{ width: '7.875rem' }} />
            <col style={{ width: '8.0625rem' }} />
          </colgroup>
          <thead>
            <tr>
              <th>
                <span className={tokens.unseen}>Cover</span>
              </th>
              <th>Product</th>
              <th>Version</th>
              <th>Status</th>
              <th>Updated</th>
              <th>
                <span className={tokens.unseen}>Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((item) => (
              <tr key={item.id}>
                <td>
                  <Thumb src={item.cover} />
                </td>
                <td>
                  <span className={styles.title}>{item.title}</span>
                </td>
                <td className={styles.date}>{version(item)}</td>
                <td>
                  <StateTag state={item.state} />
                </td>
                <td className={styles.date}>{item.updated}</td>
                <td>
                  <LinkButton href={`/seller/products/${item.id}`}>
                    New release<span className={tokens.unseen}> of {item.title}</span>
                  </LinkButton>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Gate>
  );
}

export function ReleasesPage() {
  return (
    <SellerFrame section="releases">
      <Releases />
    </SellerFrame>
  );
}
