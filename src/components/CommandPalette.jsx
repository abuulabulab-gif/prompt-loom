import { useState, useEffect, useRef } from "react";

import Dialog from "./Dialog.jsx";

function fuzzy(query, str) {
  if (!query) return true;
  const q = query.toLowerCase();
  const s = str.toLowerCase();
  if (s.includes(q)) return true;
  let qi = 0;
  for (let i = 0; i < s.length && qi < q.length; i++) {
    if (s[i] === q[qi]) qi++;
  }
  return qi === q.length;
}

export default function CommandPalette({ commands, lang, onClose }) {
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef(null);
  const listRef = useRef(null);

  const filtered = query.trim()
    ? commands.filter(cmd => fuzzy(query, cmd.label) || fuzzy(query, cmd.labelJa || '') || fuzzy(query, cmd.group))
    : commands;

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { setCursor(0); }, [query]);

  useEffect(() => { inputRef.current?.focus(); }, []);

  useEffect(() => {
    const el = listRef.current?.querySelector(`[data-idx="${cursor}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [cursor]);

  const run = (cmd) => { onClose(); cmd.action(); };

  const onKeyDown = (e) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setCursor(c => Math.min(c + 1, filtered.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setCursor(c => Math.max(c - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (filtered[cursor]) run(filtered[cursor]); }
    else if (e.key === 'Escape') { onClose(); }
  };

  const groups = [...new Set(filtered.map(c => c.group))];

  return (
    <Dialog label={lang === 'ja' ? 'コマンド' : 'Commands'} onClose={onClose} className="loom-search">
      <div onClick={e => e.stopPropagation()}
        className="min-h-0 flex flex-col bg-surface border border-linebright rounded-[0.875rem] w-full max-w-[33.75rem] overflow-hidden shadow-[0_20px_60px_rgba(0,0,0,0.7)]">

        {/* Search input */}
        <div className="flex items-center gap-2 px-3.5 py-[0.6875rem] border-b border-line">
          <span className="text-muted text-sm">⌘</span>
          <input
            ref={inputRef}
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder={lang === 'ja' ? 'コマンドを検索...' : 'Search commands...'}
            className="flex-1 min-w-0 bg-transparent text-fg text-[0.8125rem] outline-none placeholder:text-dim font-mono"
          />
          <kbd className="text-dim text-[0.625rem] font-mono border border-dim rounded px-[0.3125rem] py-0.5">Esc</kbd>
        </div>

        {/* Results */}
        <div ref={listRef} className="max-h-[22.5rem] overflow-y-auto py-1.5">
          {filtered.length === 0 ? (
            <div className="text-muted text-xs font-mono text-center py-8">
              {lang === 'ja' ? '見つかりません' : 'No results'}
            </div>
          ) : groups.map(group => {
            const items = filtered.filter(c => c.group === group);
            return (
              <div key={group}>
                <div className={`text-muted text-[0.625rem] font-mono font-semibold px-3.5 pt-2 pb-1 ${/[a-zA-Z]/.test(group[0]) ? 'uppercase tracking-[0.10em]' : 'tracking-[0.05em]'}`}>
                  {group}
                </div>
                {items.map(cmd => {
                  const idx = filtered.indexOf(cmd);
                  const active = idx === cursor;
                  return (
                    <div
                      key={cmd.id}
                      data-idx={idx}
                      onClick={() => run(cmd)}
                      onMouseEnter={() => setCursor(idx)}
                      style={active ? { background: 'rgb(var(--tint-accent))' } : undefined}
                      className="flex items-center gap-3 px-3.5 py-2 cursor-pointer transition-colors duration-75"
                    >
                      <span className="text-base flex-shrink-0 w-[1.375rem] text-center">{cmd.icon}</span>
                      <div className="flex-1 min-w-0">
                        <div className={`text-xs font-semibold ${active ? 'text-accent' : 'text-fg'}`}>
                          {lang === 'ja' && cmd.labelJa ? cmd.labelJa : cmd.label}
                        </div>
                        {cmd.description && (
                          <div className="text-muted text-[0.625rem] font-mono truncate">{cmd.description}</div>
                        )}
                      </div>
                      {cmd.shortcut && (
                        <kbd className="text-muted text-[0.625rem] font-mono border border-dim rounded px-[0.3125rem] py-0.5 flex-shrink-0">
                          {cmd.shortcut}
                        </kbd>
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>

        <div className="border-t border-line px-3.5 py-[0.4375rem] flex gap-4 items-center">
          <span className="text-dim text-[0.625rem] font-mono">↑↓ {lang === 'ja' ? '移動' : 'navigate'}</span>
          <span className="text-dim text-[0.625rem] font-mono">↵ {lang === 'ja' ? '実行' : 'run'}</span>
          <span className="text-dim text-[0.625rem] font-mono">Esc {lang === 'ja' ? '閉じる' : 'close'}</span>
        </div>
      </div>
    </Dialog>
  );
}
