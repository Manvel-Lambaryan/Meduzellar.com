'use client';

/**
 * The settings of what is picked on the canvas (PDF 10.2): a panel beside it on desktop and a
 * sheet under it on phones. Each change edits the local draft and can be undone.
 */
import Link from 'next/link';
import { useEffect, useRef, type ReactNode } from 'react';
import { Switch, cx } from '../../../components/shell/ui';
import {
  editDraft,
  withBlock,
  type Block,
  type BlockContent,
  type LayerId,
  type ShopDoc,
} from '../../../demo/shop-studio';
import { blockTitle } from './blocks';
import { Control, Segmented } from './controls';
import { tabHref } from './frame';
import styles from './inspector.module.css';
import type { Studio } from './sample-studio';

type Change = (change: Partial<BlockContent>, field: string) => void;
type Of<K extends Block['kind']> = Extract<Block, { kind: K }>;

const alignments = [
  { id: 'left', label: 'Left' },
  { id: 'centre', label: 'Centre' },
] as const;
const faces = [
  { id: 'display', label: 'Display' },
  { id: 'sans', label: 'Sans' },
  { id: 'serif', label: 'Serif' },
] as const;
const sizes = [
  { id: 'small', label: 'Small' },
  { id: 'medium', label: 'Medium' },
  { id: 'large', label: 'Large' },
] as const;

function Text({
  label,
  value,
  onChange,
  area,
  inputRef,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  area?: boolean | undefined;
  inputRef?: ((element: HTMLElement | null) => void) | undefined;
}) {
  return (
    <Control label={label}>
      {(id) =>
        area ? (
          <textarea
            id={id}
            ref={inputRef}
            value={value}
            onChange={(event) => onChange(event.target.value)}
          />
        ) : (
          <input
            id={id}
            ref={inputRef}
            value={value}
            onChange={(event) => onChange(event.target.value)}
          />
        )
      }
    </Control>
  );
}

/** Pictures from the media library, one of them chosen. */
function Pictures({
  label,
  studio,
  value,
  onChange,
  none,
  inputRef,
}: {
  label: string;
  studio: Studio;
  value: string;
  onChange: (src: string, alt: string) => void;
  none?: boolean | undefined;
  inputRef?: ((element: HTMLElement | null) => void) | undefined;
}) {
  const items = studio.state.media.filter((item) => item.folder !== 'Product covers');
  return (
    <fieldset className={styles.pictures}>
      <legend>{label}</legend>
      {items.map((item, index) => (
        <label key={item.id}>
          <input
            type="radio"
            name={label}
            ref={index === 0 ? inputRef : undefined}
            checked={value === item.src}
            onChange={() => onChange(item.src, item.alt)}
          />
          <img src={item.src} alt={item.alt} />
        </label>
      ))}
      {none ? (
        <label>
          <input type="radio" name={label} checked={!value} onChange={() => onChange('', '')} />
          <span>No picture</span>
        </label>
      ) : null}
    </fieldset>
  );
}

function Group({ title, sheet, children }: { title: string; sheet: boolean; children: ReactNode }) {
  if (sheet) return <>{children}</>;
  return (
    <section className={styles.group}>
      <h3>{title}</h3>
      {children}
    </section>
  );
}

function HeroFields({
  block,
  studio,
  change,
  sheet,
  focus,
}: {
  block: Of<'hero'>;
  studio: Studio;
  change: Change;
  sheet: boolean;
  focus: (part: LayerId) => (element: HTMLElement | null) => void;
}) {
  const headline = (
    <Text
      label="Headline"
      area={!sheet}
      value={block.headline}
      inputRef={focus('headline')}
      onChange={(headline) => change({ headline }, 'headline')}
    />
  );
  const supporting = (
    <Text
      label="Supporting text"
      area
      value={block.text}
      inputRef={focus('text')}
      onChange={(text) => change({ text }, 'text')}
    />
  );
  const button = (
    <Text
      label="Button label"
      value={block.button}
      inputRef={focus('button')}
      onChange={(button) => change({ button }, 'button')}
    />
  );
  const showName = (
    <div className={styles.toggle}>
      <span aria-hidden="true">Show studio name</span>
      <Switch
        label="Show studio name"
        checked={block.showName}
        onChange={(showName) => change({ showName }, 'showName')}
      />
    </div>
  );
  const alignment = (
    <div className={styles.choice}>
      <span aria-hidden="true">Alignment</span>
      <Segmented
        label="Alignment"
        value={block.align}
        options={alignments}
        onChange={(align) => change({ align }, 'align')}
      />
    </div>
  );
  const height = (
    <Control
      label={sheet ? 'Height' : `Height ${block.height} px`}
      end={sheet ? `${block.height} px` : undefined}
      className={styles.height}
    >
      {(id) => (
        <input
          id={id}
          type="range"
          min={240}
          max={480}
          step={4}
          value={block.height}
          onChange={(event) => change({ height: Number(event.target.value) }, 'height')}
        />
      )}
    </Control>
  );
  const face = (
    <div className={styles.choice}>
      <span aria-hidden="true">{sheet ? 'Font' : 'Headline font'}</span>
      <Segmented
        label="Headline font"
        value={block.font}
        options={faces}
        onChange={(font) => change({ font }, 'font')}
      />
    </div>
  );
  const size = (
    <div className={styles.choice}>
      <span aria-hidden="true">Headline size</span>
      <Segmented
        label="Headline size"
        value={block.size}
        options={sizes}
        onChange={(size) => change({ size }, 'size')}
      />
    </div>
  );
  const cover = (
    <Pictures
      label="Cover image"
      studio={studio}
      value={block.cover}
      none
      inputRef={focus('cover')}
      onChange={(cover) => change({ cover }, 'cover')}
    />
  );

  if (sheet)
    return (
      <>
        {headline}
        {button}
        <div className={styles.pair}>
          {alignment}
          {face}
        </div>
        {size}
        {height}
        {supporting}
        {showName}
        {cover}
      </>
    );
  return (
    <>
      <Group title="Content" sheet={false}>
        {headline}
        {supporting}
        {button}
        {showName}
      </Group>
      <Group title="Layout" sheet={false}>
        {alignment}
        {height}
      </Group>
      <Group title="Typography" sheet={false}>
        {face}
        {size}
      </Group>
      <Group title="Image" sheet={false}>
        {cover}
      </Group>
    </>
  );
}

