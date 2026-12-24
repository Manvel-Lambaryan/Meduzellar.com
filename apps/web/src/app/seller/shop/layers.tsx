'use client';

/** The sections of the open page as a list: pick, hide, and drag them into another order. */
import { useRef } from 'react';
import { Icon, type IconName } from '../../../components/shell/icons';
import type { LayerId } from '../../../demo/shop-studio';
import { layerNames } from '../../../demo/shop-studio';
import { blockIcons, blockTitle, useBlockActions, useReorder } from './blocks';
import styles from './layers.module.css';
import type { Studio } from './sample-studio';

const heroParts: [LayerId, IconName][] = [
  ['name', 'type'],
  ['headline', 'type'],
  ['text', 'type'],
  ['button', 'pointer'],
  ['cover', 'image'],
];

export function Layers({
  studio,
  selected,
  onSelect,
}: {
  studio: Studio;
  selected: string;
  /** A part of the hero (headline, button…) may be picked along with its section. */
  onSelect: (id: string, part?: LayerId) => void;
}) {
  const blocks = studio.state.draft.pages[studio.canvas.page];
  const actions = useBlockActions(studio);
  const list = useRef<HTMLUListElement>(null);
  const drag = useReorder(actions.move);

  const fixed = (id: 'header' | 'footer', name: string) => (
    <li className={styles.row} data-selected={selected === id || undefined}>
      <span className={styles.grip} />
      <button
        type="button"
        className={styles.name}
        aria-current={selected === id || undefined}
        onClick={() => onSelect(id)}
      >
        <Icon name="panel" size={15} />
        {name}
      </button>
    </li>
  );

  return (
    <ul className={styles.layers} ref={list} aria-label="Sections of this page">
      {fixed('header', 'Shop header')}
      {blocks.map((block, index) => {
        const title = blockTitle(block);
        return [
          <li
            key={block.id}
            className={styles.row}
            data-reorder={block.id}
            data-selected={selected === block.id || undefined}
            data-hidden={block.hidden || undefined}
            data-dragging={drag.dragging === block.id || undefined}
            data-drop={drag.dropSide(index)}
          >
            <span
              className={styles.grip}
              aria-hidden="true"
              onPointerDown={(event) => drag.start(event, block.id, list.current)}
            >
              <Icon name="drag" size={14} />
            </span>
            <button
              type="button"
              className={styles.name}
              aria-current={selected === block.id || undefined}
              aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
              onClick={() => onSelect(block.id)}
              onPointerDown={(event) => {
                if (event.pointerType === 'mouse') drag.start(event, block.id, list.current);
              }}
              onKeyDown={(event) => {
                if (!event.altKey) return;
                const step = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
                if (!step) return;
                event.preventDefault();
                actions.move(block.id, index + step);
              }}
            >
              <Icon name={blockIcons[block.kind]} size={15} />
              {title}
            </button>
            <button
              type="button"
              className={styles.eye}
              aria-label={block.hidden ? `Show ${title}` : `Hide ${title}`}
              aria-pressed={!block.hidden}
              onClick={() => actions.toggle(block.id)}
            >
              <Icon name="eye" size={15} />
            </button>
          </li>,
          block.kind === 'hero'
            ? heroParts.map(([part, icon]) => (
                <li key={`${block.id}-${part}`} className={styles.row} data-child>
                  <span className={styles.grip} />
                  <button
                    type="button"
                    className={styles.name}
                    onClick={() => onSelect(block.id, part)}
                  >
                    <Icon name={icon} size={15} />
                    {layerNames[part]}
                  </button>
                </li>
              ))
            : null,
        ];
      })}
      {fixed('footer', 'Footer')}
    </ul>
  );
}
