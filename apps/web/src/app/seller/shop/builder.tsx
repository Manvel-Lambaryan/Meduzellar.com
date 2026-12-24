'use client';

/**
 * The Visual Builder with its Layers, Blocks and Pages panes, and the draft preview
 * (PDF 10.2–10.5). Everything edits the local sample draft; Publish stays local too.
 */
import { useRouter } from 'next/navigation';
import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { usePhone } from '../../../components/shell/account-menu';
import { Icon, type IconName } from '../../../components/shell/icons';
import { toast } from '../../../components/shell/toast';
import { Button, Dialog, IconButton, LinkButton, Tag } from '../../../components/shell/ui';
import {
  blockNames,
  pageIds,
  pageNames,
  redo,
  saveDraft,
  undo,
  withBlock,
  editDraft,
  type Block,
  type LayerId,
  type PageId,
  type ShopDoc,
} from '../../../demo/shop-studio';
import { Storefront, pageHref } from '../../shop/storefront';
import {
  BlockSketch,
  blockTitle,
  palette,
  useBlockActions,
  useReorder,
  type BlockActions,
} from './blocks';
import styles from './builder.module.css';
import { Segmented } from './controls';
import { StudioFrame, tabHref } from './frame';
import { Inspector } from './inspector';
import { Layers } from './layers';
import { Thumb } from './overview';
import { draftStatus, type Device, type Studio } from './sample-studio';

const widths = {
  builder: { desktop: 794, tablet: 620, phone: 390 },
  preview: { desktop: 1038, tablet: 768, phone: 390 },
} as const;

const pageOptions = pageIds.map((id) => ({ id, label: pageNames[id] }));
const deviceOptions: { id: Device; label: ReactNode; name: string }[] = [
  { id: 'desktop', label: <Icon name="desktop" size={16} />, name: 'Desktop' },
  { id: 'tablet', label: <Icon name="tablet" size={16} />, name: 'Tablet' },
  { id: 'phone', label: <Icon name="mobile" size={16} />, name: 'Phone' },
];

const previewHref = '/seller/shop?view=preview';
const clampHeight = (value: number) => Math.min(480, Math.max(240, value));

/** What is picked on the open page. A stale pick falls back to the first section. */
function useSelection(studio: Studio) {
  const { canvas, setCanvas, state } = studio;
  const blocks = state.draft.pages[canvas.page];
  const known =
    canvas.selected === 'header' ||
    canvas.selected === 'footer' ||
    blocks.some((block) => block.id === canvas.selected);
  const selected = known ? canvas.selected : (blocks[0]?.id ?? 'header');
  const [part, setPart] = useState<{ id: LayerId; at: number }>();
  return {
    selected,
    part,
    select(id: string, layer?: LayerId) {
      setCanvas({ selected: id });
      setPart(layer ? { id: layer, at: Date.now() } : undefined);
    },
    openPage(page: PageId) {
      setCanvas({ page, selected: state.draft.pages[page][0]?.id ?? 'header' });
      setPart(undefined);
    },
  };
}

/** The draft without what the seller has hidden: what a visitor would see. */
const visible = (doc: ShopDoc): ShopDoc => ({
  ...doc,
  pages: {
    home: doc.pages.home.filter((block) => !block.hidden),
    shop: doc.pages.shop.filter((block) => !block.hidden),
    about: doc.pages.about.filter((block) => !block.hidden),
  },
});

