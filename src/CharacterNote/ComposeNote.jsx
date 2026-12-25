import { useState } from 'react';
import Dialog from '../components/Dialog.jsx';
import { assembleNote, noteStatus, noteReason } from './noteBlocks.js';
import './compose.css';

export default function ComposeNote({ char, rows, lang, previewOutput, onApply }) {
  const [selection, setSelection] = useState(null);
  const ja = lang === 'ja';
  const blocks = char.blocks;
  const byId = new Map(blocks.map(b => [b.id, b]));
  const candidates = rows.map(row => {
    const target = byId.get(row.block);
    return { ...row, dest: (ja ? target?.name : target?.nameEn) || target?.name || row.block,
      status: noteStatus(target, row.tags) };
  });
  const available = candidates.filter(row => !row.status);
  if (!rows.length) return null;

  const chooseAll = () => setSelection(new Set(available.map(r => r.id)));
  const close = () => setSelection(null);
  const selected = selection ? available.filter(row => selection.has(row.id)) : [];
  const result = selection ? assembleNote(blocks, selected) : blocks;
  const changed = result.filter((b, i) => b !== blocks[i]);
  const preview = previewOutput && changed.length ? previewOutput(result, changed) : [];
  const heading = ja ? 'プロンプトを組み立てる' : 'Build prompt';
  const complete = candidates.every(r => r.status === 'present');
  const count = available.length;
  return (
    <>
      <div className="note-dock">
        <span className="min-w-0 truncate text-xs font-semibold" title={char.name}>{char.name}</span>
        <span className="text-xs text-muted shrink-0">{complete ? (ja ? '反映済み' : 'Added') :
          (ja ? '候補 ' + count + '件' : count + ' ready')}</span>
        <button className="note-build" onClick={chooseAll} aria-haspopup="dialog">
          {count ? (ja ? '組み立てる' : 'Build prompt') : (ja ? '反映状況' : 'Review')}
          <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
            <path d="M2 8h11M8 3l5 5-5 5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>
      {selection && <Dialog label={heading} className="note-review" onClose={close}>
        <div className="note-review-panel">
          <header>
            <div className="min-w-0">
              <div className="truncate text-xs text-muted">{char.name}</div>
              <h2 className="font-bold text-base">{heading}</h2>
            </div>
            <button className="note-secondary" data-initial-focus onClick={close}>{ja ? '戻る' : 'Back'}</button>
          </header>
          <div className="note-scroll">
            <div className="flex gap-2 items-center justify-between mb-2">
              <span className="text-xs text-muted">{ja ? '同じ欄にあるタグはそのまま残します。' : 'Keeps existing tags in each block.'}</span>
              {!!count && <button className="note-secondary" onClick={selected.length === count ? () => setSelection(new Set()) : chooseAll}>
                {selected.length === count ? (ja ? '全解除' : 'Clear all') : (ja ? '全選択' : 'Select all')}
              </button>}
            </div>
            {candidates.map(row => (
              <label className="note-pick" key={row.id}>
                <input type="checkbox" checked={!row.status && selection.has(row.id)} disabled={!!row.status}
                  onChange={e => {
                    const next = new Set(selection);
                    if (e.target.checked) next.add(row.id);
                    else next.delete(row.id);
                    setSelection(next);
                  }} />
                <span className="min-w-0">
                  <span className="flex gap-x-2 items-center flex-wrap text-xs">
                    <strong>{row.label}</strong>
                    <span className="text-muted">→ {row.dest}</span>
                    {row.mapped && <span className="text-accent">{ja ? '対応表一致' : 'Tag Map match'}</span>}
                    {row.suggested && <span className="text-accent">{ja ? '辞書一致' : 'Dictionary match'}</span>}
                    {row.status && <span className="font-semibold">{noteReason(row.status, lang)}</span>}
                  </span>
                  <span className="font-mono text-xs">{row.tags}</span>
                </span>
              </label>
            ))}
          </div>
          <footer>
            {preview.length > 0 && <div className="note-preview" aria-live="polite">
              {preview.map(({label, text}) => <div key={label}>
                <strong className="text-xs text-muted">{label}</strong>
                <p className="font-mono text-xs leading-relaxed">{text}</p>
              </div>)}
            </div>}
            <div className="flex gap-2 justify-between items-center">
              <span role="status" className="text-xs text-muted">{ja ? selected.length + '件選択' : selected.length + ' selected'}</span>
              <button className="note-build" disabled={!changed.length} onClick={() => onApply(result, changed)}>
                {ja ? '反映して出力へ' : 'Apply & view output'}
              </button>
            </div>
          </footer>
        </div>
      </Dialog>}
    </>
  );
}
