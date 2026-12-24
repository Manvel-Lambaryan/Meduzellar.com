'use client';

/** Seller workspace, earnings (PDF 9.8) and the sample sales chart (PDF 9.9). */
import { useState } from 'react';
import { usePhone } from '../../components/shell/account-menu';
import { Icon } from '../../components/shell/icons';
import { Button, PageHead, Tag, cx } from '../../components/shell/ui';
import { sampleSales, sampleUnits, sellerStore } from '../../demo/seller';
import { useSellerData } from './data';
import { SalesChart, SalesTable } from './sales-chart';
import { Gate, SellerFrame } from './workspace';
import styles from './workspace.module.css';

const total = sampleSales.reduce((sum, day) => sum + day.amount, 0);

function Earnings() {
  const data = useSellerData();
  const phone = usePhone();
  const { earnings: shown } = sellerStore.use();
  const [table, setTable] = useState(false);
  const figures = [
    ['Gross sales', shown ? `$${total}` : '$0'],
    ['Units sold', shown ? String(sampleUnits) : '0'],
    ['Refunds', '0'],
  ] as const;
  const switchView = (
    <Button
      kind={phone ? 'outline' : 'link'}
      size={phone ? 'md' : 'sm'}
      onClick={() => setTable(!table)}
    >
      {table ? 'View as chart' : 'View as table'}
    </Button>
  );
  const sample = (
    <Button
      size={phone ? (shown ? 'md' : 'lg') : 'sm'}
      wide={phone && !shown}
      onClick={() => {
        setTable(false);
        sellerStore.set({ earnings: !shown });
      }}
    >
      {shown ? 'Hide sample' : 'Preview with sample data'}
    </Button>
  );

  return (
    <Gate data={data}>
      <PageHead title="Earnings" text="Gross sales from your products." />
      <dl className={cx(styles.metrics, styles.fixed)}>
        {figures.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
            {shown ? <p data-tone="warn">Sample data</p> : null}
          </div>
        ))}
      </dl>
      <div className={styles.chartHead}>
        <h2>Daily gross sales</h2>
        {shown ? (
          <div className={styles.chartActions}>
            <Tag tone="warn">Sample data, not your sales</Tag>
            {phone ? null : (
              <>
                {switchView}
                {sample}
              </>
            )}
          </div>
        ) : phone ? null : (
          sample
        )}
      </div>
      {shown ? (
        table ? (
          <SalesTable data={sampleSales} />
        ) : (
          <SalesChart data={sampleSales} />
        )
      ) : (
        <div className={cx(styles.card, styles.empty, styles.chartCard)}>
          <Icon name="card" size={28} />
          <h3>No sales yet</h3>
          <p>When orders arrive, daily gross sales appear here.</p>
        </div>
      )}
      {phone ? (
        shown ? (
          <div className={styles.chartFoot}>
            {switchView}
            {sample}
          </div>
        ) : (
          <div className={styles.chartButton}>{sample}</div>
        )
      ) : null}
    </Gate>
  );
}

export function EarningsPage() {
  return (
    <SellerFrame section="earnings">
      <Earnings />
    </SellerFrame>
  );
}
