import { useCallback } from "react";

export function useOutputDrag(setOutputHeight) {
  return useCallback((e) => {
    e.preventDefault();
    const startY = e.clientY ?? e.touches?.[0]?.clientY;

    // Capture the output bar DOM node (parent of the drag handle).
    // Direct style updates bypass React re-renders entirely during drag.
    const bar = e.currentTarget.parentElement;
    const startH = bar.offsetHeight;
    const previous = bar.style.height;

    const onMove = (ev) => {
      ev.preventDefault(); // prevent page scroll while dragging
      const y = ev.clientY ?? ev.touches?.[0]?.clientY;
      bar.style.height = `${Math.max(120, startH + startY - y)}px`;
    };

    const onUp = (event) => {
      const height = bar.offsetHeight;
      if (height === startH || event.type === 'touchcancel' || event.type === 'blur') {
        bar.style.height = previous;
      } else {
        bar.style.height = `${height}px`;
        setOutputHeight(height);
      }
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup',   onUp);
      window.removeEventListener('touchmove', onMove);
      window.removeEventListener('touchend',  onUp);
      window.removeEventListener('touchcancel', onUp);
      window.removeEventListener('blur', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup',   onUp);
    window.addEventListener('touchmove', onMove, { passive: false });
    window.addEventListener('touchend',  onUp);
    window.addEventListener('touchcancel', onUp);
    window.addEventListener('blur', onUp);
  }, [setOutputHeight]);
}
