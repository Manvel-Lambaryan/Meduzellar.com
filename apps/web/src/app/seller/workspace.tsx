'use client';

/** The frame of the seller workspace: its second row, its phone bar and section pills. */
import type { ReactNode } from 'react';
import Link from 'next/link';
import { AppShell, SecondNav, type ShellProps } from '../../components/shell/app-shell';
import { Icon } from '../../components/shell/icons';
import { Button, ChipLinks, Empty, LinkButton, cx, ui } from '../../components/shell/ui';
import { ThemeProvider } from '../../components/theme/theme';
import type { SellerData } from './data';
import styles from './workspace.module.css';

export type SellerTab =
  'overview' | 'products' | 'releases' | 'queue' | 'orders' | 'earnings' | 'support';

const sections: { id: SellerTab; label: string; href: string }[] = [
  { id: 'overview', label: 'Overview', href: '/seller' },
  { id: 'products', label: 'Products', href: '/seller/products' },
  { id: 'releases', label: 'Releases', href: '/seller/releases' },
  { id: 'queue', label: 'Review queue', href: '/seller/queue' },
  { id: 'orders', label: 'Orders', href: '/seller/orders' },
  { id: 'earnings', label: 'Earnings', href: '/seller/earnings' },
  { id: 'support', label: 'Support cases', href: '/seller/support' },
];

/** The phone row starts one section before the open one, round the end to the start. */
const rotated = (current: SellerTab) => {
  const at = sections.findIndex((section) => section.id === current);
  const start = at > 0 ? at - 1 : 0;
  return [...sections.slice(start), ...sections.slice(0, start)];
};

type FrameProps = Omit<ShellProps, 'active' | 'second' | 'tab' | 'children'> & {
  section: SellerTab;
  /** Pages with their own main action keep "New product" quiet. */
  quietNew?: boolean | undefined;
  /** Phone pages without the section pills. */
  noPills?: boolean | undefined;
  children: ReactNode;
};

export function SellerFrame({
  section,
  quietNew,
  noPills,
  children,
  className,
  ...shell
}: FrameProps) {
  return (
    <ThemeProvider>
      <AppShell
        active="marketplace"
        tab="menu"
        ownHeading
        title="Seller workspace"
        back="/home"
        backToLast
        phoneEnd={
          <Link href="/seller/products/new" className={ui.iconButton} aria-label="New product">
            <Icon name="plus" size={22} />
          </Link>
        }
        second={
          <>
            <p className={styles.where}>
              <Icon name="box" size={16} />
              Seller workspace
            </p>
            <SecondNav label="Seller workspace" current={section} items={sections}>
              <LinkButton href="/seller/shop" icon="building">
                Shop Studio
              </LinkButton>
              <LinkButton
                href="/seller/products/new"
                icon="plus"
                kind={quietNew ? 'outline' : 'primary'}
              >
                New product
              </LinkButton>
            </SecondNav>
          </>
        }
        {...shell}
      >
        {noPills ? null : (
          <div className={styles.pills}>
            <ChipLinks label="Seller sections" current={section} items={rotated(section)} />
          </div>
        )}
        <div className={cx(styles.page, className)}>{children}</div>
      </AppShell>
    </ThemeProvider>
  );
}

/** Loading, refusal and outage take the place of a page's content. */
export function Gate({ data, children }: { data: SellerData; children: ReactNode }) {
  if (data.state === 'loading')
    return (
      <p className={styles.note} role="status">
        Loading your products…
      </p>
    );
  if (data.state === 'refused')
    return (
      <Empty title="Your seller workspace isn’t available" className={styles.gate}>
        <p role="alert">{data.message}</p>
        <Button onClick={() => void data.retry()}>Try again</Button>
      </Empty>
    );
  return children;
}
