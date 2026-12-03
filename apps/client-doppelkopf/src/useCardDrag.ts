import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Pointer-basiertes Drag & Drop für Handkarten (Maus + Touch).
 * Ziehen startet erst nach 6 px Bewegung, damit normales Tippen (Karte spielen) funktioniert.
 * Ziel ist eine EINFÜGE-LÜCKE zwischen zwei Karten (0 = vor die erste, n = hinter die letzte).
 */
export function useCardDrag(enabled: boolean, onReorder: (from: number, gap: number) => void) {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overGap, setOverGap] = useState<number | null>(null);
  const start = useRef<{ x: number; y: number; index: number } | null>(null);
  const gapRef = useRef<number | null>(null);
  const dragRef = useRef<number | null>(null);

  /** Lücke unter dem Zeiger: linke Hälfte der Karte -> davor, rechte Hälfte -> dahinter. */
  const findGapAt = useCallback((x: number, y: number): number | null => {
    const els = document.elementsFromPoint(x, y);
    for (const el of els) {
      const attr = (el as HTMLElement).dataset?.dragIndex;
      if (attr !== undefined) {
        const rect = el.getBoundingClientRect();
        const idx = Number(attr);
        return x < rect.left + rect.width / 2 ? idx : idx + 1;
      }
    }
    return null;
  }, []);

  const onPointerDown = useCallback((e: React.PointerEvent, index: number) => {
    if (!enabled) return;
    start.current = { x: e.clientX, y: e.clientY, index };
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    const mv = (e: PointerEvent) => {
      const s = start.current;
      if (!s) return;
      if (dragRef.current === null) {
        if (Math.hypot(e.clientX - s.x, e.clientY - s.y) < 6) return;
        dragRef.current = s.index;
        setDragIndex(s.index);
        gapRef.current = s.index;
        setOverGap(s.index);
      }
      const gap = findGapAt(e.clientX, e.clientY);
      if (gap !== null && gap !== gapRef.current) {
        gapRef.current = gap;
        setOverGap(gap);
      }
    };
    const up = () => {
      const s = start.current;
      start.current = null;
      if (dragRef.current !== null) {
        const from = dragRef.current;
        const gap = gapRef.current;
        if (gap !== null && gap !== from && gap !== from + 1) {
          onReorder(from, gap);
        }
        dragRef.current = null;
        setDragIndex(null);
        gapRef.current = null;
        setOverGap(null);
      }
    };
    window.addEventListener('pointermove', mv);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointermove', mv);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, [enabled, findGapAt, onReorder]);

  return { dragIndex, overGap, onPointerDown };
}
