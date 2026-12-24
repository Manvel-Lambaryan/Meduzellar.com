'use client';

/**
 * The sections of a sample page: their names and pictures, what can be done with them, and
 * dragging them into another order with a mouse or a finger.
 */
import { useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { IconName } from '../../../components/shell/icons';
import { toast } from '../../../components/shell/toast';
import {
  blockNames,
  editDraft,
  newBlock,
  withBlocks,
  type Block,
  type BlockKind,
} from '../../../demo/shop-studio';
import type { Studio } from './sample-studio';
import styles from './blocks.module.css';

export const blockIcons: Record<BlockKind, IconName> = {
  hero: 'image',
  highlights: 'list',
  featured: 'grid',
  grid: 'grid',
  collections: 'folder',
  categories: 'folder',
  gallery: 'image',
  text: 'type',
  image: 'image',
  button: 'pointer',
  faq: 'help',
  seller: 'person',
  promo: 'sparkle',
  divider: 'minus',
};

/** What a section is called in the layers list: a text section goes by its title. */
export const blockTitle = (block: Block) =>
  block.kind === 'text' && block.title ? block.title : blockNames[block.kind];

/** The blocks a seller can add, in the order of the design. */
export const palette: BlockKind[] = [
  'hero',
  'featured',
  'grid',
  'collections',
  'gallery',
  'highlights',
  'text',
  'image',
  'button',
  'faq',
  'seller',
  'divider',
];

/** A picture of a block, for the list of blocks to add. */
export function BlockSketch({ kind }: { kind: BlockKind }) {
  const bars = (count: number) => Array.from({ length: count }, (_, index) => <i key={index} />);
  const parts: Partial<Record<BlockKind, number>> = {
    hero: 3,
    featured: 4,
    grid: 8,
    collections: 3,
    gallery: 4,
    highlights: 6,
    text: 4,
    image: 1,
    button: 1,
    faq: 6,
    seller: 3,
    divider: 1,
  };
  return (
    <span className={styles.sketch} data-kind={kind} aria-hidden="true">
      {bars(parts[kind] ?? 1)}
    </span>
  );
}

export type BlockActions = ReturnType<typeof useBlockActions>;

/** What can be done with the sections of the page that is open. */
export function useBlockActions(studio: Studio) {
  const { canvas, setCanvas, state } = studio;
  const page = canvas.page;
  const blocks = state.draft.pages[page];
  const set = (next: Block[], key?: string) => editDraft((doc) => withBlocks(doc, page, next), key);
  const indexOf = (id: string) => blocks.findIndex((block) => block.id === id);

  return {
    move(id: string, to: number) {
      const from = indexOf(id);
      if (from < 0 || to < 0 || to >= blocks.length || from === to) return;
      const next = [...blocks];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved!);
      set(next);
    },
    duplicate(id: string) {
      const from = indexOf(id);
      const block = blocks[from];
      if (!block) return;
      const copy: Block = { ...block, id: `${block.kind}-${Date.now().toString(36)}` };
      set([...blocks.slice(0, from + 1), copy, ...blocks.slice(from + 1)]);
      setCanvas({ selected: copy.id });
    },
    remove(id: string) {
      const from = indexOf(id);
      const block = blocks[from];
      if (!block) return;
      const next = blocks.filter((item) => item.id !== id);
      set(next);
      setCanvas({ selected: (next[from] ?? next[from - 1])?.id ?? 'header' });
      toast(`${blockTitle(block)} removed. Undo brings it back.`);
    },
    /** After the selected section; at the top under the header, at the end past the footer. */
    add(kind: BlockKind) {
      const block = newBlock(kind);
      const at =
        canvas.selected === 'header'
          ? 0
          : indexOf(canvas.selected) < 0
            ? blocks.length
            : indexOf(canvas.selected) + 1;
      set([...blocks.slice(0, at), block, ...blocks.slice(at)]);
      setCanvas({ selected: block.id });
      toast(`${blockNames[kind]} added.`);
    },
    toggle(id: string) {
      set(blocks.map((block) => (block.id === id ? { ...block, hidden: !block.hidden } : block)));
    },
  };
}

/**
 * Drags a section within a list. Items carry `data-reorder={id}`; the drop position follows
 * the pointer past their middles.
 */
export function useReorder(move: (id: string, to: number) => void) {
  const [drag, setDrag] = useState<{ id: string; from: number; to: number } | null>(null);

  const start = (event: ReactPointerEvent, id: string, list: HTMLElement | null) => {
    if (event.button !== 0 || !list) return;
    const origin = { x: event.clientX, y: event.clientY };
    const rows = () => [...list.querySelectorAll<HTMLElement>('[data-reorder]')];
    const from = rows().findIndex((row) => row.dataset.reorder === id);
    let to = from;
    let active = false;

    const swallow = (click: MouseEvent) => {
      click.stopPropagation();
      click.preventDefault();
    };
    const onMove = (moved: PointerEvent) => {
      if (!active && Math.hypot(moved.clientX - origin.x, moved.clientY - origin.y) < 6) return;
      active = true;
      moved.preventDefault();
      const items = rows();
      let before = items.findIndex((row) => {
        const box = row.getBoundingClientRect();
        return moved.clientY < box.top + box.height / 2;
      });
      if (before < 0) before = items.length;
      to = before > from ? before - 1 : before;
      setDrag({ id, from, to });
    };
    const end = (commit: boolean) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      if (active) {
        // The release after a drag is not a click.
        window.addEventListener('click', swallow, { capture: true, once: true });
        window.setTimeout(() => window.removeEventListener('click', swallow, true), 0);
        if (commit && to !== from) move(id, to);
      }
      setDrag(null);
    };
    const onUp = () => end(true);
    const onCancel = () => end(false);
    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  };

  /** Where the dragged section would land, marked on the item at that place. */
  const dropSide = (index: number) =>
    drag && drag.to === index && drag.to !== drag.from
      ? drag.to < drag.from
        ? ('before' as const)
        : ('after' as const)
      : undefined;

  return { dragging: drag?.id, start, dropSide };
}
