/** The sample shop's products, as the public shop and the Shop Studio draw them. */
import { priceText, shopProducts } from '../../demo/products';
import type { Shelf } from './storefront';

export const sampleShelf: Shelf[] = shopProducts.map((product) => ({
  id: product.id,
  title: product.title,
  href: `/marketplace/${product.id}`,
  cover: product.cover,
  category: product.category,
  version: product.version,
  price: priceText(product),
  amount: product.price,
  tags: product.tags,
  rating: product.rating,
  stamp: Date.parse(product.updated),
}));
