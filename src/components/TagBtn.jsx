import { useState, useRef, useEffect, useId } from "react";
import { createPortal } from "react-dom";

const SUPPORTS_HOVER = typeof window !== 'undefined'
  && window.matchMedia('(hover: hover) and (pointer: fine)').matches;

const IS_TOUCH = typeof window !== 'undefined' && ('ontouchstart' in window || navigator.maxTouchPoints > 0);

const LONG_PRESS_MS = 420;

export default function TagBtn({ tag, color, lang, isFav, active, analyzed, disabled, selectMode, selected, conflict, desc, large, onInsert, onToggleFav, wrapperRef }) {
  const [h, setH] = useState(false);
  const [tipPos, setTipPos] = useState(null);
  const [longTip, setLongTip] = useState(false); // touch long-press tooltip
  const wrapRef = useRef(null);
  const setRef = el => { wrapRef.current = el; wrapperRef?.(el); };
  const longPressTimer = useRef(null);
  const longFired = useRef(false);
  const hideTimer = useRef(null);
  const tipId = useId();
  useEffect(() => () => {
    clearTimeout(longPressTimer.current);
    clearTimeout(hideTimer.current);
  }, []);
  useEffect(() => {
    if (!tipPos) return;
    const dismiss = () => { setLongTip(false); setTipPos(null); };
    const escape = e => {
      if (e.key !== 'Escape' || e.isComposing) return;
      e.preventDefault();
      dismiss();
    };
    window.addEventListener('scroll', dismiss, true);
    window.addEventListener('resize', dismiss);
    window.addEventListener('keydown', escape, true);
    return () => {
      window.removeEventListener('scroll', dismiss, true);
      window.removeEventListener('resize', dismiss);
      window.removeEventListener('keydown', escape, true);
    };
  }, [tipPos]);

  const errorColor   = 'rgb(var(--c-red))';
  const softColor    = 'rgb(var(--warn-text))'; // amber — for level:'warn' conflicts
  const analyzeColor = 'rgb(var(--c-teal))';
  const bg = selected           ? color + '33'
    : conflict === 'error'      ? 'rgb(var(--c-red) / 0.12)'
    : conflict === 'warn'       ? 'rgb(var(--warn-text) / 0.08)'
    : active                    ? color + '22'
    : analyzed                  ? 'rgb(var(--c-teal) / 0.1)'
    : h                         ? color + '1a'
    : isFav                     ? 'rgb(var(--warn-text) / 0.08)'
    : 'rgb(var(--surface-alt))';
  const bd = selected           ? color
    : conflict === 'error'      ? 'rgb(var(--c-red) / 0.4)'
    : conflict === 'warn'       ? 'rgb(var(--warn-text) / 0.35)'
    : active                    ? color + '90'
    : analyzed                  ? 'rgb(var(--c-teal) / 0.44)'
    : h                         ? color + '70'
    : isFav                     ? 'rgb(var(--warn-text) / 0.3)'
    : 'rgb(var(--border))';
  const fg = selected           ? color
    : conflict === 'error'      ? errorColor
    : conflict === 'warn'       ? softColor
    : active                    ? color
    : analyzed                  ? analyzeColor
    : h                         ? color
    : isFav                     ? 'rgb(var(--warn-text))'
    : 'rgb(var(--text) / 0.9)';

  const calcTipPos = rect => {
    const vw = window.innerWidth, vh = window.innerHeight;
    const width = Math.min(320, vw - 32);
    const above = rect.top > vh - rect.bottom;
    return {
      width, left: Math.max(16, Math.min(rect.left + (rect.width - width) / 2, vw - width - 16)),
      ...(above ? { bottom: vh - rect.top + 8 } : { top: rect.bottom + 8 }),
    };
  };

  const handleEnter = () => {
    if (!SUPPORTS_HOVER) return;
    setH(true);
    if (desc && wrapRef.current) setTipPos(calcTipPos(wrapRef.current.getBoundingClientRect()));
  };
  const handleLeave = () => { setH(false); setTipPos(null); };

  // Long-press tooltip for touch devices
  const handleTouchStart = (_e) => {
    clearTimeout(hideTimer.current);
    clearTimeout(longPressTimer.current);
    if (!desc || !wrapRef.current || disabled || selectMode) return;
    longFired.current = false;
    longPressTimer.current = setTimeout(() => {
      if (!wrapRef.current) return;
      longFired.current = true;
      setTipPos(calcTipPos(wrapRef.current.getBoundingClientRect()));
      setLongTip(true);
    }, LONG_PRESS_MS);
  };
  const handleTouchEnd = () => {
    clearTimeout(longPressTimer.current);
    if (longFired.current) {
      // Long press fired — suppress the click so tag is NOT toggled
      hideTimer.current = setTimeout(() => { setLongTip(false); setTipPos(null); longFired.current = false; }, 1800);
    }
  };
  const handleTouchMove = () => {
    clearTimeout(longPressTimer.current);
    setLongTip(false);
    setTipPos(null);
  };

  const showTip = (h && desc && tipPos && !selectMode && !disabled && SUPPORTS_HOVER)
               || (longTip && desc && tipPos && !selectMode && !disabled);

  return (
    <div
      ref={setRef}
      onMouseEnter={handleEnter}
      onMouseLeave={handleLeave}
      onTouchStart={IS_TOUCH ? handleTouchStart : undefined}
      onTouchEnd={IS_TOUCH ? handleTouchEnd : undefined}
      onTouchMove={IS_TOUCH ? handleTouchMove : undefined}
      onTouchCancel={handleTouchMove}
      style={{ background: bg, border: `1px solid ${bd}`, opacity: disabled ? 0.4 : 1, boxShadow: active && !selectMode ? `0 0 0 1px ${color}40` : 'none' }}
      className="loom-tag inline-flex items-center rounded-[0.3125rem] overflow-hidden transition-all duration-100"
    >
      {showTip && createPortal(
        <div id={tipId} role="tooltip" style={tipPos} className="loom-tag-help">
          <p>{lang === 'ja' ? tag.en : tag.ja}</p>
          {lang === 'ja' ? desc.ja : desc.en}
        </div>, document.body
      )}
      <button
        aria-describedby={showTip ? tipId : undefined}
        onFocus={e => { if (e.target.matches(':focus-visible')) handleEnter(); }}
        onBlur={handleLeave}
        disabled={disabled || (selectMode && active)}
        aria-pressed={Boolean(selectMode ? selected : active)}
        onClick={(e) => {
          // Suppress click when a long-press tooltip just fired
          if (longFired.current) { e.preventDefault(); return; }
          setTipPos(null);
          onInsert(e);
        }}
        title={
          conflict === 'error' ? (lang === 'ja' ? `⚠ 競合タグ: ${tag.en}` : `⚠ Conflicting tag: ${tag.en}`) :
          conflict === 'warn'  ? (lang === 'ja' ? `〜 不自然な組み合わせ: ${tag.en}` : `〜 Unusual combination: ${tag.en}`) :
          (lang === 'ja' ? tag.en : tag.ja)
        }
        style={{ color: fg }}
        className={`bg-transparent border-none cursor-pointer font-mono tracking-tight ${large ? 'loom-tag-large px-2.5 py-1.5 text-[0.9375rem]' : 'px-[0.4375rem] py-[0.1875rem] text-xs'} ${(active || selected) ? 'font-bold' : 'font-normal'}`}
      >
        {conflict === 'error' ? '⚠ ' : conflict === 'warn' ? '〜 ' : (analyzed && !active && !selectMode) ? '◎ ' : ''}
        {!selectMode && active && '✓ '}
        {selectMode && active ? '✓ ' : selected ? '☑ ' : selectMode ? '☐ ' : ''}
        {lang === 'ja' ? tag.ja : tag.en}
      </button>
      {onToggleFav && !selectMode && (active || isFav) && (
        <button
          aria-pressed={Boolean(isFav)} aria-label={lang === 'ja' ? tag.ja + 'をピン留め' : 'Pin ' + tag.en}
          onClick={e => { e.stopPropagation(); onToggleFav(); }}
          className={`bg-transparent border-l border-dim cursor-pointer leading-none ${large ? 'px-[0.4375rem] py-1.5 text-[0.8125rem]' : 'px-[0.3125rem] py-1 text-[0.625rem]'} ${isFav ? 'text-warn' : 'text-muted'}`}
        >★</button>
      )}
    </div>
  );
}
