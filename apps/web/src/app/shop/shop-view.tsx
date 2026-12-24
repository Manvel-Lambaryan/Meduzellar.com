'use client';

/** The public shop, three pages under /shop/{address} (PDF 10.11–10.13). */
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { AppShell } from '../../components/shell/app-shell';
import { usePhone } from '../../components/shell/account-menu';
import { Icon } from '../../components/shell/icons';
import { toast } from '../../components/shell/toast';
import { Button } from '../../components/shell/ui';
import { ThemeProvider } from '../../components/theme/theme';
import { sellerStore } from '../../demo/seller';
import { liveDoc, pageIds, pageNames, studioStore, type PageId } from '../../demo/shop-studio';
import { api } from '../(auth)/api';
import {
  marketplace,
  shopBannerUrl,
  type Listing,
  type Options,
  type PublicShop,
} from '../seller/seller';
import { docOf, lookOf, shelfOf } from './live';
import { sampleShelf } from './sample';
import { Mark, pageHref, Storefront } from './storefront';
import styles from './shop-view.module.css';

type Loaded =
  | { state: 'loading' | 'missing' | 'sample' }
  | { state: 'live'; shop: PublicShop; items: Listing[]; options: Options };

function useShop(slug: string): Loaded {
  const [loaded, setLoaded] = useState<Loaded>({ state: 'loading' });
  useEffect(() => {
    const load = async () => {
      const [shop, options] = await Promise.all([
        api<{ shop: PublicShop; items: Listing[] }>(
          marketplace(`shops/${encodeURIComponent(slug)}`),
        ),
        api<Options>(marketplace('options')),
      ]);
      if (shop.ok && options.ok)
        return setLoaded({ state: 'live', ...shop.data, options: options.data });
      // Without the Marketplace service there is only the approved sample shop.
      if (!options.ok && options.status === 404) return setLoaded({ state: 'sample' });
      setLoaded({ state: 'missing' });
    };
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [slug]);
  return loaded;
}

function Shop({ slug, page }: { slug: string; page: PageId }) {
  const loaded = useShop(slug);
  const studio = studioStore.use();
  const { unlisted } = sellerStore.use();
  const phone = usePhone();
  const [followed, setFollowed] = useState(false);

  const view = useMemo(() => {
    if (loaded.state === 'live') {
      const { shop, items, options } = loaded;
      const banner = shop.bannerImage ? shopBannerUrl(shop.slug, shop.bannerImage) : null;
      return {
        doc: docOf(shop, items.length, banner),
        products: shelfOf(items, options),
        look: lookOf(shop),
      };
    }
    if (loaded.state !== 'sample') return null;
    const doc = liveDoc(studio);
    return doc.slug === slug
      ? {
          doc,
          products: sampleShelf.filter((product) => !unlisted.includes(product.id)),
          look: undefined,
        }
      : null;
  }, [loaded, studio, unlisted, slug]);

  const sample = loaded.state === 'sample';
  const following = sample ? studio.following : followed;
  const follow = () => {
    if (sample) {
      studioStore.set({ following: !following });
      toast(
        following ? 'You no longer follow this shop.' : 'You follow this shop in this preview.',
      );
    } else {
      // Following has no service yet.
      setFollowed(false);
      toast('Following shops isn’t available yet.');
    }
  };
  const followButton =
    view?.doc.followButton === false ? null : (
      <Button
        size={phone ? 'md' : 'sm'}
        aria-pressed={following}
        onClick={follow}
        className={styles.follow}
      >
        {following ? 'Following' : 'Follow shop'}
      </Button>
    );

  const name = view?.doc.name ?? 'Shop';
  const tabs = view ? (
    <nav className={styles.pages} aria-label="Shop pages">
      {pageIds.map((id) => (
        <Link key={id} href={pageHref(slug, id)} aria-current={page === id ? 'page' : undefined}>
          {pageNames[id]}
        </Link>
      ))}
    </nav>
  ) : null;

  return (
    <AppShell
      active="marketplace"
      title={name}
      ownHeading
      back="/marketplace"
      backToLast
      bare
      phoneEnd={view ? followButton : <span />}
    >
      {view ? (
        <>
          <div className={styles.bar}>
            <span className={styles.brand}>
              <Mark size={24} />
              {view.doc.name}
            </span>
            {tabs}
            <span className={styles.end}>
              {phone ? null : followButton}
              <button
                type="button"
                className={styles.round}
                aria-label="Save shop"
                aria-pressed={sample ? studio.kept : false}
                onClick={() => {
                  if (!sample) return toast('Saving shops isn’t available yet.');
                  studioStore.set({ kept: !studio.kept });
                  toast(
                    studio.kept ? 'Shop removed from your saved.' : 'Shop saved in this preview.',
                  );
                }}
              >
                <Icon name="heart" size={16} />
              </button>
              {sample ? (
                <Link
                  href={`${pageHref(slug, 'home')}#collections`}
                  className={styles.round}
                  aria-label="Collections"
                >
                  <Icon name="layers" size={16} />
                </Link>
              ) : null}
            </span>
          </div>
          <Storefront doc={view.doc} page={page} products={view.products} look={view.look} />
        </>
      ) : (
        <div className={styles.state}>
          <h1>Shop</h1>
          {loaded.state === 'loading' ? (
            <p role="status">Loading…</p>
          ) : (
            <p role="alert">This shop isn’t available.</p>
          )}
        </div>
      )}
    </AppShell>
  );
}

export function ShopView({ slug, page = 'home' }: { slug: string; page?: PageId | undefined }) {
  return (
    <ThemeProvider>
      <Shop slug={slug} page={page} />
    </ThemeProvider>
  );
}
