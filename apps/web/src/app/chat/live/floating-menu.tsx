'use client';

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { Icon, type IconName } from '../icons';
import styles from '../chat.module.css';

/** Where a menu opens: at a pointer, or next to the control that opened it. */
export type MenuAnchor = { x: number; y: number } | HTMLElement;

/** On phones a menu is a sheet at the bottom edge (chat.module.css). */
const isPhone = () => window.matchMedia('(max-width: 47.99rem)').matches;

/**
 * A menu in the browser's top layer, so no scroller or glass panel can clip it. Closes on
 * Escape, a press elsewhere, scrolling or resizing; arrows move between its buttons and focus
 * returns to where it was.
 */
export function FloatingMenu({
  anchor,
  label,
  onClose,
  children,
}: {
  anchor: MenuAnchor;
  label: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  /** A press that began inside. A finger lifting after the long press that opened the menu did not. */
  const pressedInside = useRef(false);
  useEffect(() => {
    close.current = onClose;
  });

  useLayoutEffect(() => {
    const menu = root.current;
    if (!menu) return;
    const before = document.activeElement;
    if (!menu.matches(':popover-open')) menu.showPopover();
    const place = () => {
      if (isPhone()) {
        menu.style.removeProperty('left');
        menu.style.removeProperty('top');
        return;
      }
      const { width, height } = menu.getBoundingClientRect();
      const edge = 8;
      let x: number;
      let y: number;
      if (anchor instanceof HTMLElement) {
        const box = anchor.getBoundingClientRect();
        x = box.right - width > edge ? box.right - width : box.left;
        y = box.bottom + 6;
        if (y + height > window.innerHeight - edge) y = box.top - height - 6;
      } else ({ x, y } = anchor);
      menu.style.left = `${Math.max(edge, Math.min(x, window.innerWidth - width - edge))}px`;
      menu.style.top = `${Math.max(edge, Math.min(y, window.innerHeight - height - edge))}px`;
    };
    place();
    const sized = new ResizeObserver(place);
    sized.observe(menu);
    menu.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });

    const outside = (event: Event) => {
      if (!menu.contains(event.target as Node)) close.current();
    };
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      close.current();
    };
    const gone = () => close.current();
    // A phone's keyboard closing resizes the page: the sheet stays.
    const resized = () => (isPhone() ? undefined : close.current());
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('scroll', outside, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', resized);
    window.addEventListener('blur', gone);
    return () => {
      sized.disconnect();
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('scroll', outside, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', resized);
      window.removeEventListener('blur', gone);
      const inside = menu.contains(document.activeElement);
      if (menu.matches(':popover-open')) menu.hidePopover();
      if (before instanceof HTMLElement && (inside || document.activeElement === document.body))
        before.focus({ preventScroll: true });
    };
  }, [anchor]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.target instanceof HTMLInputElement) return;
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
    if (!step || event.defaultPrevented) return;
    event.preventDefault();
    const buttons = [...event.currentTarget.querySelectorAll<HTMLElement>('button')];
    const index = buttons.indexOf(document.activeElement as HTMLElement);
    buttons[(index + step + buttons.length) % buttons.length]?.focus();
  }

  return (
    <div
      ref={root}
      popover="manual"
      role="group"
      aria-label={label}
      className={styles.floatingMenu}
      onKeyDown={onKeyDown}
      // Inside a message or a chat row: a press here is not a press on the row.
      onClick={(event) => event.stopPropagation()}
      onClickCapture={(event) => {
        // Keyboard clicks have no detail.
        if (event.detail === 0 || pressedInside.current) return;
        event.preventDefault();
        event.stopPropagation();
      }}
      onPointerDown={(event) => {
        pressedInside.current = true;
        event.stopPropagation();
      }}
      onContextMenu={(event) => event.stopPropagation()}
    >
      {children}
    </div>
  );
}

export function MenuItem({
  icon,
  danger = false,
  onClick,
  children,
}: {
  icon: IconName;
  danger?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={styles.menuItem}
      data-danger={danger || undefined}
      onClick={onClick}
    >
      <Icon name={icon} />
      {children}
    </button>
  );
}

/**
 * Right click, the context-menu key and a long press on a touch screen: one callback with
 * the place. Shift + right click keeps the browser's own menu.
 */
export function useContextMenu(open: (at: { x: number; y: number }) => void) {
  const timer = useRef<number | undefined>(undefined);
  const start = useRef<{ x: number; y: number } | null>(null);
  const [pressing, setPressing] = useState(false);
  const pressed = useRef(false);
  const stop = () => {
    window.clearTimeout(timer.current);
    setPressing(false);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return {
    pressing,
    handlers: {
      onContextMenu: (event: React.MouseEvent) => {
        if (event.shiftKey) return;
        event.preventDefault();
        stop();
        // Android also sends this after a long press that already opened the menu.
        if (pressed.current) return;
        const box = event.currentTarget.getBoundingClientRect();
        // The context-menu key has no pointer position: open at the element.
        open(
          event.clientX || event.clientY
            ? { x: event.clientX, y: event.clientY }
            : { x: box.left + 16, y: box.top + 16 },
        );
      },
      onPointerDown: (event: React.PointerEvent) => {
        pressed.current = false;
        if (event.pointerType !== 'touch' || !event.isPrimary) return;
        const at = { x: event.clientX, y: event.clientY };
        start.current = at;
        setPressing(true);
        timer.current = window.setTimeout(() => {
          pressed.current = true;
          setPressing(false);
          navigator.vibrate?.(10);
          open(at);
        }, 450);
      },
      onPointerMove: (event: React.PointerEvent) => {
        const from = start.current;
        if (from && Math.hypot(event.clientX - from.x, event.clientY - from.y) > 10) stop();
      },
      onPointerUp: stop,
      onPointerCancel: stop,
      // The finger lifting after a long press is not a tap on what is under it.
      onClickCapture: (event: React.MouseEvent) => {
        if (!pressed.current) return;
        pressed.current = false;
        event.preventDefault();
        event.stopPropagation();
      },
    },
  };
}
