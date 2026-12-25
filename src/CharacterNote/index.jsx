import { useState } from "react";
import ProfileSheet from "./ProfileSheet.jsx";
import PromptLog from "./PromptLog.jsx";
import TagMap from "./TagMap.jsx";

const TABS = [
  { id: 'profile', icon: '🪪', ja: '設定シート',    en: 'Profile' },
  { id: 'log',     icon: '📜', ja: 'プロンプトログ', en: 'Prompt Log' },
  { id: 'tagmap',  icon: '🗂️', ja: 'タグ対応表',    en: 'Tag Map' },
];

export default function CharacterNote({ char, characters, visible = true, lang, activeTool, posText, negText, onUpdateChar, onRestoreBlocks, previewOutput, onApply }) {
  const [tab, setTab] = useState(() => {
    const saved = sessionStorage.getItem('loom_noteTab');
    return TABS.some(t => t.id === saved) ? saved : 'profile';
  });

  // 複製したキャラはログIDも同じ。未確定の入力は保存・同期対象から分け、キャラごとに持つ。
  const [byChar, setByChar] = useState(() => new Map());
  if (byChar.size && characters) {
    const ids = new Set(characters.map(c => c.id));
    const remaining = [...byChar].filter(([id]) => ids.has(id));
    if (remaining.length !== byChar.size) setByChar(new Map(remaining));
  }
  if (!visible) return null;

  const drafts = byChar.get(char.id) || {};
  const setDraft = (key, value) => setByChar(prev => {
    const next = new Map(prev);
    const own = { ...prev.get(char.id) };
    if (value == null) delete own[key];
    else own[key] = value;
    if (Object.keys(own).length) next.set(char.id, own);
    else next.delete(char.id);
    return next;
  });

  return (
    <div key={char.id} className="max-w-[47.5rem] mx-auto px-3.5 py-[0.8125rem]">
      {/* Sub-tab bar */}
      <div className="note-tabs flex gap-1 mb-4 flex-wrap">
        {TABS.map(t => (
          <button key={t.id} aria-pressed={tab === t.id}
            onClick={() => { sessionStorage.setItem('loom_noteTab', t.id); setTab(t.id); }}
            style={tab === t.id ? { background: char.color + '22', borderColor: char.color, color: char.color } : undefined}
            className={`rounded-[0.4375rem] px-2 py-2 max-[399px]:grow max-[399px]:px-1 max-[399px]:min-h-10 text-xs font-mono cursor-pointer transition-all duration-[120ms] ${tab === t.id ? 'font-bold border' : 'border border-dim text-muted'}`}
          >
            <span className="max-[369px]:hidden">{t.icon} </span>{lang === 'ja' ? t.ja : t.en}
          </button>
        ))}
      </div>

      {tab === 'profile' && (
        <ProfileSheet previewOutput={previewOutput} onApply={onApply} char={char} lang={lang} onUpdate={onUpdateChar} />
      )}
      {tab === 'log' && (
        <PromptLog
          drafts={drafts} setDraft={setDraft}
          char={char} lang={lang} activeTool={activeTool}
          posText={posText} negText={negText}
          onUpdate={onUpdateChar}
          onRestoreBlocks={onRestoreBlocks}
        />
      )}
      {tab === 'tagmap' && (
        <TagMap previewOutput={previewOutput} onApply={onApply} char={char} lang={lang} onUpdate={onUpdateChar} blocks={char.blocks || []}
          draft={drafts.row} setDraft={row => setDraft('row', row)} />
      )}
    </div>
  );
}
