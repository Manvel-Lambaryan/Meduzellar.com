'use client';

/** Seller workspace, orders (PDF 9.7). There is no checkout yet, so there are none. */
import { usePhone } from '../../components/shell/account-menu';
import { Icon } from '../../components/shell/icons';
import { LinkButton, PageHead, cx } from '../../components/shell/ui';
import { useSellerData } from './data';
import { Gate, SellerFrame } from './workspace';
import styles from './workspace.module.css';

function Orders() {
  const data = useSellerData();
  const phone = usePhone();
  return (
    <Gate data={data}>
      <PageHead title="Orders" text="Purchases of your products." />
      <div className={cx(styles.card, styles.ordersTable)}>
        <div className={styles.ordersHead} aria-hidden="true">
          {['Order', 'Product', 'Buyer', 'Licence', 'Payment', 'Amount'].map((name) => (
            <span key={name}>{name}</span>
          ))}
        </div>
        <div className={styles.empty}>
          <Icon name="card" size={28} />
          <h3>No orders yet</h3>
          <p>
            {phone
              ? 'Orders from your products appear here once buyers check out, with buyer, licence, payment and amount.'
              : 'Orders from your products appear here once buyers check out.'}
          </p>
          {data.shop?.published ? (
            <LinkButton icon="external" href={`/shop/${data.shop.slug}`}>
              View your shop
            </LinkButton>
          ) : (
            <LinkButton icon="building" href="/seller/shop">
              Open Shop Studio
            </LinkButton>
          )}
        </div>
      </div>
    </Gate>
  );
}

export function OrdersPage() {
  return (
    <SellerFrame section="orders">
      <Orders />
    </SellerFrame>
  );
}
