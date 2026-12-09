'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { api } from '../(auth)/api';
import { ShopPage } from '../shop/shop-page';
import { base64, toWebp } from './files';
import { Icon } from './icons';
import {
  marketplace,
  shopBannerUrl,
  type Listing,
  type Options,
  type Product,
  type Shop,
  type Term,
} from './seller';
import { SellerShell, useRefusal } from './seller-shell';
import editor from './shop-editor.module.css';
import styles from './seller.module.css';

type Form = Pick<
  Shop,
  | 'slug'
  | 'name'
  | 'tagline'
  | 'about'
  | 'theme'
  | 'bannerStyle'
  | 'cardStyle'
  | 'bannerTitle'
  | 'bannerText'
  | 'published'
>;

const empty: Form = {
  slug: '',
  name: '',
  tagline: '',
  about: '',
  theme: 'ocean',
  bannerStyle: 'aurora',
  cardStyle: 'classic',
  bannerTitle: '',
  bannerText: '',
  published: false,
};

const toForm = (shop: Shop): Form => ({
  slug: shop.slug,
  name: shop.name,
  tagline: shop.tagline,
  about: shop.about,
  theme: shop.theme,
  bannerStyle: shop.bannerStyle,
  cardStyle: shop.cardStyle,
  bannerTitle: shop.bannerTitle,
  bannerText: shop.bannerText,
  published: shop.published,
});

/** The address is typed freely and tidied: lowercase letters, digits and single hyphens. */
const tidy = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-/, '');

const maxBanner = 1024 * 1024;

/** Stand-ins, so a shop with nothing published yet can still be judged by eye. */
const samples: Listing[] = [
  ['templates', 'Aurora UI Kit', 4900],
  ['source-code', 'Launchpad Starter', 8900],
  ['designs', 'Glass Icon Set', 1900],
  ['tools', 'Pixel Toolkit', 2900],
].map(([type, title, priceMinor], index) => ({
  id: `sample-${index}`,
  title: String(title),
  type: String(type),
  summary: '',
  description: '',
  fields: [],
  technologies: [],
  priceMinor: Number(priceMinor),
  currency: 'USD',
  details: {},
  images: [],
  package: null,
  forYou: false,
  rating: { average: 0, count: 0 },
}));

const listing = (product: Product): Listing => ({
  id: product.id,
  title: product.title,
  type: product.type,
  summary: product.summary,
  description: product.description,
  fields: product.fields,
  technologies: product.technologies,
  priceMinor: product.priceMinor,
  currency: product.currency,
  details: product.details,
  images: product.images,
  package: product.package,
  forYou: false,
  rating: { average: 0, count: 0 },
});

type Picks = { name: string; legend: string; value: string; terms: Term[]; card?: boolean };

/** A row of choices, each with a small drawing of what it does. */
function Pick({
  name,
  legend,
  value,
  terms,
  card = false,
  onChange,
}: Picks & { onChange: (code: string) => void }) {
  return (
    <fieldset className={editor.picks}>
      <legend>{legend}</legend>
      {terms.map((term) => (
        <label key={term.code}>
          <input
            type="radio"
            name={name}
            value={term.code}
            checked={value === term.code}
            onChange={() => onChange(term.code)}
          />
          <span
            className={editor.mini}
            aria-hidden="true"
            {...(card ? { 'data-mini-card': term.code } : { 'data-mini': term.code })}
          >
            {card ? <i /> : null}
          </span>
          {term.labels.en}
        </label>
      ))}
    </fieldset>
  );
}

