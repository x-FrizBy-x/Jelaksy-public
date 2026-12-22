"use client";

import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

type DragState = {
  from: number;
  over: number;
  pointerId: number;
  startY: number;
  dy: number;
  /** Vertical space the dragged row takes up, gap included. */
  slot: number;
  /** Where the dragged row started, top and bottom. */
  fromTop: number;
  fromBottom: number;
  rowMiddles: number[];
};

/**
 * Drag-to-reorder for a vertical list whose rows are the direct children of
 * `listRef`. Each row's handle gets `handleProps(index)`: drag it (mouse, pen
 * or touch), or focus it and press the arrow keys. While dragging, the row
 * follows the pointer and the others slide aside through `shiftOf` (CSS
 * transforms only, so the DOM order and pointer capture stay put). `onMove`
 * runs once, on drop, and only when the place changed.
 */
export function useDragReorder<T extends HTMLElement>({
  count,
  busy,
  onMove,
}: {
  count: number;
  busy: boolean;
  onMove: (from: number, to: number) => void;
}) {
  const listRef = useRef<T>(null);
  const [drag, setDrag] = useState<DragState | null>(null);

  function move(from: number, to: number) {
    if (to !== from && to >= 0 && to < count) onMove(from, to);
  }

  function shiftOf(index: number): number | null {
    if (!drag) return null;
    const { from, over, slot } = drag;
    if (index === from) return drag.dy;
    if (from < index && index <= over) return -slot;
    if (over <= index && index < from) return slot;
    return 0;
  }

  function handleProps(index: number) {
    return {
      disabled: busy,
      onPointerDown(event: PointerEvent<HTMLElement>) {
        if (busy || event.button !== 0 || !listRef.current) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        const rects = (Array.from(listRef.current.children) as HTMLElement[]).map((row) =>
          row.getBoundingClientRect()
        );
        const own = rects[index];
        const slot =
          index < rects.length - 1
            ? rects[index + 1].top - own.top
            : own.height + (index > 0 ? own.top - rects[index - 1].bottom : 0);
        setDrag({
          from: index,
          over: index,
          pointerId: event.pointerId,
          startY: event.clientY,
          dy: 0,
          slot,
          fromTop: own.top,
          fromBottom: own.bottom,
          rowMiddles: rects.map((rect) => rect.top + rect.height / 2),
        });
      },
      onPointerMove(event: PointerEvent<HTMLElement>) {
        if (!drag || event.pointerId !== drag.pointerId) return;
        // A row swaps places once the dragged row's leading edge passes its
        // middle, so tall rows (phases) move as easily as short ones (tasks).
        const dy = event.clientY - drag.startY;
        const top = drag.fromTop + dy;
        const bottom = drag.fromBottom + dy;
        const over = drag.rowMiddles.filter((middle, i) =>
          i < drag.from ? middle <= top : i > drag.from && middle < bottom
        ).length;
        setDrag({ ...drag, over, dy });
      },
      onPointerUp(event: PointerEvent<HTMLElement>) {
        if (!drag || event.pointerId !== drag.pointerId) return;
        setDrag(null);
        move(drag.from, drag.over);
      },
      onPointerCancel(event: PointerEvent<HTMLElement>) {
        if (drag && event.pointerId === drag.pointerId) setDrag(null);
      },
      onKeyDown(event: KeyboardEvent<HTMLElement>) {
        const by = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
        if (!by || busy) return;
        event.preventDefault();
        move(index, index + by);
      },
    };
  }

  return { listRef, handleProps, shiftOf, draggingIndex: drag?.from ?? null };
}
