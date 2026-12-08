'use client';

import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { api, generalMessage } from '../(auth)/api';
import { Icon } from '../seller/icons';
import { marketplace, type Reviews } from '../seller/seller';
import panel from './details.module.css';
import styles from './reviews.module.css';
import { ratingText, Stars } from './stars';

export function ReviewPanel({
  productId,
  onRated,
}: {
  productId: string;
  onRated: (reviews: Reviews) => void;
}) {
  const [data, setData] = useState<Reviews | null>(null);
  const [rating, setRating] = useState(0);
  const [name, setName] = useState('');
  const [body, setBody] = useState('');
  const [message, setMessage] = useState('');
  const [signIn, setSignIn] = useState(false);
  const [busy, setBusy] = useState(false);
  const path = marketplace(`catalog/${encodeURIComponent(productId)}/reviews`);

  useEffect(() => {
    const load = async () => {
      const result = await api<Reviews>(path);
      if (!result.ok) return;
      setData(result.data);
      const own = result.data.items.find((item) => item.mine);
      if (!own) return;
      setRating(own.rating);
      setName(own.name);
      setBody(own.body);
    };
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [path]);

  async function send(event: FormEvent) {
    event.preventDefault();
    if (!rating) return setMessage('Choose from 1 to 5 stars.');
    setBusy(true);
    setSignIn(false);
    const result = await api<Reviews>(path, { method: 'POST', body: { rating, name, body } });
    setBusy(false);
    if (result.ok) {
      setData(result.data);
      onRated(result.data);
      return setMessage('Your review is saved.');
    }
    if (result.status === 401) {
      setSignIn(true);
      return setMessage('Sign in to leave a review.');
    }
    setMessage(
      result.status === 403
        ? 'You can’t review this product: sellers cannot rate their own.'
        : generalMessage(result.error),
    );
  }

  // Closed (or unreachable): show nothing rather than a form that cannot work.
  if (!data) return null;
  const own = data.items.some((item) => item.mine);
  return (
    <section className={panel.panel}>
      <header className={panel.head}>
        <span className={panel.badge}>
          <Icon name="chat" />
        </span>
        <h2>Reviews</h2>
        <span className={styles.summary}>
          <Stars value={data.average} />
          {ratingText(data)}
        </span>
      </header>
      <form className={styles.form} onSubmit={(event) => void send(event)}>
        <fieldset className={styles.pick}>
          <legend>Your rating</legend>
          {[1, 2, 3, 4, 5].map((value) => (
            <label key={value} data-on={value <= rating || undefined}>
              <input
                type="radio"
                name="rating"
                value={value}
                checked={rating === value}
                aria-label={`${value} of 5 stars`}
                onChange={() => setRating(value)}
              />
              <span aria-hidden="true">★</span>
            </label>
          ))}
        </fieldset>
        <input
          aria-label="Your name (optional)"
          placeholder="Your name (optional)"
          maxLength={60}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <textarea
          aria-label="Your review"
          placeholder="What did you like, what could be better?"
          rows={3}
          maxLength={1000}
          value={body}
          onChange={(event) => setBody(event.target.value)}
        />
        <div className={styles.send}>
          <button type="submit" disabled={busy}>
            {own ? 'Update review' : 'Post review'}
          </button>
          <p role="status">
            {message} {signIn ? <Link href="/login">Sign in</Link> : null}
          </p>
        </div>
      </form>
      {data.items.length ? (
        <ul className={styles.list}>
          {data.items.map((item, index) => (
            <li key={index}>
              <div>
                <b>{item.name || 'Member'}</b>
                {item.mine ? <em>You</em> : null}
                <Stars value={item.rating} />
                <span className={styles.hidden}>{item.rating} of 5</span>
                <small>{item.date}</small>
              </div>
              {item.body ? <p>{item.body}</p> : null}
            </li>
          ))}
        </ul>
      ) : null}
      <p className={styles.note}>
        Names are typed by their authors. Reviews are not verified purchases.
      </p>
    </section>
  );
}
