'use client';

/** The approved Shop Studio on the sample shop (PDF 10.1–10.10). */
import { useMemo, useState } from 'react';
import { toast } from '../../../components/shell/toast';
import { sellerStore } from '../../../demo/seller';
import {
  changesBetween,
  liveDoc,
  publish,
  studioStore,
  type Change,
  type PageId,
  type ShopDoc,
  type StudioState,
} from '../../../demo/shop-studio';
import { sampleShelf } from '../../shop/sample';
import type { Shelf } from '../../shop/storefront';
import { Builder, Preview } from './builder';
import { Developer } from './developer';
import { Media } from './media';
import { Animations } from './motion';
import { Overview } from './overview';
import { ShopSettings, type Details } from './shop-settings';
import type { ViewId } from './studio';
import { Versions } from './versions';

export type Device = 'desktop' | 'tablet' | 'phone';
/** What the builder has open; it stays while the seller moves between tools. */
export type Canvas = {
  page: PageId;
  selected: string;
  device: Device;
  /** Which list the desktop builder shows beside the canvas. */
  pane: 'layers' | 'blocks';
};

export type Studio = {
  state: StudioState;
  /** The published shop. */
  live: ShopDoc;
  changes: Change[];
  products: Shelf[];
  canvas: Canvas;
  setCanvas: (change: Partial<Canvas>) => void;
  /** Shop settings typed but not saved; they stay while the seller moves between tools. */
  details: Partial<Details>;
  setDetails: (details: Partial<Details>) => void;
  /** The header pill. */
  liveLabel: { label: string; on: boolean };
  publishNow: () => void;
};

export const publishNow = () => {
  const number = publish();
  toast(number ? `Version ${number} is published.` : 'Nothing new to publish.');
};

export function SampleStudio({ view }: { view: ViewId }) {
  const state = studioStore.use();
  const { unlisted } = sellerStore.use();
  const [canvas, setState] = useState<Canvas>({
    page: 'home',
    selected: 'hero',
    device: 'desktop',
    pane: 'layers',
  });
  const [details, setDetails] = useState<Partial<Details>>({});
  const live = liveDoc(state);
  const changes = useMemo(() => changesBetween(live, state.draft), [live, state.draft]);
  const products = useMemo(
    () => sampleShelf.filter((product) => !unlisted.includes(product.id)),
    [unlisted],
  );
  const studio: Studio = {
    state,
    live,
    changes,
    products,
    canvas,
    setCanvas: (change) => setState((current) => ({ ...current, ...change })),
    details,
    setDetails,
    liveLabel: { label: `Live v${state.versions[0]?.number ?? 1}`, on: true },
    publishNow,
  };
  switch (view) {
    case 'builder':
      return <Builder studio={studio} pane="design" />;
    case 'pages':
      return <Builder studio={studio} pane="pages" />;
    case 'preview':
      return <Preview studio={studio} />;
    case 'developer':
      return <Developer studio={studio} />;
    case 'media':
      return <Media studio={studio} />;
    case 'animations':
      return <Animations studio={studio} />;
    case 'versions':
      return <Versions studio={studio} />;
    case 'settings':
      return <ShopSettings studio={studio} />;
    default:
      return <Overview studio={studio} />;
  }
}

/** "Draft saved", or what still has to happen to it. */
export const draftStatus = (studio: Studio) =>
  studio.state.saved
    ? ({ label: 'Draft saved', tone: 'ok' } as const)
    : ({ label: 'Unsaved changes', tone: 'warn' } as const);
