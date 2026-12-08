'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  useCallback,
  useEffect,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { api } from '../(auth)/api';
import {
  label,
  marketplace,
  statusLabel,
  toMinor,
  type Details,
  type Options,
  type Product,
  type Term,
} from './seller';
import { ProductCard } from '../marketplace/product-card';
import { CodePackage, Gallery } from './files';
import { Icon, type IconName } from './icons';
import { SellerShell, useRefusal } from './seller-shell';
import styles from './seller.module.css';

type Form = {
  title: string;
  type: string;
  summary: string;
  description: string;
  fields: string[];
  technologies: string[];
  price: string;
  details: Details;
};

const blank: Form = {
  title: '',
  type: '',
  summary: '',
  description: '',
  fields: [],
  technologies: [],
  price: '',
  details: {},
};

const toForm = (product: Product): Form => ({
  title: product.title,
  type: product.type,
  summary: product.summary,
  description: product.description,
  fields: product.fields,
  technologies: product.technologies,
  details: product.details ?? {},
  price: product.priceMinor === null ? '' : (product.priceMinor / 100).toFixed(2),
});

function Picks({
  legend,
  terms,
  selected,
  max,
  onChange,
}: {
  legend: string;
  terms: Term[];
  selected: string[];
  max: number;
  onChange: (selected: string[]) => void;
}) {
  return (
    <fieldset className={styles.chips}>
      <legend>
        {legend} ({selected.length}/{max})
      </legend>
      {terms.map((term) => {
        const checked = selected.includes(term.code);
        return (
          <label key={term.code}>
            <input
              type="checkbox"
              checked={checked}
              disabled={!checked && selected.length >= max}
              onChange={() =>
                onChange(
                  checked
                    ? selected.filter((code) => code !== term.code)
                    : [...selected, term.code],
                )
              }
            />
            {term.labels.en}
          </label>
        );
      })}
    </fieldset>
  );
}

function Card({
  icon,
  title,
  hint,
  children,
}: {
  icon: IconName;
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <section className={styles.panel}>
      <header>
        <span className={styles.badge}>
          <Icon name={icon} />
        </span>
        <h2>{title}</h2>
        {hint ? <small>{hint}</small> : null}
      </header>
      {children}
    </section>
  );
}

function Select({
  label: text,
  terms,
  value,
  onChange,
}: {
  label: string;
  terms: Term[];
  value: string | undefined;
  onChange: (value: string | undefined) => void;
}) {
  return (
    <label>
      {text}
      <select value={value ?? ''} onChange={(event) => onChange(event.target.value || undefined)}>
        <option value="">Choose…</option>
        {terms.map((term) => (
          <option key={term.code} value={term.code}>
            {term.labels.en}
          </option>
        ))}
      </select>
    </label>
  );
}

const required = (
  <span className={styles.required} aria-hidden="true">
    *
  </span>
);

