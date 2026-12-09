import styles from './reviews.module.css';

/** Five stars, filled to the nearest whole one. The number is always written beside them. */
export function Stars({ value }: { value: number }) {
  const full = Math.round(value);
  return (
    <span className={styles.stars} aria-hidden="true">
      <span>{'★'.repeat(full)}</span>
      {'★'.repeat(5 - full)}
    </span>
  );
}

export const ratingText = (rating?: { average: number; count: number }) =>
  rating?.count
    ? `${rating.average.toFixed(1)} · ${rating.count} ${rating.count === 1 ? 'review' : 'reviews'}`
    : 'No reviews yet';
