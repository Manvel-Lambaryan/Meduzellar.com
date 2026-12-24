'use client';

/** Shop Studio overview (PDF 10.1): the storefront at a glance and what was published. */
import Link from 'next/link';
import { usePhone } from '../../../components/shell/account-menu';
import { Icon } from '../../../components/shell/icons';
import { Button, LinkButton, cx } from '../../../components/shell/ui';
import { pageIds, pageNames, type PageId } from '../../../demo/shop-studio';
import { pageHref } from '../../shop/storefront';
import { StudioFrame, tabHref } from './frame';
import { Miniature } from './miniature';
import styles from './overview.module.css';
import { draftStatus, type Studio } from './sample-studio';

const tileNotes: Record<PageId, string> = {
  home: 'Hero, products, FAQ',
  shop: 'All published products',
  about: 'Story and contact',
};

function Preview({ studio }: { studio: Studio }) {
  const doc = studio.state.draft;
  const hero = doc.pages.home.find((block) => block.kind === 'hero');
  const featured = doc.pages.home.find((block) => block.kind === 'featured');
  const cards = featured?.ids.length
    ? featured.ids.flatMap((id) => studio.products.filter((product) => product.id === id))
    : studio.products;
  return (
    <div className={styles.preview} aria-hidden="true">
      <div className={styles.previewHead}>
        <strong>{doc.name}</strong>
        <span>
          {pageIds.map((id) => (
            <span key={id}>{pageNames[id]}</span>
          ))}
        </span>
        <small>{pageHref(doc.slug, 'home')}</small>
      </div>
      {hero ? (
        <div className={styles.hero}>
          {hero.cover ? <img src={hero.cover} alt="" /> : null}
          {hero.showName ? <span className={styles.eyebrow}>{doc.name}</span> : null}
          <span className={styles.headline}>{hero.headline}</span>
          {hero.button ? <span className={styles.button}>{hero.button}</span> : null}
        </div>
      ) : null}
      <div className={styles.cards}>
        {cards.slice(0, 3).map((product) => (
          <span key={product.id} className={styles.card}>
            {product.cover ? <img src={product.cover} alt="" /> : <span />}
            <span>
              <strong>{product.title}</strong>
              <small>{product.price}</small>
            </span>
          </span>
        ))}
      </div>
    </div>
  );
}

/** Both counts are real zeroes: nothing counts visits before visitors arrive. */
function Stats() {
  return (
    <div>
      <div className={styles.stats}>
        <p>
          <span>Shop visits</span>
          <strong>0</strong>
        </p>
        <p>
          <span>Product clicks</span>
          <strong>0</strong>
        </p>
      </div>
      <p className={styles.note}>Counting starts when visitors arrive.</p>
    </div>
  );
}

/** A page drawn as blocks, in the tiles here and in the builder's page list. */
export function Thumb({ page, className }: { page: PageId; className?: string | undefined }) {
  return (
    <span className={cx(styles.thumb, className)} data-page={page} aria-hidden="true">
      <i />
      <i />
      <i />
      <i />
    </span>
  );
}

export function Overview({ studio }: { studio: Studio }) {
  const phone = usePhone();
  const { state, products, live, changes } = studio;
  const doc = state.draft;
  const address = pageHref(doc.slug, 'home');
  const checks: [string, boolean][] = [
    ['Review shop information', Boolean(doc.name && doc.tagline && doc.email)],
    ['Configure three pages', pageIds.every((id) => doc.pages[id].length > 0)],
    ['Manage products', products.length > 0],
    ['Validate and publish', state.versions.length > 0],
  ];
  const status = draftStatus(studio);
  return (
    <StudioFrame
      tab="overview"
      name={live.name}
      live={studio.liveLabel}
      status={status}
      actions={
        <>
          <LinkButton icon="eye" size="sm" href="/seller/shop?view=preview">
            Preview draft
          </LinkButton>
          <Button icon="publish" size="sm" onClick={studio.publishNow}>
            Publish
          </Button>
        </>
      }
      phone={{
        title: 'Shop Studio',
        back: '/seller',
        actions: (
          <>
            <Link
              href="/seller/shop?view=preview"
              className={styles.icon}
              aria-label="Preview draft"
            >
              <Icon name="eye" size={20} />
            </Link>
            <button
              type="button"
              className={styles.icon}
              aria-label="Publish"
              onClick={studio.publishNow}
            >
              <Icon name="publish" size={20} />
            </button>
          </>
        ),
      }}
    >
      <div className={styles.page}>
        <div className={styles.column}>
          <p className={styles.phoneStatus}>
            <span data-live>{studio.liveLabel.label}</span>
            <span>{status.label}</span>
          </p>
          <div className={styles.intro}>
            <div>
              <h1>Design and publish your storefront.</h1>
              <p>Three pages under {address}. Product details and checkout stay with Meduzellar.</p>
            </div>
            <div className={styles.introActions}>
              <Link href={address} className={styles.viewShop}>
                <Icon name="external" size={15} />
                View public shop
              </Link>
              <LinkButton
                kind="primary"
                size="lg"
                icon={phone ? undefined : 'edit'}
                href={tabHref('builder')}
              >
                Edit storefront
              </LinkButton>
            </div>
          </div>
          {phone ? (
            <>
              <Miniature blocks={doc.pages.home} products={products} className={styles.mini} />
              <Stats />
            </>
          ) : (
            <Preview studio={studio} />
          )}
          <ul className={styles.tiles}>
            {pageIds.map((id) => (
              <li key={id}>
                <Thumb page={id} />
                <Link
                  href={tabHref('builder')}
                  className={styles.tileLink}
                  onClick={() =>
                    studio.setCanvas({ page: id, selected: doc.pages[id][0]?.id ?? '' })
                  }
                >
                  <strong>{pageNames[id]}</strong>
                  <span>{tileNotes[id]}</span>
                </Link>
                <Icon name="edit" size={16} />
              </li>
            ))}
          </ul>
        </div>

        <aside className={styles.side} aria-label="Shop activity">
          {phone ? null : <Stats />}
          <section className={styles.block}>
            <h2>Publishing checklist</h2>
            <ul className={styles.checks}>
              {checks.map(([label, done]) => (
                <li key={label} data-done={done || undefined}>
                  <Icon name={done ? 'check' : 'minus'} size={16} />
                  {label}
                  <span className={styles.unseen}>{done ? ', done' : ', not done'}</span>
                </li>
              ))}
            </ul>
          </section>

          <section className={styles.block}>
            <h2>Recent edits</h2>
            <ul className={styles.edits}>
              {state.versions.slice(0, 2).map((version) => (
                <li key={version.number}>
                  <Icon name="history" size={15} />
                  <span>
                    {version.note}
                    <small>Published {version.at}</small>
                  </span>
                </li>
              ))}
            </ul>
            <Link href={tabHref('versions')} className={styles.more}>
              See version history
              {changes.length ? (
                <span className={styles.unseen}>, {changes.length} changes not published</span>
              ) : null}
            </Link>
          </section>

          <section className={cx(styles.block, styles.developer)}>
            <div>
              <h2>Developer mode</h2>
              <p>Edit sections in code.</p>
            </div>
            <LinkButton icon="code" size="sm" href={tabHref('developer')}>
              Open
            </LinkButton>
          </section>
        </aside>
      </div>
    </StudioFrame>
  );
}