function Editor({ productId }: { productId: string }) {
  const router = useRouter();
  const refusal = useRefusal();
  const isNew = productId === 'new';
  const path = marketplace(`seller/products/${encodeURIComponent(productId)}`);
  const [options, setOptions] = useState<Options | null>(null);
  const [form, setForm] = useState<Form>(blank);
  const [version, setVersion] = useState(0);
  const [saved, setSaved] = useState<Pick<Product, 'status' | 'reviewNote' | 'images' | 'package'>>(
    { status: 'DRAFT', reviewNote: '', images: [], package: null },
  );
  const [problem, setProblem] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setProblem('');
    // For a new draft the list call only checks that this account may sell.
    const [catalog, current] = await Promise.all([
      api<Options>(marketplace('options')),
      api<Product>(isNew ? marketplace('seller/products') : path),
    ]);
    if (!current.ok) return setProblem(refusal(current.status, current.error));
    if (!catalog.ok) return setProblem(refusal(catalog.status, catalog.error));
    if (!isNew) {
      setForm(toForm(current.data));
      setVersion(current.data.version);
      setSaved(current.data);
    }
    setOptions(catalog.data);
  }, [isNew, path, refusal]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const update = (patch: Partial<Form>) => {
    setMessage('');
    setForm((value) => ({ ...value, ...patch }));
  };

  const detail = (patch: Details) => update({ details: { ...form.details, ...patch } });
  const [tag, setTag] = useState('');

  function addTag(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const value = tag.trim();
    const tags = form.details.tags ?? [];
    if (!value || tags.includes(value) || tags.length >= 10) return;
    detail({ tags: [...tags, value] });
    setTag('');
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const publish =
      (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'publish';
    if (busy) return;
    const priceMinor = toMinor(form.price);
    if (form.title.trim().length < 3) return setMessage('Give the product a name (3+ characters).');
    if (!form.type) return setMessage('Choose a product type.');
    if (priceMinor === undefined || (priceMinor ?? 0) > (options?.limits.priceMinor ?? 0)) {
      return setMessage('Enter the price as a number, like 49 or 49.50.');
    }
    const { title, type, summary, description, fields, technologies, details } = form;
    if ([details.demoUrl, details.docsUrl].some((url) => url && !url.startsWith('https://'))) {
      return setMessage('Links must start with https://');
    }
    const body = { title, type, summary, description, fields, technologies, priceMinor, details };
    setBusy(true);
    const result = isNew
      ? await api<Product>(marketplace('seller/products'), { method: 'POST', body })
      : await api<Product>(path, { method: 'PATCH', ifMatch: version, body });
    setBusy(false);
    if (result.ok) {
      let product = result.data;
      let note = 'Draft saved.';
      if (publish) {
        const sentToReview = await api<Product>(
          marketplace(`seller/products/${product.id}/submission`),
          { method: 'POST', ifMatch: product.version },
        );
        if (sentToReview.ok) {
          product = sentToReview.data;
          note =
            product.status === 'PUBLISHED'
              ? 'Published.'
              : 'Sent for review. It appears in the catalog once approved.';
        } else {
          note =
            'Draft saved. To publish, add both descriptions, a price, a field and the code ZIP.';
        }
      }
      if (isNew) return router.replace(`/seller/products/${product.id}`);
      setForm(toForm(product));
      setVersion(product.version);
      setSaved(product);
      return setMessage(note);
    }
    if (result.status === 409) {
      if (isNew) return setMessage('You have reached the draft limit.');
      await load();
      return setMessage('This draft changed in another window. We loaded the latest version.');
    }
    setMessage(
      result.status === 400
        ? 'Some details were not accepted. Check them and try again.'
        : refusal(result.status, result.error),
    );
  }

  // A file change is saved at once; unsaved text in the form is left as it is.
  const filesChanged = (product: Product) => {
    setVersion(product.version);
    setSaved(product);
  };
  const files = isNew ? null : { ...saved, id: productId, version };

  if (problem || !options) {
    return (
      <>
        <h1>Product draft</h1>
        {problem ? <p role="alert">{problem}</p> : <p role="status">Loading…</p>}
      </>
    );
  }

  const { limits } = options;
  const { details } = form;
  const heading = isNew ? 'Add Product' : 'Edit Product';
  return (
    <>
      <p className={styles.crumbs}>
        <Link href="/seller" aria-label="Back to my products">
          ←
        </Link>
        <span>Marketplace</span>
        <span aria-hidden="true">›</span>
        <b>{heading}</b>
      </p>
      <div className={styles.heading}>
        <span className={styles.hero}>
          <Icon name="box" />
        </span>
        <div>
          <h1>{heading}</h1>
          <p>Describe your digital product. Status: {statusLabel[saved.status]}.</p>
        </div>
        <button type="submit" form="product" className={styles.secondary} disabled={busy}>
          <Icon name="save" />
          {isNew ? 'Save as Draft' : 'Save Draft'}
        </button>
        <button
          type="submit"
          form="product"
          value="publish"
          className={styles.primary}
          disabled={busy || saved.status === 'PENDING' || saved.status === 'PUBLISHED'}
        >
          <Icon name="rocket" />
          Publish Product
        </button>
      </div>
      <p
        role="status"
        className={styles.message}
        // The save buttons can be far down the page; bring the answer into view.
        ref={(node) => {
          if (node && message) node.scrollIntoView({ block: 'nearest' });
        }}
      >
        {message}
      </p>
      <div className={styles.editor}>
        <form
          id="product"
          className={styles.column}
          onSubmit={(event) => void submit(event)}
          noValidate
        >
          <Card icon="file" title="Basic Information" hint="Core details about your product">
            <label>
              <span>Product Title {required}</span>
              <input
                value={form.title}
                maxLength={limits.title}
                required
                placeholder="e.g., AI SaaS Platform, Developer Toolkit…"
                onChange={(event) => update({ title: event.target.value })}
              />
            </label>
            <div className={styles.row}>
              <label>
                <span>Category {required}</span>
                <select
                  value={form.type}
                  required
                  onChange={(event) => update({ type: event.target.value })}
                >
                  <option value="">Select category</option>
                  {options.types.map((term) => (
                    <option key={term.code} value={term.code}>
                      {term.labels.en}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Pricing Model
                <select disabled>
                  <option>One-time Purchase</option>
                </select>
              </label>
              <label>
                Price ({options.currency})
                <input
                  value={form.price}
                  inputMode="decimal"
                  maxLength={10}
                  placeholder="0.00"
                  onChange={(event) => update({ price: event.target.value })}
                />
              </label>
            </div>
          </Card>
          <Card icon="pencil" title="Product Details" hint="Describe and present your product">
            <label>
              Short Description
              <input
                value={form.summary}
                maxLength={limits.summary}
                placeholder="A clear, concise value proposition"
                onChange={(event) => update({ summary: event.target.value })}
              />
              <small aria-hidden="true">
                {form.summary.length} / {limits.summary}
              </small>
            </label>
            <label>
              Detailed Description
              <textarea
                value={form.description}
                maxLength={limits.description}
                rows={5}
                placeholder="Include key features, use cases, and benefits…"
                onChange={(event) => update({ description: event.target.value })}
              />
              <small aria-hidden="true">
                {form.description.length} / {limits.description}
              </small>
            </label>
          </Card>
          <Card
            icon="layers"
            title="Tech & Compatibility"
            hint="Technical and licensing information"
          >
            <div className={styles.row}>
              <Select
                label="Delivery Type"
                terms={options.details.delivery}
                value={details.delivery}
                onChange={(delivery) => detail({ delivery })}
              />
              <Select
                label="License Type"
                terms={options.details.license}
                value={details.license}
                onChange={(license) => detail({ license })}
              />
              <Select
                label="Repository / Source"
                terms={options.details.repository}
                value={details.repository}
                onChange={(repository) => detail({ repository })}
              />
              <label>
                Demo Link
                <input
                  type="url"
                  value={details.demoUrl ?? ''}
                  maxLength={300}
                  placeholder="https://demo.example.com"
                  onChange={(event) => detail({ demoUrl: event.target.value })}
                />
              </label>
              <label>
                Version
                <input
                  value={details.release ?? ''}
                  maxLength={32}
                  placeholder="v1.0.0"
                  onChange={(event) => detail({ release: event.target.value })}
                />
              </label>
            </div>
            <Picks
              legend="Supported Platforms"
              terms={options.details.platforms}
              selected={details.platforms ?? []}
              max={options.details.platforms.length}
              onChange={(platforms) => detail({ platforms })}
            />
            <Picks
              legend="Fields"
              terms={options.fields}
              selected={form.fields}
              max={limits.fields}
              onChange={(fields) => update({ fields })}
            />
            <details>
              <summary>
                Technologies ({form.technologies.length}/{limits.technologies})
              </summary>
              <Picks
                legend="Technologies"
                terms={options.technologies}
                selected={form.technologies}
                max={limits.technologies}
                onChange={(technologies) => update({ technologies })}
              />
            </details>
          </Card>
          <Card icon="book" title="Documentation & Support" hint="Help users adopt and get support">
            <div className={styles.row}>
              <label>
                Documentation
                <input
                  type="url"
                  value={details.docsUrl ?? ''}
                  maxLength={300}
                  placeholder="https://docs.example.com"
                  onChange={(event) => detail({ docsUrl: event.target.value })}
                />
              </label>
              <Select
                label="Update Policy"
                terms={options.details.updates}
                value={details.updates}
                onChange={(updates) => detail({ updates })}
              />
              <Select
                label="Support Level"
                terms={options.details.support}
                value={details.support}
                onChange={(support) => detail({ support })}
              />
            </div>
            <label>
              Tags (press Enter to add)
              <input
                value={tag}
                maxLength={32}
                placeholder="e.g., AI, SaaS, API, Plugin"
                onChange={(event) => setTag(event.target.value)}
                onKeyDown={addTag}
              />
            </label>
            <div className={styles.tags}>
              {(details.tags ?? []).map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-label={`Remove tag ${value}`}
                  onClick={() => detail({ tags: details.tags?.filter((item) => item !== value) })}
                >
                  {value} ×
                </button>
              ))}
            </div>
          </Card>
        </form>
        <div className={styles.column}>
          <Card icon="image" title="Cover Image / Gallery">
            <Gallery product={files} onChange={filesChanged} />
          </Card>
          <Card icon="layers" title="Code & Passport" hint="Required to publish">
            <CodePackage product={files} onChange={filesChanged} />
          </Card>
          <Card icon="calendar" title="Publishing">
            <p className={styles.note}>
              <b>{statusLabel[saved.status]}.</b>{' '}
              {saved.status === 'REJECTED'
                ? `Reviewer’s note: ${saved.reviewNote}`
                : saved.status === 'DRAFT'
                  ? 'Publish sends it to review; it is public only after approval.'
                  : 'Saving a change takes it back to draft until it is reviewed again.'}
            </p>
            <label>
              Seller name shown to buyers
              <input
                value={details.sellerName ?? ''}
                maxLength={60}
                onChange={(event) => detail({ sellerName: event.target.value })}
              />
            </label>
          </Card>
          <Card icon="box" title="Product Preview" hint="How buyers will see it">
            <ProductCard
              preview
              category={form.type ? label(options.types, form.type) : 'Category'}
              item={{
                id: productId,
                title: form.title || 'Product name',
                type: form.type,
                priceMinor: toMinor(form.price) ?? null,
                currency: options.currency,
                images: saved.images,
                details: form.details,
                package: saved.package,
              }}
            />
          </Card>
        </div>
      </div>
    </>
  );
}

export function ProductEditor({ productId }: { productId: string }) {
  return (
    <SellerShell>
      <Editor productId={productId} />
    </SellerShell>
  );
}
