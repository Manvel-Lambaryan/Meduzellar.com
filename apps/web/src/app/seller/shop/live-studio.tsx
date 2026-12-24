'use client';

/**
 * The Shop Studio for a real Shop Basic shop. The visual builder and the settings are the
 * existing shop editor; the other tools say what the service does not offer yet.
 */
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Icon } from '../../../components/shell/icons';
import { LinkButton } from '../../../components/shell/ui';
import { pageIds, pageNames } from '../../../demo/shop-studio';
import { api } from '../../(auth)/api';
import { pageHref } from '../../shop/storefront';
import { marketplace, type Shop } from '../seller';
import seller from '../seller.module.css';
import { ShopEditor } from '../shop-editor';
import { StudioFrame, tabHref, tabs, type TabId } from './frame';
import styles from './live.module.css';
import type { ViewId } from './studio';

const later: Partial<Record<TabId, string>> = {
  developer: 'Editing code isn’t available for live shops yet.',
  media: 'The media library isn’t available for live shops yet.',
  animations: 'Animations aren’t available for live shops yet.',
  versions: 'Version history isn’t available for live shops yet.',
};

export function LiveStudio({ view }: { view: ViewId }) {
  const tab: TabId = view === 'preview' ? 'builder' : view;
  const editing = tab === 'builder' || tab === 'settings';
  const [shop, setShop] = useState<Shop | null>(null);
  const onShop = useCallback((value: Shop | null) => setShop(value), []);
  // Once opened, the editor stays on the page, so a look at another tool loses nothing.
  const [opened, setOpened] = useState(editing);
  if (editing && !opened) setOpened(true);

  useEffect(() => {
    // The editor reads the shop itself.
    if (opened) return;
    let current = true;
    void api<{ shop: Shop | null }>(marketplace('seller/shop')).then((result) => {
      if (current && result.ok) setShop(result.data.shop);
    });
    return () => {
      current = false;
    };
  }, [opened]);

  const published = shop?.published ? shop : null;
  const label = tabs.find((item) => item.id === tab)?.label ?? '';

  return (
    <StudioFrame
      tab={tab}
      name={shop?.name ?? 'Your shop'}
      live={{ label: published ? 'Live' : 'Not published', on: Boolean(published) }}
      phone={{
        title: tab === 'overview' ? 'Shop Studio' : label,
        back: tab === 'overview' ? '/seller' : tabHref('overview'),
      }}
    >
      {opened ? (
        <div className={`${seller.main} ${styles.editor}`} hidden={!editing}>
          <ShopEditor onShop={onShop} />
        </div>
      ) : null}

      {tab === 'overview' ? (
        <div className={styles.page}>
          <h1>Design and publish your storefront.</h1>
          <p>
            {published
              ? `Your shop is public at /shop/${published.slug}. `
              : 'Your shop is not public yet. '}
            Product details and checkout stay with Meduzellar.
          </p>
          <div className={styles.row}>
            <LinkButton kind="primary" size="lg" icon="edit" href={tabHref('builder')}>
              Edit storefront
            </LinkButton>
            {published ? (
              <LinkButton size="lg" icon="external" href={`/shop/${published.slug}`}>
                View public shop
              </LinkButton>
            ) : null}
          </div>
        </div>
      ) : null}

      {tab === 'pages' ? (
        <div className={styles.page}>
          <h1>Pages</h1>
          <p>Every shop has these three pages. The builder changes what they show.</p>
          <ul className={styles.pages}>
            {pageIds.map((id) => (
              <li key={id}>
                <strong>{pageNames[id]}</strong>
                {published ? (
                  <Link href={pageHref(published.slug, id)}>
                    <Icon name="external" size={15} />
                    View<span className={styles.unseen}> {pageNames[id]} page</span>
                  </Link>
                ) : (
                  <span>Not public</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {later[tab] ? (
        <div className={styles.page}>
          <h1>{label}</h1>
          <p role="status">{later[tab]}</p>
          <div className={styles.row}>
            <LinkButton size="lg" href={tabHref('builder')}>
              Back to the Visual Builder
            </LinkButton>
          </div>
        </div>
      ) : null}
    </StudioFrame>
  );
}
