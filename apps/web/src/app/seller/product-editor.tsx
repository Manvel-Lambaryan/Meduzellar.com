'use client';

/**
 * Seller workspace, one product in four steps: a new one (PDF 9.3) or the next release (9.4).
 * A running Marketplace service saves, checks and submits the draft as before; where it is not
 * installed (404) the approved sample draft is edited and nothing is read or sent.
 */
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
import { usePhone } from '../../components/shell/account-menu';
import { Icon } from '../../components/shell/icons';
import tokens from '../../components/shell/tokens.module.css';
import { Area, BottomBar, Button, Field, PageHead, Select } from '../../components/shell/ui';
import { priceText, shopProducts } from '../../demo/products';
import {
  licences,
  newProduct,
  releaseOf,
  sampleShop,
  saveDraft,
  sellerStore,
  type ProductDraft,
} from '../../demo/seller';
import { CodePackage, Gallery } from './files';
import {
  imageUrl,
  label,
  marketplace,
  price,
  statusLabel,
  toMinor,
  type Details,
  type Options,
  type Product,
  type Term,
} from './seller';
import { useRefusal } from './seller-shell';
import { SellerFrame } from './workspace';
import styles from './editor.module.css';

const steps = [
  { label: 'Details', short: 'Details' },
  { label: 'Files and media', short: 'Files' },
  { label: 'Price and licence', short: 'Licence' },
  { label: 'Review and submit', short: 'Submit' },
];

const sampleCategories = [...new Set(shopProducts.map((product) => product.category))];

type Form = {
  title: string;
  type: string;
  summary: string;
  description: string;
  version: string;
  technologies: string;
  notes: string;
  fields: string[];
  price: string;
  licence: string;
  details: Details;
  /** Sample only: the simulated uploads. */
  cover: string;
  archive: string;
};

const blank: Form = {
  title: '',
  type: '',
  summary: '',
  description: '',
  version: '',
  technologies: '',
  notes: '',
  fields: [],
  price: '',
  licence: '',
  details: {},
  cover: '',
  archive: '',
};

type Saved = Pick<Product, 'status' | 'reviewNote' | 'images' | 'package'>;
const fresh: Saved = { status: 'DRAFT', reviewNote: '', images: [], package: null };

type Source =
  | { state: 'loading' }
  | { state: 'refused'; message: string }
  | { state: 'sample'; release: boolean; status: ProductDraft['status'] }
  | { state: 'live'; options: Options };

const fromProduct = (product: Product, options: Options): Form => ({
  ...blank,
  title: product.title,
  type: product.type,
  summary: product.summary,
  description: product.description,
  fields: product.fields,
  technologies: product.technologies.map((code) => label(options.technologies, code)).join(', '),
  version: product.details?.release ?? '',
  licence: product.details?.license ?? '',
  details: product.details ?? {},
  price: product.priceMinor === null ? '' : (product.priceMinor / 100).toFixed(2),
});

const fromDraft = (draft: ProductDraft): Form => ({
  ...blank,
  title: draft.name,
  type: draft.category,
  summary: draft.summary,
  version: draft.version,
  technologies: draft.technologies,
  notes: draft.notes,
  price: draft.price,
  licence: draft.licence,
  cover: draft.cover,
  archive: draft.archive,
});

/** What the sample form opens with: what was saved here, or the reference's starting text. */
function sampleDraft(id: string): ProductDraft | null {
  const state = sellerStore.get();
  if (id === 'new') return state.drafts.find((item) => item.id === newProduct.id) ?? newProduct;
  const product = shopProducts.find((item) => item.id === id);
  if (product) return state.releases[id] ?? releaseOf(product);
  return state.drafts.find((item) => item.id === id) ?? null;
}

const words = (text: string) =>
  text
    .split(',')
    .map((word) => word.trim())
    .filter(Boolean);

/** The technology names typed in the field, as the service's own codes. */
function technologyCodes(text: string, terms: Term[]) {
  const codes: string[] = [];
  const unknown: string[] = [];
  for (const word of words(text)) {
    const wanted = word.toLowerCase();
    const term = terms.find(
      (item) => item.code.toLowerCase() === wanted || item.labels.en.toLowerCase() === wanted,
    );
    if (!term) unknown.push(word);
    else if (!codes.includes(term.code)) codes.push(term.code);
  }
  return { codes, unknown };
}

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
    <fieldset className={styles.picks}>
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

