// 2026-12-13 LOOM — 入口と検索で、背後の操作を止めて閉じたら呼び出し元へ戻す。
import { useLayoutEffect, useRef } from 'react';

export default function Dialog({ label, onClose, children, className = '' }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    dialog.querySelector('[data-initial-focus]')?.focus({ preventScroll: true });
    return () => dialog.close();
  }, []);

  return (
    <dialog ref={ref} aria-label={label} className={`loom-dialog ${className}`}
      onCancel={e => { e.preventDefault(); onClose(); }}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      {children}
    </dialog>
  );
}
