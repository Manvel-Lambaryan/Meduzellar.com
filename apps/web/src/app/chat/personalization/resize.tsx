import { useRef, useState, useEffect, type CSSProperties } from 'react';
import s from './sidebar.module.css';

export function useSidebarWidth(owner: string | undefined) {
  const [state, set] = useState({ owner, width: 0 });
  if (state.owner !== owner) set({ owner, width: 0 });
  const [viewport, measure] = useState(0);
  useEffect(() => {
    const read = () => measure(window.innerWidth);
    read();
    window.addEventListener('resize', read);
    return () => window.removeEventListener('resize', read);
  }, []);
  const drag = useRef<{ x: number; width: number } | null>(null);
  const min = 264,
    max = Math.max(min, Math.min(480, Math.floor(viewport * 0.42)));
  const clamp = (w: number) => Math.min(max, Math.max(min, Math.round(w)));
  const width = state.width ? clamp(state.width) : 0;
  const reset = () => set({ owner, width: 0 });
  const adjust = (w: number) => set({ owner, width: clamp(w) });
  return {
    reset,
    className: width ? s.resized : '',
    style: width ? ({ '--chat-list-width': width + 'px' } as CSSProperties) : undefined,
    handle: owner ? (
      <div
        role="separator"
        tabIndex={0}
        aria-label="Resize chat list"
        aria-orientation="vertical"
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={width || (viewport <= 1024 ? 264 : 300)}
        title="Drag or use arrow keys to resize. Double-click to reset."
        className={s.handle}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = {
            x: e.clientX,
            width: e.currentTarget.previousElementSibling!.getBoundingClientRect().width,
          };
        }}
        onPointerMove={(e) => {
          if (drag.current && e.currentTarget.hasPointerCapture(e.pointerId))
            adjust(drag.current.width + e.clientX - drag.current.x);
        }}
        onLostPointerCapture={() => {
          drag.current = null;
        }}
        onDoubleClick={reset}
        onKeyDown={(e) => {
          const w = e.currentTarget.previousElementSibling!.getBoundingClientRect().width;
          const step = e.shiftKey ? 32 : 8;
          if (e.key === 'ArrowRight') adjust(w + step);
          else if (e.key === 'ArrowLeft') adjust(w - step);
          else if (e.key === 'Home') adjust(min);
          else if (e.key === 'End') adjust(max);
          else if (e.key === 'Enter') reset();
          else return;
          e.preventDefault();
        }}
      />
    ) : null,
  };
}
