'use client';

/** A small drawing of the Home page, as the overview and the version comparison show it. */
import { cx } from '../../../components/shell/ui';
import type { Block } from '../../../demo/shop-studio';
import type { Shelf } from '../../shop/storefront';
import styles from './miniature.module.css';

export type Mark = 'changed' | 'added';

const covers = (products: Shelf[], ids: string[]) =>
  ids.flatMap((id) => products.filter((product) => product.id === id && product.cover));

function Part({ block, products }: { block: Block; products: Shelf[] }) {
  switch (block.kind) {
    case 'hero':
      return (
        <div className={styles.hero}>
          {block.cover ? <img src={block.cover} alt="" /> : null}
          <span className={styles.headline}>{block.headline}</span>
          {block.button ? <span className={styles.button}>{block.button}</span> : null}
        </div>
      );
    case 'highlights':
      return (
        <div className={styles.row}>
          <i />
          <i />
          <i />
        </div>
      );
    case 'featured':
      return (
        <div>
          <span className={styles.label}>{block.title}</span>
          <div className={styles.row} data-kind="covers">
            {covers(products, block.ids.length ? block.ids : products.map((item) => item.id))
              .slice(0, 3)
              .map((product) => (
                <img key={product.id} src={product.cover ?? ''} alt="" />
              ))}
          </div>
        </div>
      );
    case 'collections':
      return (
        <div>
          <span className={styles.label}>{block.title}</span>
          <div className={styles.row} data-kind="blocks">
            <i />
            <i />
            <i />
          </div>
        </div>
      );
    case 'gallery':
      return (
        <div>
          <span className={styles.label}>{block.title}</span>
          <div className={styles.row} data-kind="shots">
            {block.items.slice(0, 4).map((item) => (
              <img key={item.caption} src={item.src} alt="" />
            ))}
          </div>
        </div>
      );
    case 'grid':
      return (
        <div>
          <span className={styles.label}>{block.title}</span>
          <div className={styles.row} data-kind="shots">
            {products.slice(0, 4).map((product) => (
              <img key={product.id} src={product.cover ?? ''} alt="" />
            ))}
          </div>
        </div>
      );
    case 'text':
      return (
        <div>
          <span className={styles.label}>{block.title}</span>
          <span className={styles.lines}>
            <i />
            <i />
          </span>
        </div>
      );
    case 'image':
      return <img className={styles.picture} src={block.src} alt="" />;
    case 'faq':
      return <i className={styles.faq} />;
    case 'divider':
      return <hr className={styles.rule} />;
    default:
      return <i className={styles.bar} />;
  }
}

export function Miniature({
  blocks,
  products,
  marks,
  className,
}: {
  blocks: Block[];
  products: Shelf[];
  marks?: Map<string, Mark> | undefined;
  className?: string | undefined;
}) {
  return (
    <div className={cx(styles.mini, className)} aria-hidden="true">
      <div className={styles.page}>
        <div className={styles.top}>
          <i />
          <i />
        </div>
        {blocks
          .filter((block) => !block.hidden)
          .map((block) => {
            const mark = marks?.get(block.id);
            return (
              <div key={block.id} className={styles.part} data-mark={mark} data-kind={block.kind}>
                <Part block={block} products={products} />
                {mark ? (
                  <span className={styles.badge}>{mark === 'added' ? 'Added' : 'Changed'}</span>
                ) : null}
              </div>
            );
          })}
      </div>
    </div>
  );
}