type Preview = {
  cover: string | null;
  category: string;
  version: string;
  title: string;
  summary: string;
  tags: string[];
  price: string;
  seller: string;
};

function ListingPreview({ item }: { item: Preview }) {
  return (
    <aside className={styles.preview} aria-labelledby="preview-title">
      <h2 id="preview-title">Listing preview</h2>
      <article>
        <div className={styles.cover}>
          {item.cover ? (
            <img src={item.cover} alt="" />
          ) : (
            <span>
              <Icon name="image" size={16} />
              No cover yet
            </span>
          )}
        </div>
        <div className={styles.cardText}>
          <p className={styles.kind}>
            {[item.category || 'Category', item.version && `v${item.version.replace(/^v/i, '')}`]
              .filter(Boolean)
              .join(', ')}
          </p>
          <h3>{item.title || 'Product name'}</h3>
          <p>{item.summary || 'Your short description appears here.'}</p>
          {item.tags.length ? (
            <ul aria-label="Technologies">
              {item.tags.map((tag) => (
                <li key={tag}>{tag}</li>
              ))}
            </ul>
          ) : null}
          <div className={styles.cardFoot}>
            <strong>{item.price}</strong>
            <span>{item.seller}</span>
          </div>
        </div>
      </article>
    </aside>
  );
}