/** The content of the other blocks. */
function Fields({
  block,
  studio,
  change,
}: {
  block: Exclude<Block, Of<'hero'>>;
  studio: Studio;
  change: Change;
}) {
  switch (block.kind) {
    case 'highlights':
      return block.items.map((item, index) => {
        const set = (part: Partial<typeof item>) =>
          change(
            { items: block.items.map((old, at) => (at === index ? { ...old, ...part } : old)) },
            `item${index}${Object.keys(part)[0]}`,
          );
        return (
          <div key={index} className={styles.entry}>
            <Text
              label={`Point ${index + 1}`}
              value={item.title}
              onChange={(title) => set({ title })}
            />
            <Text label="Short note" value={item.text} onChange={(text) => set({ text })} />
          </div>
        );
      });
    case 'featured':
      return (
        <>
          <Text
            label="Section title"
            value={block.title}
            onChange={(title) => change({ title }, 'title')}
          />
          <fieldset className={styles.checks}>
            <legend>Products shown</legend>
            {studio.products.map((product) => (
              <label key={product.id}>
                <input
                  type="checkbox"
                  checked={block.ids.includes(product.id)}
                  onChange={(event) =>
                    change(
                      {
                        ids: event.target.checked
                          ? [...block.ids, product.id]
                          : block.ids.filter((id) => id !== product.id),
                      },
                      'ids',
                    )
                  }
                />
                {product.title}
              </label>
            ))}
          </fieldset>
        </>
      );
    case 'grid':
      return (
        <>
          <Text
            label="Page title"
            value={block.title}
            onChange={(title) => change({ title }, 'title')}
          />
          <Text
            label="Line under it"
            value={block.text}
            onChange={(text) => change({ text }, 'text')}
          />
        </>
      );
    case 'collections':
      return (
        <>
          <Text
            label="Section title"
            value={block.title}
            onChange={(title) => change({ title }, 'title')}
          />
          {block.items.map((item, index) => {
            const set = (part: Partial<typeof item>) =>
              change(
                { items: block.items.map((old, at) => (at === index ? { ...old, ...part } : old)) },
                `item${index}${Object.keys(part)[0]}`,
              );
            return (
              <div key={index} className={styles.entry}>
                <Text
                  label={`Collection ${index + 1}`}
                  value={item.title}
                  onChange={(title) => set({ title })}
                />
                <Text label="Description" value={item.text} onChange={(text) => set({ text })} />
              </div>
            );
          })}
        </>
      );
    case 'gallery':
      return (
        <>
          <Text
            label="Section title"
            value={block.title}
            onChange={(title) => change({ title }, 'title')}
          />
          {block.items.map((item, index) => (
            <Text
              key={index}
              label={`Caption ${index + 1}`}
              value={item.caption}
              onChange={(caption) =>
                change(
                  {
                    items: block.items.map((old, at) => (at === index ? { ...old, caption } : old)),
                  },
                  `caption${index}`,
                )
              }
            />
          ))}
        </>
      );
    case 'text':
      return (
        <>
          <Text
            label="Title"
            value={block.title}
            onChange={(title) => change({ title }, 'title')}
          />
          <Text
            label="Text"
            area
            value={block.text}
            onChange={(text) => change({ text }, 'text')}
          />
          <Text
            label="Button label"
            value={block.action}
            onChange={(action) => change({ action }, 'action')}
          />
        </>
      );
    case 'image':
      return (
        <>
          <Pictures
            label="Picture"
            studio={studio}
            value={block.src}
            onChange={(src, alt) => change({ src, alt }, 'src')}
          />
          <Text
            label="Alternative text"
            value={block.alt}
            onChange={(alt) => change({ alt }, 'alt')}
          />
        </>
      );
    case 'button':
      return (
        <Text
          label="Button label"
          value={block.label}
          onChange={(label) => change({ label }, 'label')}
        />
      );
    case 'faq':
      return (
        <>
          <Text
            label="Section title"
            value={block.title}
            onChange={(title) => change({ title }, 'title')}
          />
          {block.items.map((item, index) => {
            const set = (part: Partial<typeof item>) =>
              change(
                { items: block.items.map((old, at) => (at === index ? { ...old, ...part } : old)) },
                `item${index}${Object.keys(part)[0]}`,
              );
            return (
              <div key={index} className={styles.entry}>
                <Text label={`Question ${index + 1}`} value={item.q} onChange={(q) => set({ q })} />
                <Text label="Answer" area value={item.a} onChange={(a) => set({ a })} />
              </div>
            );
          })}
        </>
      );
    case 'seller':
      return (
        <>
          <Text label="Name" value={block.name} onChange={(name) => change({ name }, 'name')} />
          <Text label="Role" value={block.role} onChange={(role) => change({ role }, 'role')} />
          <Text label="About" area value={block.bio} onChange={(bio) => change({ bio }, 'bio')} />
          <Text
            label="Email"
            value={block.email}
            onChange={(email) => change({ email }, 'email')}
          />
        </>
      );
    default:
      return <p className={styles.note}>This block has no settings.</p>;
  }
}

