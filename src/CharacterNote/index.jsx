import { useState } from "react";
import ProfileSheet from "./ProfileSheet.jsx";
import PromptLog from "./PromptLog.jsx";
import TagMap from "./TagMap.jsx";

const TABS = [
  { id: 'profile', icon: '🪪', ja: '設定シート',    en: 'Profile' },
  { id: 'log',     icon: '📜', ja: 'プロンプトログ', en: 'Prompt Log' },
  { id: 'tagmap',  icon: '🗂️', ja: 'タグ対応表',    en: 'Tag Map' },
];

export default function CharacterNote({ char, lang, activeTool, posText, negText, onUpdateChar, onRestoreBlocks }) {
  const [tab, setTab] = useState(() => {
    const saved = sessionStorage.getItem('loom_noteTab');
    return TABS.some(t => t.id === saved) ? saved : 'profile';
  });

  return (
    <div className="max-w-[47.5rem] mx-auto px-3.5 py-[0.8125rem]">
      {/* Sub-tab bar */}
      <div className="flex gap-1 mb-4 flex-wrap">
        {TABS.map(t => (
          <button key={t.id} aria-pressed={tab === t.id}
            onClick={() => { sessionStorage.setItem('loom_noteTab', t.id); setTab(t.id); }}
            style={tab === t.id ? { background: char.color + '22', borderColor: char.color, color: char.color } : undefined}
            className={`rounded-[0.4375rem] px-2 py-2 text-xs font-mono cursor-pointer transition-all duration-[120ms] ${tab === t.id ? 'font-bold border' : 'border border-dim text-muted'}`}
          >
            {t.icon} {lang === 'ja' ? t.ja : t.en}
          </button>
        ))}
      </div>

      {tab === 'profile' && (
        <ProfileSheet char={char} lang={lang} onUpdate={onUpdateChar} />
      )}
      {tab === 'log' && (
        <PromptLog
          char={char} lang={lang} activeTool={activeTool}
          posText={posText} negText={negText}
          onUpdate={onUpdateChar}
          onRestoreBlocks={onRestoreBlocks}
        />
      )}
      {tab === 'tagmap' && (
        <TagMap char={char} lang={lang} onUpdate={onUpdateChar} blocks={char.blocks || []} />
      )}
    </div>
  );
}