function Editor({ productId, firstStep }: { productId: string; firstStep: number }) {
  const router = useRouter();
  const refusal = useRefusal();
  const phone = usePhone();
  const isNew = productId === 'new';
  const path = marketplace(`seller/products/${encodeURIComponent(productId)}`);
  const [source, setSource] = useState<Source>({ state: 'loading' });
  const [form, setForm] = useState<Form>(blank);
  const [loadedTitle, setLoadedTitle] = useState('');
  const [version, setVersion] = useState(0);
  const [saved, setSaved] = useState<Saved>(fresh);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState(firstStep);
  const [tag, setTag] = useState('');

  const load = useCallback(async () => {
    // For a new draft the list call only checks that this account may sell.
    const [catalog, current] = await Promise.all([
      api<Options>(marketplace('options')),
      api<Product>(isNew ? marketplace('seller/products') : path),
    ]);
    if (!catalog.ok && catalog.status === 404) {
      const draft = sampleDraft(productId);
      if (!draft) return setSource({ state: 'refused', message: 'This product doesn’t exist.' });
      setForm(fromDraft(draft));
      setLoadedTitle(draft.name);
      return setSource({
        state: 'sample',
        release: shopProducts.some((item) => item.id === productId),
        status: draft.status,
      });
    }
    if (!current.ok)
      return setSource({ state: 'refused', message: refusal(current.status, current.error) });
    if (!catalog.ok)
      return setSource({ state: 'refused', message: refusal(catalog.status, catalog.error) });
    if (!isNew) {
      setForm(fromProduct(current.data, catalog.data));
      setLoadedTitle(current.data.title);
      setVersion(current.data.version);
      setSaved(current.data);
    }
    setSource({ state: 'live', options: catalog.data });
  }, [isNew, path, productId, refusal]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const update = (patch: Partial<Form>) => {
    setMessage('');
    setForm((value) => ({ ...value, ...patch }));
  };
  const detail = (patch: Details) => update({ details: { ...form.details, ...patch } });

  function go(next: number) {
    setMessage('');
    setStep(next);
    window.scrollTo({ top: 0 });
  }

  /** What stops the current step, or a save; null when nothing does. */
  function problem(at: 'save' | number): string | null {
    const options = source.state === 'live' ? source.options : null;
    if (at === 'save' || at === 0) {
      if (form.title.trim().length < 3) return 'Give the product a name (3+ characters).';
      if (!form.type) return 'Choose a product category.';
    }
    if (at === 'save' || at === 2) {
      const minor = toMinor(form.price);
      const limit = options?.limits.priceMinor ?? 1_000_000_00;
      if (minor === undefined || (minor ?? 0) > limit)
        return 'Enter the price as a number, like 49 or 49.50.';
    }
    if (!options || (at !== 'save' && at !== 0)) return null;
    const { demoUrl, docsUrl } = form.details;
    if ([demoUrl, docsUrl].some((url) => url && !url.startsWith('https://')))
      return 'Links must start with https://';
    const { codes, unknown } = technologyCodes(form.technologies, options.technologies);
    if (unknown.length) return `“${unknown[0]}” isn’t in the technology list. Check the spelling.`;
    if (codes.length > options.limits.technologies)
      return `Choose at most ${options.limits.technologies} technologies.`;
    return null;
  }

  async function saveLive(options: Options, publish: boolean) {
    const { title, type, summary, description, fields } = form;
    const details: Details = {
      ...form.details,
      release: form.version.trim() || undefined,
      license: form.licence || undefined,
    };
    const body = {
      title,
      type,
      summary,
      description,
      fields,
      technologies: technologyCodes(form.technologies, options.technologies).codes,
      priceMinor: toMinor(form.price) ?? null,
      details,
    };
    setBusy(true);
    const result = isNew
      ? await api<Product>(marketplace('seller/products'), { method: 'POST', body })
      : await api<Product>(path, { method: 'PATCH', ifMatch: version, body });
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
      setBusy(false);
      if (isNew)
        return router.replace(`/seller/products/${product.id}${step ? `?step=${step + 1}` : ''}`);
      setForm(fromProduct(product, options));
      setVersion(product.version);
      setSaved(product);
      return setMessage(note);
    }
    setBusy(false);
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

  function saveSample(release: boolean, publish: boolean) {
    if (publish && !form.archive)
      return setMessage('Add the product file on the Files and media step first.');
    const status = publish ? 'In review' : 'Draft';
    saveDraft(
      {
        id: isNew ? newProduct.id : productId,
        name: form.title,
        summary: form.summary,
        category: form.type,
        version: form.version,
        technologies: form.technologies,
        notes: form.notes,
        price: form.price,
        licence: form.licence,
        cover: form.cover,
        archive: form.archive,
        status,
        updated: '',
      },
      release,
    );
    setSource({ state: 'sample', release, status });
    setMessage(
      publish
        ? 'Sent for review in this preview. Nothing was uploaded or published.'
        : 'Draft saved.',
    );
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const publish =
      (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'publish';
    if (busy || source.state === 'loading' || source.state === 'refused') return;
    const stop = problem('save');
    if (stop) return setMessage(stop);
    if (source.state === 'sample') return saveSample(source.release, publish);
    await saveLive(source.options, publish);
  }

  // A file change is saved at once; unsaved text in the form is left as it is.
  const filesChanged = (product: Product) => {
    setVersion(product.version);
    setSaved(product);
  };

  const sample = source.state === 'sample';
  const options = source.state === 'live' ? source.options : null;
  const release = sample ? source.release : saved.status === 'PUBLISHED';
  const short = isNew ? 'New product' : release ? 'New release' : 'Edit product';
  const heading = !isNew && release ? `New release: ${loadedTitle}` : short;
  const state = sample ? source.status : statusLabel[saved.status];
  const ready = source.state === 'sample' || source.state === 'live';

  const frame = (children: ReactNode) => (
    <SellerFrame
      section="products"
      quietNew
      noPills
      bare
      className={styles.page}
      back="/seller/products"
      title={short}
      phoneEnd={ready ? <span className={styles.state}>{state}</span> : <span />}
    >
      {children}
    </SellerFrame>
  );

  if (source.state === 'loading')
    return frame(
      <p className={styles.note} role="status">
        Loading…
      </p>,
    );
  if (source.state === 'refused')
    return frame(
      <div className={styles.refused}>
        <h1>Product draft</h1>
        <p role="alert">{source.message}</p>
        <Link href="/seller/products">Back to your products</Link>
      </div>,
    );

  const types = options
    ? [
        { id: '', label: 'Select category' },
        ...options.types.map((term) => ({ id: term.code, label: term.labels.en })),
      ]
    : sampleCategories.map((name) => ({ id: name, label: name }));
  const licenceChoices = options
    ? [
        { id: '', label: 'Choose…' },
        ...options.details.license.map((term) => ({ id: term.code, label: term.labels.en })),
      ]
    : licences.map((name) => ({ id: name, label: name }));
  const files = isNew ? null : { ...saved, id: productId, version };
  const product = shopProducts.find((item) => item.id === productId);
  const minor = toMinor(form.price);
  const preview: Preview = {
    cover: options
      ? saved.images[0]
        ? imageUrl(productId, saved.images[0])
        : null
      : form.cover || product?.cover || null,
    category: options ? (form.type ? label(options.types, form.type) : '') : form.type,
    version: form.version,
    title: form.title,
    summary: form.summary,
    tags: words(form.technologies),
    price: options
      ? price({ priceMinor: minor ?? null, currency: options.currency })
      : priceText({ price: Number(form.price) || 0 }),
    seller: options ? (form.details.sellerName ?? '') : sampleShop.name,
  };
  const picks = (terms: Term[], value: string | undefined) =>
    value ? label(terms, value) : 'Not chosen';
  const summary: [string, string][] = [
    ['Product name', form.title || 'Not set'],
    ['Category', preview.category || 'Not set'],
    ['Version', form.version || 'Not set'],
    ['Technologies', preview.tags.join(', ') || 'None'],
    ['Price', preview.price],
    [
      'Licence',
      options
        ? picks(options.details.license, form.licence || undefined)
        : form.licence || 'Not chosen',
    ],
    ['Cover image', preview.cover ? 'Added' : 'None yet'],
    [
      'Product file',
      options ? (saved.package ? 'Checked and stored' : 'None yet') : form.archive || 'None yet',
    ],
  ];
  if (sample && release) summary.push(['Release notes', form.notes || 'None']);

  const next = step < steps.length - 1;
  const locked = !sample && (saved.status === 'PENDING' || saved.status === 'PUBLISHED');
  const actions = (size: 'md' | 'lg', kind: 'link' | 'outline') => (
    <>
      <Button type="submit" form="product" kind={kind} size={size} disabled={busy}>
        Save draft
      </Button>
      {next ? (
        <Button
          key="continue"
          kind="primary"
          size={size}
          onClick={() => {
            const stop = problem(step);
            if (stop) return setMessage(stop);
            go(step + 1);
          }}
        >
          Continue
        </Button>
      ) : (
        <Button
          key="publish"
          type="submit"
          form="product"
          value="publish"
          kind="primary"
          size={size}
          disabled={busy || locked || (sample && source.status === 'In review')}
        >
          Submit for review
        </Button>
      )}
    </>
  );

  const notice = sample
    ? 'Uploads and review are simulated in this concept. No file is read or sent.'
    : null;

  return frame(
    <div className={styles.wizard}>
      <nav className={styles.rail} aria-label="Product steps">
        <Link href="/seller/products" className={styles.back}>
          <Icon name="back" size={14} />
          Products
        </Link>
        <ol>
          {steps.map((item, index) => (
            <li key={item.label}>
              <button
                type="button"
                aria-current={step === index ? 'step' : undefined}
                onClick={() => go(index)}
              >
                <span aria-hidden="true">{index + 1}</span>
                {item.label}
              </button>
            </li>
          ))}
        </ol>
        {notice ? <p className={styles.simulated}>{notice}</p> : null}
      </nav>

      <div className={styles.progress}>
        <ol aria-label="Product steps">
          {steps.map((item, index) => (
            <li key={item.label}>
              <button
                type="button"
                aria-current={step === index ? 'step' : undefined}
                onClick={() => go(index)}
              >
                {index + 1} {item.short}
              </button>
            </li>
          ))}
        </ol>
        {notice ? (
          <p className={styles.info}>
            <Icon name="info" size={16} />
            {notice}
          </p>
        ) : null}
      </div>

      <form
        id="product"
        className={styles.main}
        onSubmit={(event) => void submit(event)}
        noValidate
      >
        <PageHead
          title={heading}
          text={
            sample
              ? 'Nothing is public until it passes review and you publish it.'
              : 'Nothing is public until it passes review.'
          }
        />
        {!sample && saved.status !== 'DRAFT' ? (
          <p className={styles.warning}>
            <Icon name="warning" size={16} />
            {saved.status === 'PUBLISHED'
              ? 'This product is live. Saving a change takes it out of the catalog until it is reviewed again.'
              : saved.status === 'PENDING'
                ? 'In review. Saving a change takes it back to draft.'
                : `Not approved. Reviewer’s note: ${saved.reviewNote}`}
          </p>
        ) : null}

        {step === 0 ? (
          <div className={styles.fields}>
            <Field
              label="Product name"
              value={form.title}
              maxLength={options?.limits.title ?? 120}
              onChange={(event) => update({ title: event.target.value })}
            />
            <Area
              label="Short description"
              rows={2}
              value={form.summary}
              maxLength={options?.limits.summary ?? 200}
              hint="One sentence. Shown on cards and in search."
              onChange={(event) => update({ summary: event.target.value })}
            />
            <div className={styles.pair}>
              <Select
                label="Category"
                value={form.type}
                options={types}
                onChange={(type) => update({ type })}
              />
              <Field
                label="Version"
                value={form.version}
                maxLength={32}
                onChange={(event) => update({ version: event.target.value })}
              />
            </div>
            <Field
              label="Technologies"
              value={form.technologies}
              maxLength={300}
              hint="Separate with commas."
              onChange={(event) => update({ technologies: event.target.value })}
            />
            {sample && release ? (
              <Area
                label="Release notes"
                rows={2}
                value={form.notes}
                maxLength={1000}
                hint="Buyers see this in the product history."
                onChange={(event) => update({ notes: event.target.value })}
              />
            ) : null}
            {options ? (
              <>
                <Area
                  label="Detailed description"
                  rows={5}
                  value={form.description}
                  maxLength={options.limits.description}
                  onChange={(event) => update({ description: event.target.value })}
                />
                <Picks
                  legend="Fields"
                  terms={options.fields}
                  selected={form.fields}
                  max={options.limits.fields}
                  onChange={(fields) => update({ fields })}
                />
                <Field
                  label="Tags (press Enter to add)"
                  value={tag}
                  maxLength={32}
                  onChange={(event) => setTag(event.target.value)}
                  onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
                    if (event.key !== 'Enter') return;
                    event.preventDefault();
                    const value = tag.trim();
                    const tags = form.details.tags ?? [];
                    if (!value || tags.includes(value) || tags.length >= 10) return;
                    detail({ tags: [...tags, value] });
                    setTag('');
                  }}
                />
                {form.details.tags?.length ? (
                  <div className={styles.tags}>
                    {form.details.tags.map((value) => (
                      <button
                        key={value}
                        type="button"
                        aria-label={`Remove tag ${value}`}
                        onClick={() =>
                          detail({ tags: form.details.tags?.filter((item) => item !== value) })
                        }
                      >
                        {value}
                        <Icon name="close" size={12} />
                      </button>
                    ))}
                  </div>
                ) : null}
                <div className={styles.pair}>
                  <Field
                    label="Demo link"
                    type="url"
                    value={form.details.demoUrl ?? ''}
                    maxLength={300}
                    placeholder="https://demo.example.com"
                    onChange={(event) => detail({ demoUrl: event.target.value })}
                  />
                  <Field
                    label="Documentation link"
                    type="url"
                    value={form.details.docsUrl ?? ''}
                    maxLength={300}
                    placeholder="https://docs.example.com"
                    onChange={(event) => detail({ docsUrl: event.target.value })}
                  />
                </div>
              </>
            ) : null}
          </div>
        ) : step === 1 ? (
          <div className={styles.fields}>
            {options ? (
              <>
                <section className={styles.files} aria-labelledby="media-title">
                  <h2 id="media-title">Cover image and gallery</h2>
                  <Gallery product={files} onChange={filesChanged} />
                </section>
                <section className={styles.files} aria-labelledby="files-title">
                  <h2 id="files-title">Product files</h2>
                  <CodePackage product={files} onChange={filesChanged} />
                </section>
              </>
            ) : (
              <>
                <section aria-labelledby="media-title">
                  <h2 id="media-title">Cover image</h2>
                  <div className={styles.zone}>
                    {preview.cover ? (
                      <img src={preview.cover} alt="The cover buyers will see" />
                    ) : (
                      <Icon name="image" size={28} />
                    )}
                    <p>PNG, JPG or WEBP, 1600 × 900 recommended.</p>
                    {form.cover ? (
                      <Button onClick={() => update({ cover: '' })}>Remove new cover</Button>
                    ) : (
                      <Button
                        onClick={() => update({ cover: '/brand/app/shop/harbor-cover.webp' })}
                      >
                        {product ? 'Replace with a sample cover' : 'Add sample cover'}
                      </Button>
                    )}
                  </div>
                </section>
                <section aria-labelledby="files-title">
                  <h2 id="files-title">Product files</h2>
                  <div className={styles.zone}>
                    <Icon name="upload" size={28} />
                    <p>{form.archive || 'One ZIP with the code, up to 50 MB.'}</p>
                    {form.archive ? (
                      <Button onClick={() => update({ archive: '' })}>Remove file</Button>
                    ) : (
                      <Button
                        onClick={() =>
                          update({
                            archive: `${isNew ? newProduct.id : productId}-${form.version || '1.0.0'}.zip`,
                          })
                        }
                      >
                        Add sample file
                      </Button>
                    )}
                  </div>
                </section>
              </>
            )}
          </div>
        ) : step === 2 ? (
          <div className={styles.fields}>
            <div className={styles.pair}>
              <Field
                label={`Price (${options?.currency ?? 'USD'})`}
                value={form.price}
                inputMode="decimal"
                maxLength={10}
                placeholder="0.00"
                hint="One-time purchase."
                onChange={(event) => update({ price: event.target.value })}
              />
              <Select
                label="Licence"
                value={form.licence}
                options={licenceChoices}
                onChange={(licence) => update({ licence })}
              />
            </div>
            {options ? (
              <>
                <div className={styles.pair}>
                  {(
                    [
                      ['delivery', 'Delivery type'],
                      ['repository', 'Repository / source'],
                      ['updates', 'Update policy'],
                      ['support', 'Support level'],
                    ] as const
                  ).map(([key, text]) => (
                    <Select
                      key={key}
                      label={text}
                      value={form.details[key] ?? ''}
                      options={[
                        { id: '', label: 'Choose…' },
                        ...options.details[key].map((term) => ({
                          id: term.code,
                          label: term.labels.en,
                        })),
                      ]}
                      onChange={(value) => detail({ [key]: value || undefined })}
                    />
                  ))}
                </div>
                <Picks
                  legend="Supported platforms"
                  terms={options.details.platforms}
                  selected={form.details.platforms ?? []}
                  max={options.details.platforms.length}
                  onChange={(platforms) => detail({ platforms })}
                />
              </>
            ) : null}
          </div>
        ) : (
          <div className={styles.fields}>
            <h2>Review and submit</h2>
            <dl className={styles.summary}>
              {summary.map(([name, value]) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
            {options ? (
              <Field
                label="Seller name shown to buyers"
                value={form.details.sellerName ?? ''}
                maxLength={60}
                onChange={(event) => detail({ sellerName: event.target.value })}
              />
            ) : null}
            <p className={styles.note}>
              {sample
                ? source.status === 'In review'
                  ? 'This draft is waiting in the review queue of this preview.'
                  : 'Submitting adds it to the review queue of this preview.'
                : saved.status === 'PENDING'
                  ? 'Waiting for a reviewer.'
                  : saved.status === 'PUBLISHED'
                    ? 'Published. Save a change to send a new version to review.'
                    : 'Submit sends it to review; it is public only after approval.'}{' '}
              {(sample ? source.status === 'In review' : saved.status === 'PENDING') ? (
                <Link href="/seller/queue">View the review queue</Link>
              ) : null}
            </p>
          </div>
        )}

        <p
          role="status"
          className={styles.message}
          // The buttons can be far down the page; bring the answer into view.
          ref={(node) => {
            if (node && message) node.scrollIntoView({ block: 'nearest' });
          }}
        >
          {message}
        </p>
        {phone ? (
          <>
            <ListingPreview item={preview} />
            <BottomBar>{actions('lg', 'outline')}</BottomBar>
          </>
        ) : (
          <div className={styles.foot}>{actions('lg', 'link')}</div>
        )}
      </form>
      {phone ? null : <ListingPreview item={preview} />}
      {busy ? <span className={tokens.unseen}>Saving…</span> : null}
    </div>,
  );
}

export function ProductEditor({
  productId,
  firstStep = 0,
}: {
  productId: string;
  firstStep?: number | undefined;
}) {
  return <Editor productId={productId} firstStep={firstStep} />;
}
