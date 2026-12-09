import Link from 'next/link';
import { Icon, type IconName } from '../seller/icons';
import { imageUrl, price, type Listing } from '../seller/seller';
import { ratingText, Stars } from '../marketplace/stars';
import styles from './shop.module.css';

/** One symbol per category: it decorates a shop banner and stands in for a missing picture. */
export const symbols: Record<string, IconName> = {
  projects: 'rocket',
  'source-code': 'file',
  plugins: 'box',
  designs: 'image',
  templates: 'layers',
  tools: 'gear',
  'digital-assets': 'spark',
};
export const symbolOf = (type: string): IconName => symbols[type] ?? 'spark';

type Props = { item: Listing; category: string; look: string };

/** A product as the shop shows it. Four looks, chosen by the seller. */
export function ShopCard({ item, category, look }: Props) {
  const cover = item.images[0];
  return (
    <Link href={`/marketplace/${item.id}`} className={styles.card} data-card={look}>
      <span className={styles.cardArt} data-empty={!cover || undefined}>
        {cover ? (
          <img src={imageUrl(item.id, cover)} alt="" />
        ) : (
          <Icon name={symbolOf(item.type)} />
        )}
        <b className={styles.cardPrice}>{price(item)}</b>
      </span>
      <span className={styles.cardBody}>
        <small>{category}</small>
        <strong>{item.title}</strong>
        <span className={styles.cardRating}>
          <Stars value={item.rating?.average ?? 0} /> {ratingText(item.rating)}
        </span>
      </span>
    </Link>
  );
}