/** The shop's header and footer show the shop's own details. */
function ShopFields({ studio, part }: { studio: Studio; part: 'header' | 'footer' }) {
  const doc = studio.state.draft;
  const set = (change: Partial<ShopDoc>, field: string) =>
    editDraft((current) => ({ ...current, ...change }), `shop:${field}`);
  return (
    <>
      {part === 'header' ? (
        <>
          <Text label="Shop name" value={doc.name} onChange={(name) => set({ name }, 'name')} />
          <div className={styles.toggle}>
            <span aria-hidden="true">Follow button</span>
            <Switch
              label="Follow button"
              checked={doc.followButton}
              onChange={(followButton) => set({ followButton }, 'follow')}
            />
          </div>
        </>
      ) : (
        <Text
          label="Short description"
          area
          value={doc.tagline}
          onChange={(tagline) => set({ tagline }, 'tagline')}
        />
      )}
      <p className={styles.note}>
        Every page shows these. <Link href={tabHref('settings')}>Shop settings</Link>
      </p>
    </>
  );
}

export function Inspector({
  studio,
  selected,
  part,
  sheet = false,
}: {
  studio: Studio;
  selected: string;
  /** The part of the hero that was picked in the layers. */
  part?: { id: LayerId; at: number } | undefined;
  sheet?: boolean | undefined;
}) {
  const page = studio.canvas.page;
  const block = studio.state.draft.pages[page].find((item) => item.id === selected);
  const title =
    selected === 'header'
      ? 'Shop header'
      : selected === 'footer'
        ? 'Footer'
        : block
          ? blockTitle(block)
          : 'Nothing selected';
  const fields = useRef(new Map<LayerId, HTMLElement>());
  const focus = (id: LayerId) => (element: HTMLElement | null) => {
    if (element) fields.current.set(id, element);
  };
  useEffect(() => {
    if (!part) return;
    const element = fields.current.get(part.id === 'name' ? 'headline' : part.id);
    element?.focus();
  }, [part]);

  const change: Change = (value, field) => {
    if (!block) return;
    editDraft((doc) => withBlock(doc, page, block.id, value), `${block.id}:${field}`);
  };
  const body =
    selected === 'header' || selected === 'footer' ? (
      <ShopFields studio={studio} part={selected} />
    ) : !block ? (
      <p className={styles.note}>Pick a section on the canvas or in the layers.</p>
    ) : block.kind === 'hero' ? (
      <HeroFields
        key={block.id}
        block={block}
        studio={studio}
        change={change}
        sheet={sheet}
        focus={focus}
      />
    ) : (
      <Fields key={block.id} block={block} studio={studio} change={change} />
    );
  const grouped = block?.kind === 'hero' && !sheet;

  return (
    <div className={cx(styles.inspector, sheet && styles.sheet)}>
      <header className={styles.head}>
        <h2>
          {title}
          {sheet && block ? ' section' : ''}
        </h2>
        <p>{sheet ? 'Content, layout, type' : 'Section'}</p>
      </header>
      {grouped ? body : <div className={styles.group}>{body}</div>}
    </div>
  );
}