/** The canvas: a page at a device's width, scaled down when the pane is narrower. */
function Stage({
  width,
  selected,
  onPick,
  pageRef,
  children,
}: {
  width: number;
  selected?: string | undefined;
  onPick?: ((event: MouseEvent) => void) | undefined;
  pageRef?: ((element: HTMLDivElement | null) => void) | undefined;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const fit = () => setZoom(Math.min(1, (element.clientWidth - 48) / width));
    fit();
    const watcher = new ResizeObserver(fit);
    watcher.observe(element);
    return () => watcher.disconnect();
  }, [width]);
  useEffect(() => {
    // A section picked in the layers comes into view.
    if (!selected) return;
    box.current
      ?.querySelector(`[data-block="${CSS.escape(selected)}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [selected]);
  return (
    <div ref={box} className={styles.stage}>
      <div
        ref={pageRef}
        className={styles.page}
        data-picked={selected}
        data-ratio={zoom}
        style={{ inlineSize: width, zoom }}
        onClick={onPick}
        onDragStart={(event) => event.preventDefault()}
      >
        {children}
      </div>
    </div>
  );
}

function HeightHandle({ height, onChange }: { height: number; onChange: (value: number) => void }) {
  const start = (event: ReactPointerEvent<HTMLSpanElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    const from = event.clientY;
    // Screen pixels per page pixel: the canvas may be drawn smaller than the page.
    const ratio = Number(handle.closest<HTMLElement>('[data-ratio]')?.dataset.ratio) || 1;
    const move = (moved: PointerEvent) =>
      onChange(clampHeight(Math.round((height + (moved.clientY - from) / ratio) / 4) * 4));
    const stop = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', stop);
      handle.removeEventListener('pointercancel', stop);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', stop);
    handle.addEventListener('pointercancel', stop);
  };
  const keys = (event: KeyboardEvent) => {
    const step = event.key === 'ArrowDown' ? 8 : event.key === 'ArrowUp' ? -8 : 0;
    if (!step) return;
    event.preventDefault();
    onChange(clampHeight(height + step));
  };
  return (
    <span
      role="slider"
      tabIndex={0}
      className={styles.resize}
      aria-label="Section height"
      aria-orientation="vertical"
      aria-valuemin={240}
      aria-valuemax={480}
      aria-valuenow={height}
      aria-valuetext={`${height} pixels`}
      data-nodrag
      onPointerDown={start}
      onKeyDown={keys}
    />
  );
}

/** The outline, handles and tools of the picked section. */
function Selection({
  studio,
  block,
  index,
  count,
  actions,
  onGrip,
}: {
  studio: Studio;
  block: Block;
  index: number;
  count: number;
  actions: BlockActions;
  onGrip: (event: ReactPointerEvent) => void;
}) {
  const name = blockTitle(block);
  const tool = (icon: IconName, label: string, run: () => void, disabled = false) => (
    <button type="button" aria-label={label} title={label} disabled={disabled} onClick={run}>
      <Icon name={icon} size={14} />
    </button>
  );
  return (
    <>
      <span className={styles.outline} aria-hidden="true">
        {Array.from({ length: 7 }, (_, at) => (
          <i key={at} />
        ))}
      </span>
      <div className={styles.tools} role="toolbar" aria-label={`${name} section`} data-nodrag>
        <span className={styles.toolGrip} aria-hidden="true" onPointerDown={onGrip}>
          <Icon name="drag" size={14} />
        </span>
        <strong>{name}</strong>
        {tool('chevronUp', 'Move up', () => actions.move(block.id, index - 1), index === 0)}
        {tool(
          'chevronDown',
          'Move down',
          () => actions.move(block.id, index + 1),
          index === count - 1,
        )}
        {tool('copy', 'Duplicate', () => actions.duplicate(block.id))}
        {tool('trash', 'Delete', () => actions.remove(block.id))}
      </div>
      {block.kind === 'hero' ? (
        <HeightHandle
          height={block.height}
          onChange={(height) =>
            editDraft(
              (doc) => withBlock(doc, studio.canvas.page, block.id, { height }),
              `${block.id}:height`,
            )
          }
        />
      ) : null}
    </>
  );
}

/** The sections of the canvas, each pickable and movable. */
function useCanvasBlocks(studio: Studio, selected: string, select: (id: string) => void) {
  const actions = useBlockActions(studio);
  const drag = useReorder(actions.move);
  const page = useRef<HTMLDivElement | null>(null);
  const blocks = studio.state.draft.pages[studio.canvas.page];
  const wrap = (block: Block, node: ReactNode) => {
    const index = blocks.findIndex((item) => item.id === block.id);
    const on = selected === block.id;
    return (
      <div
        className={styles.block}
        data-block={block.id}
        data-reorder={block.id}
        data-selected={on || undefined}
        data-hidden={block.hidden || undefined}
        data-dragging={drag.dragging === block.id || undefined}
        data-drop={drag.dropSide(index)}
        onClickCapture={() => select(block.id)}
        onPointerDown={(event) => {
          if (event.pointerType !== 'mouse') return;
          if ((event.target as Element).closest('[data-nodrag]')) return;
          drag.start(event, block.id, page.current);
        }}
      >
        {node}
        {block.hidden ? <span className={styles.hiddenMark}>Hidden</span> : null}
        {on ? (
          <Selection
            studio={studio}
            block={block}
            index={index}
            count={blocks.length}
            actions={actions}
            onGrip={(event) => drag.start(event, block.id, page.current)}
          />
        ) : null}
      </div>
    );
  };
  const pageRef = (element: HTMLDivElement | null) => {
    page.current = element;
  };
  /** The shop's header and footer are picked like sections; the header's tabs change pages. */
  const pick = (event: MouseEvent) => {
    const target = event.target as Element;
    if (target.closest('nav')) return;
    const part = target.closest<HTMLElement>('[data-shop-part]')?.dataset.shopPart;
    if (part) select(part);
  };
  return { wrap, pageRef, pick };
}

/** Undo, redo, preview, save and publish in the desktop header. */
function DraftActions({ studio, preview }: { studio: Studio; preview?: boolean | undefined }) {
  const { state } = studio;
  return (
    <>
      <IconButton icon="undo" label="Undo" size={16} disabled={!state.past.length} onClick={undo} />
      <IconButton
        icon="redo"
        label="Redo"
        size={16}
        disabled={!state.future.length}
        onClick={redo}
      />
      <span className={styles.divider} aria-hidden="true" />
      <LinkButton icon="eye" href={preview ? tabHref('builder') : previewHref}>
        {preview ? 'Back to editing' : 'Preview'}
      </LinkButton>
      <Button
        onClick={() => {
          saveDraft();
          toast('Draft saved.');
        }}
      >
        Save draft
      </Button>
      <Button kind="primary" icon="publish" onClick={studio.publishNow}>
        Publish
      </Button>
    </>
  );
}

/** Page tabs, a hint and the device widths above the canvas. */
function CanvasBar({
  studio,
  onPage,
  hint,
}: {
  studio: Studio;
  onPage: (page: PageId) => void;
  hint: string;
}) {
  const { canvas, setCanvas } = studio;
  return (
    <div className={styles.bar}>
      <Segmented label="Page" value={canvas.page} options={pageOptions} onChange={onPage} />
      <p>{hint}</p>
      <Segmented
        label="Device"
        value={canvas.device}
        options={deviceOptions}
        onChange={(device) => setCanvas({ device })}
        className={styles.devices}
      />
    </div>
  );
}

function BlockList({ actions }: { actions: BlockActions }) {
  return (
    <ul className={styles.palette}>
      {palette.map((kind) => (
        <li key={kind}>
          <button type="button" onClick={() => actions.add(kind)}>
            <span>
              <BlockSketch kind={kind} />
            </span>
            {blockNames[kind]}
          </button>
        </li>
      ))}
    </ul>
  );
}

function AddBlock({
  open,
  onClose,
  actions,
}: {
  open: boolean;
  onClose: () => void;
  actions: BlockActions;
}) {
  return (
    <Dialog open={open} onClose={onClose} title="Add a block" className={styles.addSheet}>
      <p className={styles.hint}>Tap a block to add it after the selected section.</p>
      <ul className={styles.tiles}>
        {palette.map((kind) => (
          <li key={kind}>
            <button
              type="button"
              onClick={() => {
                actions.add(kind);
                onClose();
              }}
            >
              <span>
                <BlockSketch kind={kind} />
              </span>
              {blockNames[kind]}
            </button>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}

function DeskBuilder({ studio, pane }: { studio: Studio; pane: 'design' | 'pages' }) {
  const router = useRouter();
  const { canvas, setCanvas, state } = studio;
  const { selected, part, select, openPage } = useSelection(studio);
  const actions = useBlockActions(studio);
  const { wrap, pageRef, pick } = useCanvasBlocks(studio, selected, select);
  const view = pane === 'pages' ? 'pages' : canvas.pane;

  const show = (next: 'layers' | 'blocks' | 'pages') => {
    if (next !== 'pages') setCanvas({ pane: next });
    if ((next === 'pages') !== (pane === 'pages'))
      router.push(tabHref(next === 'pages' ? 'pages' : 'builder'), { scroll: false });
  };

  return (
    <StudioFrame
      tab={pane === 'pages' ? 'pages' : 'builder'}
      name={studio.live.name}
      live={studio.liveLabel}
      status={draftStatus(studio)}
      actions={<DraftActions studio={studio} />}
      phone={{ title: 'Visual builder', back: tabHref('overview') }}
      fit="desktop"
    >
      <h1 className={styles.unseen}>{pane === 'pages' ? 'Pages' : 'Visual builder'}</h1>
      <div className={styles.builder}>
        <aside className={styles.pane} aria-label="Page structure">
          <Segmented
            label="Panel"
            value={view}
            options={[
              { id: 'layers', label: 'Layers' },
              { id: 'blocks', label: 'Blocks' },
              { id: 'pages', label: 'Pages' },
            ]}
            onChange={show}
            className={styles.paneTabs}
          />
          {view === 'layers' ? (
            <div className={styles.layerList}>
              <Layers studio={studio} selected={selected} onSelect={select} />
            </div>
          ) : view === 'blocks' ? (
            <>
              <p className={styles.paneNote}>Click a block to add it after the selected section.</p>
              <BlockList actions={actions} />
            </>
          ) : (
            <>
              <ul className={styles.pageList}>
                {pageIds.map((id) => (
                  <li key={id}>
                    <button
                      type="button"
                      aria-pressed={canvas.page === id}
                      onClick={() => openPage(id)}
                    >
                      <Thumb page={id} className={styles.paneThumb} />
                      <span>
                        <strong>{pageNames[id]}</strong>
                        <small>{pageHref(state.draft.slug, id)}</small>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              <p className={styles.paneNote}>
                Your shop has three pages. Product details and checkout stay with Meduzellar.
              </p>
            </>
          )}
        </aside>

        <section className={styles.canvas} aria-label="Canvas">
          <CanvasBar studio={studio} onPage={openPage} hint="Click to select, drag to move" />
          <Stage
            width={widths.builder[canvas.device]}
            selected={selected}
            onPick={pick}
            pageRef={pageRef}
          >
            <Storefront
              doc={state.draft}
              page={canvas.page}
              products={studio.products}
              mode="canvas"
              frame="builder"
              device={canvas.device}
              headingLevel={2}
              wrap={wrap}
              onPage={openPage}
            />
          </Stage>
        </section>

        <aside className={styles.side} aria-label="Section settings">
          <Inspector studio={studio} selected={selected} part={part} />
        </aside>
      </div>
    </StudioFrame>
  );
}

/** The phone builder: a small canvas above the settings of what is picked. */
function PocketBuilder({ studio }: { studio: Studio }) {
  const router = useRouter();
  const { state, canvas } = studio;
  const { selected, part, select, openPage } = useSelection(studio);
  const actions = useBlockActions(studio);
  const { wrap, pageRef, pick } = useCanvasBlocks(studio, selected, select);
  const [adding, setAdding] = useState(false);
  const [tall, setTall] = useState(false);

  // The phone has no Save button: its edits are kept as they are made.
  useEffect(() => {
    if (state.saved) return;
    const timer = window.setTimeout(saveDraft, 700);
    return () => window.clearTimeout(timer);
  }, [state.saved, state.draft]);

  const dock: [IconName, string, () => void][] = [
    ['layers', 'Layers', () => router.push(`${tabHref('pages')}#layers`)],
    ['plus', 'Blocks', () => setAdding(true)],
    ['file', 'Pages', () => router.push(tabHref('pages'))],
    ['eye', 'Preview', () => router.push(previewHref)],
  ];

  return (
    <StudioFrame
      tab="builder"
      name={studio.live.name}
      live={studio.liveLabel}
      chips={false}
      fit="all"
      phone={{
        title: 'Visual builder',
        sub: `${studio.liveLabel.label}, ${state.saved ? 'draft saved' : 'unsaved changes'}`,
        back: tabHref('overview'),
        actions: (
          <>
            <IconButton
              icon="undo"
              label="Undo"
              size={20}
              className={styles.phoneIcon}
              disabled={!state.past.length}
              onClick={undo}
            />
            <IconButton
              icon="redo"
              label="Redo"
              size={20}
              className={styles.phoneIcon}
              disabled={!state.future.length}
              onClick={redo}
            />
            <Button kind="primary" className={styles.phonePublish} onClick={studio.publishNow}>
              Publish
            </Button>
          </>
        ),
      }}
    >
      <h1 className={styles.unseen}>Visual builder</h1>
      <div className={styles.pocket} data-tall={tall || undefined}>
        <div className={styles.pageRow}>
          <div role="group" aria-label="Page">
            {pageIds.map((id) => (
              <button
                key={id}
                type="button"
                aria-pressed={canvas.page === id}
                onClick={() => openPage(id)}
              >
                {pageNames[id]}
              </button>
            ))}
          </div>
          <p>Tap a section to select</p>
        </div>
        <div className={styles.window}>
          <div
            ref={pageRef}
            className={styles.page}
            data-picked={selected}
            data-ratio={0.47}
            onClick={pick}
            onDragStart={(event) => event.preventDefault()}
          >
            <Storefront
              doc={state.draft}
              page={canvas.page}
              products={studio.products}
              mode="canvas"
              frame="pocket"
              device="phone"
              headingLevel={2}
              wrap={wrap}
              onPage={openPage}
            />
          </div>
        </div>
        <section className={styles.drawer} aria-label="Section settings">
          <button
            type="button"
            className={styles.grab}
            aria-expanded={tall}
            aria-label={tall ? 'Show more of the page' : 'Show more settings'}
            onClick={() => setTall((value) => !value)}
          />
          <Inspector studio={studio} selected={selected} part={part} sheet />
        </section>
        <nav className={styles.dock} aria-label="Builder tools">
          {dock.map(([icon, label, run]) => (
            <button key={label} type="button" onClick={run}>
              <Icon name={icon} size={20} />
              {label}
            </button>
          ))}
        </nav>
      </div>
      <AddBlock open={adding} onClose={() => setAdding(false)} actions={actions} />
    </StudioFrame>
  );
}

export function Builder({ studio, pane }: { studio: Studio; pane: 'design' | 'pages' }) {
  const phone = usePhone();
  if (!phone) return <DeskBuilder studio={studio} pane={pane} />;
  return pane === 'pages' ? <PagesScreen studio={studio} /> : <PocketBuilder studio={studio} />;
}

/** The phone's Pages screen: the three pages and the sections of the open one. */
function PagesScreen({ studio }: { studio: Studio }) {
  const router = useRouter();
  const { canvas, state, products } = studio;
  const { selected, select, openPage } = useSelection(studio);
  const actions = useBlockActions(studio);
  const [adding, setAdding] = useState(false);
  const hero = state.draft.pages.home.find((block) => block.kind === 'hero');
  const covers = products.flatMap((product) => (product.cover ? [product.cover] : [])).slice(0, 4);

  // The builder's Layers button lands on the list of sections.
  useEffect(() => {
    if (window.location.hash === '#layers')
      document.getElementById('layers')?.scrollIntoView({ block: 'start' });
  }, []);

  return (
    <StudioFrame
      tab="pages"
      name={studio.live.name}
      live={studio.liveLabel}
      phone={{
        title: 'Pages',
        back: tabHref('overview'),
        actions: (
          <IconButton
            icon="plus"
            label="Add a section"
            size={20}
            className={styles.phoneIcon}
            onClick={() => setAdding(true)}
          />
        ),
      }}
    >
      <div className={styles.pagesScreen}>
        <h1 className={styles.unseen}>Pages</h1>
        <ul className={styles.pageCards}>
          {pageIds.map((id) => (
            <li key={id}>
              <button type="button" aria-pressed={canvas.page === id} onClick={() => openPage(id)}>
                <span className={styles.picture} data-page={id} aria-hidden="true">
                  {id === 'home' && hero?.kind === 'hero' && hero.cover ? (
                    <img src={hero.cover} alt="" />
                  ) : id === 'shop' ? (
                    covers.map((cover) => <img key={cover} src={cover} alt="" />)
                  ) : (
                    <>
                      <i />
                      <i />
                      <i />
                    </>
                  )}
                </span>
                <span>
                  <strong>{pageNames[id]}</strong>
                  <small>{pageHref(state.draft.slug, id)}</small>
                </span>
              </button>
            </li>
          ))}
        </ul>
        <p className={styles.pagesNote}>
          Your shop has three pages. Product details and checkout stay with Meduzellar.
        </p>
        <div className={styles.layersHead} id="layers">
          <h2>Layers on {pageNames[canvas.page]}</h2>
          <span>Drag to reorder</span>
        </div>
        <Layers
          studio={studio}
          selected={selected}
          onSelect={(id, layer) => {
            select(id, layer);
            router.push(tabHref('builder'));
          }}
        />
      </div>
      <AddBlock open={adding} onClose={() => setAdding(false)} actions={actions} />
    </StudioFrame>
  );
}

export function Preview({ studio }: { studio: Studio }) {
  const phone = usePhone();
  const router = useRouter();
  const { canvas, state } = studio;
  const { openPage } = useSelection(studio);
  const doc = visible(state.draft);
  const device = phone ? 'phone' : canvas.device;
  const page = (
    <Storefront
      doc={doc}
      page={canvas.page}
      products={studio.products}
      mode="canvas"
      frame="preview"
      device={device}
      headingLevel={2}
      onPage={openPage}
    />
  );
  return (
    <StudioFrame
      tab="builder"
      name={studio.live.name}
      live={studio.liveLabel}
      status={draftStatus(studio)}
      actions={<DraftActions studio={studio} preview />}
      phone={{
        title: 'Preview',
        back: tabHref('builder'),
        actions: (
          <Tag tone="warn" className={styles.draftTag}>
            Draft
          </Tag>
        ),
      }}
      chips={false}
      fit="desktop"
      bottom={
        phone ? (
          <>
            <Button size="lg" onClick={() => router.push(tabHref('builder'))}>
              Back to editing
            </Button>
            <Button kind="primary" size="lg" onClick={studio.publishNow}>
              Publish
            </Button>
          </>
        ) : undefined
      }
    >
      <h1 className={styles.unseen}>Preview of your draft</h1>
      {phone ? (
        <div className={styles.phonePreview}>
          <div className={styles.pageRow}>
            <div role="group" aria-label="Page">
              {pageIds.map((id) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={canvas.page === id}
                  onClick={() => openPage(id)}
                >
                  {pageNames[id]}
                </button>
              ))}
            </div>
            <p>Phone preview of your draft</p>
          </div>
          {page}
        </div>
      ) : (
        <section className={styles.canvas} aria-label="Preview">
          <CanvasBar studio={studio} onPage={openPage} hint="Preview of your draft" />
          <Stage width={widths.preview[device]}>{page}</Stage>
        </section>
      )}
    </StudioFrame>
  );
}