function Editor() {
  const refusal = useRefusal();
  const [options, setOptions] = useState<Options | null>(null);
  const [shop, setShop] = useState<Shop | null>(null);
  const [form, setForm] = useState<Form>(empty);
  const [products, setProducts] = useState<Listing[]>([]);
  const [problem, setProblem] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop');
  // A chosen picture is shown at once and sent when the shop is saved.
  const [picture, setPicture] = useState<{ blob: Blob; url: string } | null>(null);
  const [removed, setRemoved] = useState(false);

  const load = useCallback(async () => {
    setProblem('');
    const [mine, config, list] = await Promise.all([
      api<{ shop: Shop | null }>(marketplace('seller/shop')),
      api<Options>(marketplace('options')),
      api<{ items: Product[] }>(marketplace('seller/products')),
    ]);
    if (!mine.ok) return setProblem(refusal(mine.status, mine.error));
    if (!config.ok) return setProblem(refusal(config.status, config.error));
    if (!config.data.shop?.bannerStyles || !config.data.shop.cardStyles)
      return setProblem('Shops are not open yet. If you just updated, restart the API.');
    setOptions(config.data);
    setShop(mine.data.shop);
    if (mine.data.shop) setForm(toForm(mine.data.shop));
    // What visitors will see: the published products. The preview works without them.
    if (list.ok)
      setProducts(list.data.items.filter((item) => item.status === 'PUBLISHED').map(listing));
    setLoaded(true);
  }, [refusal]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  useEffect(() => () => (picture ? URL.revokeObjectURL(picture.url) : undefined), [picture]);

  const update = (patch: Partial<Form>) => setForm((current) => ({ ...current, ...patch }));

  async function choose(file: File) {
    const blob = await toWebp(file).catch(() => null);
    if (!blob) return setMessage('This picture could not be read. Try a PNG, JPEG or WebP.');
    if (blob.size > maxBanner)
      return setMessage('This picture is too large. Choose one under 1 MB.');
    setMessage('');
    setRemoved(false);
    setPicture({ blob, url: URL.createObjectURL(blob) });
  }

  const bannerSrc = picture
    ? picture.url
    : !removed && shop?.bannerImage
      ? shopBannerUrl(shop.slug, shop.bannerImage)
      : null;

  const unsaved = useMemo(() => {
    const saved = shop ? toForm(shop) : empty;
    return Boolean(picture) || removed || JSON.stringify(saved) !== JSON.stringify(form);
  }, [shop, form, picture, removed]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (form.name.trim().length < 2) return setMessage('Give the shop a name (2+ characters).');
    if (form.slug.length < 3 || form.slug.endsWith('-')) {
      return setMessage('The address needs 3+ letters or digits, and cannot end with a hyphen.');
    }
    setBusy(true);
    const result = shop
      ? await api<Shop>(marketplace('seller/shop'), {
          method: 'PATCH',
          ifMatch: shop.version,
          body: form,
        })
      : await api<Shop>(marketplace('seller/shop'), { method: 'POST', body: form });
    if (!result.ok) {
      setBusy(false);
      if (result.status === 409) {
        await load();
        return setMessage('Your shop changed in another window. We loaded the latest version.');
      }
      if (result.status === 400) {
        return setMessage(
          result.error.fields?.some((item) => item.field === 'slug' && item.code === 'taken')
            ? 'That address is taken. Try another one.'
            : 'Some details were not accepted. Check them and try again. Some words are reserved.',
        );
      }
      return setMessage(refusal(result.status, result.error));
    }

    // The picture is its own upload, after the text is safe.
    let saved = result.data;
    let note = saved.published ? 'Saved. Your shop is public.' : 'Saved.';
    if (picture) {
      const sent = await api<Shop>(marketplace('seller/shop/banner'), {
        method: 'POST',
        ifMatch: saved.version,
        body: { data: await base64(picture.blob) },
      });
      if (sent.ok) {
        saved = sent.data;
        setPicture(null);
      } else {
        note = 'Saved, but the banner picture could not be uploaded. Try again.';
      }
    } else if (removed && saved.bannerImage) {
      const gone = await api<Shop>(marketplace('seller/shop/banner'), {
        method: 'DELETE',
        ifMatch: saved.version,
      });
      if (gone.ok) saved = gone.data;
    }
    setRemoved(false);
    setBusy(false);
    setShop(saved);
    setForm(toForm(saved));
    setMessage(note);
  }

  if (problem || !options?.shop || !loaded) {
    return (
      <>
        <h1>Your shop</h1>
        {problem ? (
          <>
            <p role="alert">{problem}</p>
            <button type="button" className={styles.secondary} onClick={() => void load()}>
              Try again
            </button>
          </>
        ) : (
          <p role="status">Loading…</p>
        )}
      </>
    );
  }

  const { limits, themes, bannerStyles, cardStyles } = options.shop;
  const shown = products.length ? products : samples;
  return (
    <>
      <div className={styles.heading}>
        <span className={styles.hero}>
          <Icon name="box" />
        </span>
        <div>
          <h1>Your shop</h1>
          <p>
            Design it and watch it change as you go. Nothing is public until you save and publish.{' '}
            {shop?.published ? 'Your shop is public.' : 'Your shop is private.'}
          </p>
        </div>
        {shop?.published ? (
          <Link className={styles.secondary} href={`/shop/${shop.slug}`}>
            <Icon name="rocket" />
            View shop
          </Link>
        ) : null}
        <button type="submit" form="shop" className={styles.primary} disabled={busy}>
          <Icon name="save" />
          {shop ? 'Save Shop' : 'Create Shop'}
        </button>
      </div>
      <p role="status" className={styles.message}>
        {message}
      </p>
      <div className={editor.studio}>
        <form
          id="shop"
          className={styles.column}
          onSubmit={(event) => void submit(event)}
          noValidate
        >
          <section className={styles.panel}>
            <header>
              <span className={styles.badge}>
                <Icon name="file" />
              </span>
              <h2>Shop details</h2>
              <small>Name, address and story</small>
            </header>
            <label>
              <span>Shop name</span>
              <input
                value={form.name}
                maxLength={limits.name}
                required
                placeholder="e.g., Sapphire Labs"
                onChange={(event) => update({ name: event.target.value })}
              />
            </label>
            <label>
              <span>Shop address</span>
              <input
                value={form.slug}
                maxLength={limits.slug}
                required
                spellCheck={false}
                autoCapitalize="none"
                placeholder="sapphire-labs"
                aria-describedby="shop-address"
                onChange={(event) => update({ slug: tidy(event.target.value) })}
              />
              <small id="shop-address">
                Your shop will be at /shop/{form.slug || 'your-address'}
              </small>
            </label>
            <label>
              <span>Tagline</span>
              <input
                value={form.tagline}
                maxLength={limits.tagline}
                placeholder="One line about what you make"
                onChange={(event) => update({ tagline: event.target.value })}
              />
            </label>
            <label>
              <span>About</span>
              <textarea
                rows={4}
                value={form.about}
                maxLength={limits.about}
                placeholder="Tell buyers who you are and what to expect."
                onChange={(event) => update({ about: event.target.value })}
              />
            </label>
          </section>

          <section className={styles.panel}>
            <header>
              <span className={styles.badge}>
                <Icon name="image" />
              </span>
              <h2>Banner</h2>
              <small>The first thing visitors see</small>
            </header>
            <Pick
              name="bannerStyle"
              legend="Banner style"
              value={form.bannerStyle}
              terms={bannerStyles}
              onChange={(code) => update({ bannerStyle: code })}
            />
            <label>
              <span>Banner title</span>
              <input
                value={form.bannerTitle}
                maxLength={limits.bannerTitle}
                placeholder={form.name || 'Defaults to the shop name'}
                onChange={(event) => update({ bannerTitle: event.target.value })}
              />
            </label>
            <label>
              <span>Banner description</span>
              <input
                value={form.bannerText}
                maxLength={limits.bannerText}
                placeholder={form.tagline || 'Defaults to the tagline'}
                onChange={(event) => update({ bannerText: event.target.value })}
              />
            </label>
            <div className={editor.banner}>
              <span>Banner picture</span>
              <div className={editor.upload}>
                {bannerSrc ? (
                  <img className={editor.thumb} src={bannerSrc} alt="Banner picture" />
                ) : null}
                <label className={styles.secondary}>
                  <Icon name="upload" />
                  {bannerSrc ? 'Change picture' : 'Choose picture'}
                  <input
                    type="file"
                    hidden
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      event.target.value = '';
                      if (file) void choose(file);
                    }}
                  />
                </label>
                {bannerSrc ? (
                  <button
                    type="button"
                    className={styles.secondary}
                    onClick={() => (picture ? setPicture(null) : setRemoved(true))}
                  >
                    Remove
                  </button>
                ) : null}
              </div>
              <small>Wide pictures work best. It is saved as WebP, under 1 MB.</small>
            </div>
          </section>

          <section className={styles.panel}>
            <header>
              <span className={styles.badge}>
                <Icon name="spark" />
              </span>
              <h2>Look</h2>
              <small>Colours and product cards</small>
            </header>
            <fieldset className={styles.chips}>
              <legend>Colour theme</legend>
              {themes.map((term) => (
                <label key={term.code} data-theme-choice={term.code}>
                  <input
                    type="radio"
                    name="theme"
                    value={term.code}
                    checked={form.theme === term.code}
                    onChange={() => update({ theme: term.code })}
                  />
                  <span className={styles.swatch} aria-hidden="true" />
                  {term.labels.en}
                </label>
              ))}
            </fieldset>
            <Pick
              name="cardStyle"
              legend="Product card style"
              value={form.cardStyle}
              terms={cardStyles}
              card
              onChange={(code) => update({ cardStyle: code })}
            />
          </section>

          <section className={styles.panel}>
            <header>
              <span className={styles.badge}>
                <Icon name="rocket" />
              </span>
              <h2>Visibility</h2>
              <small>Only your approved products are ever listed</small>
            </header>
            <div className={styles.chips}>
              <label>
                <input
                  type="checkbox"
                  checked={form.published}
                  onChange={(event) => update({ published: event.target.checked })}
                />
                Make my shop public
              </label>
            </div>
          </section>
        </form>

        <section className={editor.preview} aria-labelledby="preview-heading">
          <div className={editor.previewBar}>
            <h2 id="preview-heading">Live preview</h2>
            <span className={editor.badge} data-unsaved={unsaved || undefined}>
              {unsaved ? 'Not saved yet' : 'Matches your saved shop'}
            </span>
            <div className={editor.devices} role="group" aria-label="Preview size">
              <button
                type="button"
                aria-pressed={device === 'desktop'}
                onClick={() => setDevice('desktop')}
              >
                Desktop
              </button>
              <button
                type="button"
                aria-pressed={device === 'mobile'}
                onClick={() => setDevice('mobile')}
              >
                Mobile
              </button>
            </div>
          </div>
          <div
            className={editor.frame}
            data-device={device}
            tabIndex={0}
            role="group"
            aria-label="Shop preview, scrollable"
          >
            <div inert>
              <ShopPage
                shop={{
                  ...form,
                  slug: form.slug || 'your-shop',
                  name: form.name || 'Your shop',
                }}
                items={shown}
                options={options}
                bannerSrc={bannerSrc}
              />
            </div>
          </div>
          <p className={editor.note}>
            {products.length
              ? 'Showing your published products.'
              : 'Showing sample products until you have published ones.'}
          </p>
        </section>
      </div>
    </>
  );
}

export function ShopEditor() {
  return (
    <SellerShell>
      <Editor />
    </SellerShell>
  );
}
