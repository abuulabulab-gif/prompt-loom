import { useState } from "react";
import { TOOLS } from "../data/tools.js";
import PromptLogEntry from "./PromptLogEntry.jsx";
import RecordModal from "./RecordModal.jsx";

export default function PromptLog({ char, lang, activeTool, posText, negText, onUpdate, onRestoreBlocks, drafts, setDraft }) {
  const setRecord = value => setDraft('record', value);
  const [filterTool, setFilterTool] = useState('all');
  const [filterLabel, setFilterLabel] = useState('');
  const [search, setSearch] = useState('');
  const [autoLog, setAutoLog] = useState(() => localStorage.getItem('loom_autolog_copy') !== 'false');

  const toggleAutoLog = () => {
    const next = !autoLog;
    setAutoLog(next);
    try { localStorage.setItem('loom_autolog_copy', String(next)); } catch {}
  };

  const log = char.promptLog || [];

  const addEntry = entry => {
    if (log.length >= 100) { alert(lang === 'ja' ? 'プロンプトログは最大100件まで保存できます。古い記録を削除してください。' : 'Prompt Log limit: 100 entries. Delete older records first.'); return; }
    onUpdate({ promptLog: [entry, ...log] });
    setRecord(null);
  };
  const deleteEntry = id => {
    onUpdate({ promptLog: log.filter(e => e.id !== id) });
    setDraft(`edit:${id}`, null);
  };
  const editEntry = updated => {
    onUpdate({ promptLog: log.map(e => e.id === updated.id ? updated : e) });
    setDraft(`edit:${updated.id}`, null);
  };

  const allLabels = [...new Set(log.flatMap(e => e.labels || []))];

  const filtered = log.filter(e => {
    if (filterTool !== 'all' && e.tool !== filterTool) return false;
    if (filterLabel && !(e.labels || []).includes(filterLabel)) return false;
    if (search) {
      const q = search.toLowerCase();
      if (!e.title?.toLowerCase().includes(q) &&
          !e.memo?.toLowerCase().includes(q) &&
          !e.posText?.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  // Group by date
  const groups = [];
  let lastDate = '';
  for (const entry of filtered) {
    const d = new Date(entry.ts);
    const dateStr = `${d.getFullYear()}/${d.getMonth()+1}/${String(d.getDate()).padStart(2,'0')}`;
    if (dateStr !== lastDate) { groups.push({ type: 'date', label: dateStr }); lastDate = dateStr; }
    groups.push({ type: 'entry', entry });
  }

  const handleRestore = entry => {
    if (window.confirm(lang === 'ja' ? 'ブロック設定を復元しますか？（現在の設定が上書きされます）' : 'Restore block settings? Current settings will be overwritten.')) {
      onRestoreBlocks(entry.blocks);
    }
  };

  return (
    <div>
      {/* Header */}
      <div className="flex items-center gap-2 mb-[0.6875rem] flex-wrap">
        <span className="text-fg text-xs font-bold">🗂 {lang === 'ja' ? 'プロンプトログ' : 'Prompt Log'}</span>
        <span className="text-muted text-[0.625rem] font-mono font-semibold">{log.length}{lang === 'ja' ? '件' : ' entries'}</span>
        <div className="flex-1" />
        <button
          onClick={toggleAutoLog}
          title={lang === 'ja' ? 'COPYで自動記録 ON/OFF' : 'Auto-log on COPY'}
          className="border rounded-md px-2 py-1 text-[0.625rem] font-mono cursor-pointer flex-shrink-0 flex items-center gap-1"
          style={autoLog
            ? { borderColor: char.color + '60', background: char.color + '18', color: char.color }
            : { borderColor: 'rgb(var(--dim))', background: 'transparent', color: 'rgb(var(--muted))' }}>
          <span>{autoLog ? '●' : '○'}</span>
          <span>{lang === 'ja' ? '自動記録' : 'Auto-log'}</span>
        </button>
        <button onClick={() => setRecord({ title: '', tool: activeTool || 'general', labels: [], labelInput: '', memo: '' })}
          style={{ background: char.color, color: '#000' }}
          className="border-none rounded-[0.4375rem] px-[0.6875rem] py-[0.3125rem] text-[0.6875rem] font-bold cursor-pointer flex-shrink-0">
          ＋ {lang === 'ja' ? '現在のプロンプトを記録' : 'Record current'}
        </button>
      </div>

      {/* Filters */}
      <div className="flex gap-[0.3125rem] flex-wrap mb-2.5">
        <select value={filterTool} onChange={e => setFilterTool(e.target.value)}
          className="bg-bg border border-line rounded-[0.3125rem] text-[0.625rem] px-[0.4375rem] py-1 font-mono text-muted outline-none cursor-pointer">
          <option value="all">{lang === 'ja' ? 'ツール: 全て' : 'Tool: All'}</option>
          {TOOLS.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        {allLabels.length > 0 && (
          <select value={filterLabel} onChange={e => setFilterLabel(e.target.value)}
            className="bg-bg border border-line rounded-[0.3125rem] text-[0.625rem] px-[0.4375rem] py-1 font-mono text-muted outline-none cursor-pointer">
            <option value="">{lang === 'ja' ? 'ラベル: 全て' : 'Label: All'}</option>
            {allLabels.map(l => <option key={l} value={l}>{l}</option>)}
          </select>
        )}
        <input value={search} onChange={e => setSearch(e.target.value)}
          placeholder={lang === 'ja' ? '🔍 タイトル・メモを検索...' : '🔍 Search...'}
          className="bg-bg border border-line rounded-[0.3125rem] text-[0.625rem] px-2 py-1 font-mono text-fg outline-none flex-1 min-w-[6.25rem]" />
        {(filterTool !== 'all' || filterLabel || search) && (
          <button onClick={() => { setFilterTool('all'); setFilterLabel(''); setSearch(''); }}
            className="bg-transparent border border-dim rounded-[0.3125rem] px-[0.4375rem] py-1 text-[0.625rem] font-mono text-muted cursor-pointer">
            ✕
          </button>
        )}
      </div>

      {/* Note about auto-save */}
      {log.length === 0 && (
        <div className="text-center py-8">
          <div className="text-muted text-[0.6875rem] font-mono mb-1.5">
            {lang === 'ja' ? '（まだ記録がありません）' : '(no logs yet)'}
          </div>
          <div className="text-muted text-[0.625rem] font-mono leading-[1.6]">
            {lang === 'ja'
              ? 'COPYボタンで自動記録、または上の「＋ 記録」から手動保存できます'
              : 'Auto-saved on COPY, or use the button above to save manually'}
          </div>
        </div>
      )}

      {log.length > 0 && filtered.length === 0 && (
        <div className="text-muted text-[0.6875rem] font-mono text-center py-5">
          {lang === 'ja' ? '（条件に一致するログがありません）' : '(no matching entries)'}
        </div>
      )}

      {groups.map((item, i) =>
        item.type === 'date' ? (
          <div key={`d-${i}`} className="text-muted text-[0.625rem] font-mono font-semibold py-1 mb-1.5 border-b border-line">
            ── {item.label}
          </div>
        ) : (
          <PromptLogEntry key={item.entry.id}
            entry={item.entry} lang={lang} char={char}
            draft={drafts[`edit:${item.entry.id}`]} setDraft={value => setDraft(`edit:${item.entry.id}`, value)}
            onRestore={handleRestore}
            onDelete={deleteEntry}
            onEdit={editEntry}
          />
        )
      )}

      {drafts.record && (
        <RecordModal char={char} lang={lang} draft={drafts.record} setDraft={setRecord}
          posText={posText} negText={negText}
          existingLabels={allLabels}
          onSave={addEntry} onClose={() => setRecord(null)} />
      )}
    </div>
  );
}
