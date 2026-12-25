import { useState, useMemo } from "react";
import ComposeNote from "./ComposeNote.jsx";
import { uid } from "../data/constants.js";
import { destinationId, noteBlocks, insertNoteTags, noteReason, noteStatus } from "./noteBlocks.js";

export default function TagMap({ char, lang, onUpdate, blocks, draft, setDraft, previewOutput, onApply }) {
  const tagMap = (char.tagMap || []).map(row => row.targetBlock === 'feature'
    ? { ...row, targetBlock: destinationId(row.targetBlock) } : row);
  const [copyNotice, setCopyNotice] = useState('');
  const [lastBlock, setLastBlock] = useState('face');
  const toggleForm = () => setDraft(draft ? null : { label: '', promptTags: '', targetBlock: lastBlock, notes: '' });

  const blockOptions = useMemo(() => noteBlocks(blocks), [blocks]);

  const charBlockIds = useMemo(() => new Set((blocks || []).map(b => b.id)), [blocks]);

  const addRow = () => {
    if (!draft.label.trim()) return;
    if (tagMap.length >= 200) { alert(lang === 'ja' ? 'タグ対応表は最大200件まで登録できます' : 'Tag Map limit: 200 rows'); return; }
    const { label, promptTags, targetBlock, notes } = draft;
    onUpdate({ tagMap: [...tagMap, { id: uid(), label: label.trim(), promptTags: promptTags.trim(), targetBlock, notes: notes.trim(), pinned: false }] });
    setLastBlock(targetBlock);
    setDraft(null);
  };

  const deleteRow = id => {
    if (!window.confirm(lang === 'ja' ? 'この行を削除しますか？' : 'Delete this row?')) return;
    onUpdate({ tagMap: tagMap.filter(r => r.id !== id) });
  };

  const updateRow = (id, upd) => onUpdate({ tagMap: tagMap.map(r => r.id === id ? { ...r, ...upd } : r) });

  const copyTags = async row => {
    try {
      await navigator.clipboard.writeText(row.promptTags);
      setCopyNotice(lang === 'ja' ? 'タグをコピーしました' : 'Tags copied');
    } catch {
      setCopyNotice(lang === 'ja' ? 'コピーできませんでした。タグ欄を選択してコピーしてください。' : 'Copy failed. Select and copy the tag field.');
    }
  };


  const sorted = [...tagMap.filter(r => r.pinned), ...tagMap.filter(r => !r.pinned)];
  const fields = lang === 'ja'
    ? ['設定', 'プロンプトタグ', 'ブロック', '備考']
    : ['Setting', 'Prompt tags', 'Block', 'Notes'];
  const cell = 'py-1 pr-2 max-[599px]:col-span-2 max-[599px]:flex max-[599px]:items-center max-[599px]:pr-0';
  const caption = 'min-[600px]:hidden w-[6.25rem] shrink-0 text-xs text-muted';
  const input = 'w-full min-w-0 bg-transparent border-none rounded font-mono text-xs max-[599px]:bg-bg max-[599px]:px-2 max-[599px]:min-h-9';
  const action = 'min-w-8 min-h-8 max-[599px]:min-w-10 max-[599px]:min-h-10 rounded border border-dim bg-transparent text-sm text-muted';

  const blockLabel = id => {
    const b = blockOptions.find(b => b.id === id);
    return b ? (lang === 'ja' ? b.ja : b.en) : id;
  };

  return (
    <div>
      <div className="flex items-center gap-2 mb-[0.6875rem]">
        <span className="text-fg text-xs font-bold">🔗 {lang === 'ja' ? 'タグ対応表' : 'Tag Map'}</span>
        <span className="text-muted text-[0.625rem] font-mono font-semibold">{tagMap.length}{lang === 'ja' ? '件' : ' rows'}</span>
        <div className="flex-1" />
        <button onClick={toggleForm} aria-expanded={!!draft}
          style={draft ? { background: char.color + '22', borderColor: char.color, color: char.color } : undefined}
          className={`rounded-md px-2.5 py-1 text-[0.625rem] font-mono cursor-pointer border ${draft ? 'font-bold' : 'border-dim text-muted'}`}>
          {draft ? `✕ ${lang === 'ja' ? 'キャンセル' : 'Cancel'}` : `＋ ${lang === 'ja' ? '行を追加' : 'Add row'}`}
        </button>
      </div>
      {copyNotice && <p role="status" className="mb-2 text-sm text-fg">{copyNotice}</p>}
      {/* Add form */}
      {draft && (
        <div className="mb-3 p-3 bg-bg border rounded-lg" style={{ borderColor: char.color + '40' }}>
          <div className="grid grid-cols-2 gap-2 mb-[0.4375rem]">
            <div>
              <div className="text-muted text-[0.625rem] font-mono font-semibold mb-[0.1875rem]">{lang === 'ja' ? '設定（日本語）' : 'Setting label'}</div>
              <input value={draft.label} onChange={e => setDraft({ ...draft, label: e.target.value })}
                placeholder={lang === 'ja' ? '例: 銀黒の長髪' : 'e.g. silver black hair'}
                className="w-full bg-surface border border-line rounded-[0.3125rem] text-[0.6875rem] px-[0.4375rem] py-[0.3125rem] font-mono text-fg outline-none" />
            </div>
            <div>
              <div className="text-muted text-[0.625rem] font-mono font-semibold mb-[0.1875rem]">{lang === 'ja' ? 'プロンプトタグ' : 'Prompt tags'}</div>
              <input value={draft.promptTags} onChange={e => setDraft({ ...draft, promptTags: e.target.value })}
                placeholder="silver hair, long hair"
                className="w-full bg-surface border border-line rounded-[0.3125rem] text-[0.6875rem] px-[0.4375rem] py-[0.3125rem] font-mono text-fg outline-none" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 mb-[0.5625rem]">
            <div>
              <div className="text-muted text-[0.625rem] font-mono font-semibold mb-[0.1875rem]">{lang === 'ja' ? '対象ブロック' : 'Target block'}</div>
              <select value={draft.targetBlock} onChange={e => setDraft({ ...draft, targetBlock: e.target.value })}
                className="w-full bg-surface border border-line rounded-[0.3125rem] text-[0.6875rem] px-[0.4375rem] py-[0.3125rem] font-mono text-fg outline-none cursor-pointer">
                {blockOptions.map(b => <option key={b.id} value={b.id}>{lang === 'ja' ? b.ja : b.en}</option>)}
              </select>
            </div>
            <div>
              <div className="text-muted text-[0.625rem] font-mono font-semibold mb-[0.1875rem]">{lang === 'ja' ? '備考' : 'Notes'}</div>
              <input value={draft.notes} onChange={e => setDraft({ ...draft, notes: e.target.value })} placeholder="—"
                className="w-full bg-surface border border-line rounded-[0.3125rem] text-[0.6875rem] px-[0.4375rem] py-[0.3125rem] font-mono text-fg outline-none" />
            </div>
          </div>
          <button onClick={addRow}
            className="note-build" disabled={!draft.label.trim()}>
            {lang === 'ja' ? '追加' : 'Add'}
          </button>
        </div>
      )}

      {tagMap.length === 0 ? (
        <div className="text-center py-8">
          <div className="text-muted text-[0.6875rem] font-mono mb-1.5">
            {lang === 'ja' ? '（まだ行がありません）' : '(no rows yet)'}
          </div>
          <div className="text-muted text-[0.625rem] font-mono leading-[1.6]">
            {lang === 'ja'
              ? '設定上の表現（日本語）とプロンプトタグ（英語）を対応づけて管理できます'
              : 'Map character settings to prompt tags'}
          </div>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full max-[599px]:block">
            <thead className="max-[599px]:sr-only">
              <tr className="border-b border-line text-muted text-[0.625rem] font-mono font-bold uppercase tracking-[0.07em]">
                <th className="w-9" />
                {fields.map(field => <th key={field} className="text-left pb-1.5 pr-2">{field}</th>)}
                <th className="pb-1.5 w-[3.75rem]" />
              </tr>
            </thead>
            <tbody className="max-[599px]:block">
              {sorted.map(row => {
                const status = row.promptTags?.trim() && noteStatus(blocks.find(b => b.id === row.targetBlock), row.promptTags);
                return (
                <tr key={row.id} className="border-b border-line hover:bg-surfalt/50 max-[599px]:grid max-[599px]:grid-cols-[auto_minmax(0,1fr)] max-[599px]:mb-3 max-[599px]:rounded-lg max-[599px]:bg-surface max-[599px]:p-2">
                  <td className="py-1 pr-1">
                    <button onClick={() => updateRow(row.id, { pinned: !row.pinned })}
                      aria-pressed={!!row.pinned} aria-label={lang === 'ja' ? 'ピン固定' : 'Pin row'}
                      className="min-w-8 min-h-8 max-[599px]:min-w-10 max-[599px]:min-h-10 text-lg text-muted aria-pressed:text-warn">
                      {row.pinned ? '★' : '☆'}
                    </button>
                  </td>
                  <td className={cell}>
                    <span className={caption}>{fields[0]}</span>
                    <input aria-label={fields[0]} value={row.label} onChange={e => updateRow(row.id, { label: e.target.value })}
                      className={`${input} text-fg`} />
                  </td>
                  <td className={cell}>
                    <span className={caption}>{fields[1]}</span>
                    <input aria-label={fields[1]} value={row.promptTags} onChange={e => updateRow(row.id, { promptTags: e.target.value })}
                      className={`${input} text-prompt`} />
                  </td>
                  <td className={cell}>
                    <span className={caption}>{fields[2]}</span>
                    <div className="flex flex-1 min-w-0 items-center gap-[0.1875rem]">
                      {!charBlockIds.has(row.targetBlock) && (
                        <span title={lang === 'ja' ? 'このブロックは現在存在しません' : 'Block no longer exists'} className="text-[0.625rem] flex-shrink-0">⚠️</span>
                      )}
                      <select aria-label={fields[2]} value={row.targetBlock} onChange={e => updateRow(row.id, { targetBlock: e.target.value })}
                        className={`${input} text-muted cursor-pointer min-[600px]:max-w-[8rem]`}>
                        {!charBlockIds.has(row.targetBlock) && <option value={row.targetBlock || ''} disabled>{lang === 'ja' ? '再選択' : 'Reselect'}</option>}
                        {blockOptions.map(b => <option key={b.id} value={b.id}>{lang === 'ja' ? b.ja : b.en}</option>)}
                      </select>
                    </div>
                  </td>
                  <td className={cell}>
                    <span className={caption}>{fields[3]}</span>
                    <input aria-label={fields[3]} value={row.notes} onChange={e => updateRow(row.id, { notes: e.target.value })}
                      placeholder="—" className={`${input} text-muted`} />
                  </td>
                  <td className="py-1 max-[599px]:row-start-1 max-[599px]:col-start-2">
                    <div className="flex gap-1 items-center justify-end">
                      <button onClick={() => insertNoteTags(blocks, row.targetBlock, row.promptTags, onUpdate, lang)}
                        disabled={!row.promptTags?.trim() || !!status}
                        aria-label={lang === 'ja' ? `「${blockLabel(row.targetBlock)}」ブロックに追加` : `Add to ${blockLabel(row.targetBlock)} block`}
                        style={charBlockIds.has(row.targetBlock) ? { borderColor: char.color + '60', color: char.color } : undefined}
                        title={noteReason(status, lang) || (lang === 'ja' ? `「${blockLabel(row.targetBlock)}」ブロックに追加` : `Add to ${blockLabel(row.targetBlock)} block`)}
                        className={`${action} font-semibold disabled:opacity-30`}>
                        {status === 'present' ? '✓' : status ? '–' : '→'}
                      </button>
                      <button onClick={() => copyTags(row)} disabled={!row.promptTags?.trim()}
                        style={{ borderColor: char.color + '60', color: char.color }}
                        aria-label={lang === 'ja' ? 'タグをコピー' : 'Copy tags'}
                        title={lang === 'ja' ? 'タグをコピー' : 'Copy tags'}
                        className={action}>📋</button>
                      <button onClick={() => deleteRow(row.id)}
                        aria-label={lang === 'ja' ? '行を削除' : 'Delete row'}
                        className={action}>✕</button>
                    </div>
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
          <div className="text-muted text-[0.625rem] font-mono mt-2">
            {lang === 'ja' ? '💡 行をクリックして直接編集。→でブロックに追加、📋でコピー、★でピン固定' : '💡 Click to edit inline. → inserts into block, 📋 copies, ★ pins to top'}
          </div>
        </div>
      )}
      <ComposeNote char={char} lang={lang} previewOutput={previewOutput} onApply={onApply}
        rows={sorted.filter(r => r.promptTags?.trim()).map(r => ({
          id: r.id, label: r.label, tags: r.promptTags, block: r.targetBlock
        }))} />
    </div>
  );
}
