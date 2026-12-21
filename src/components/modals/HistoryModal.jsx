import { countTags, fmtTime } from "../../data/constants.js";
import Dialog from "../Dialog.jsx";

export default function HistoryModal({ history, activeChar, lang, onClose, onRestore, onDelete }) {
  const ja = lang === 'ja';
  const heading = ja ? 'プロンプト履歴' : 'Prompt history';
  return (
    <Dialog label={heading} onClose={onClose}>
      <div className="bg-surface border border-linebright rounded-[0.875rem] w-full max-w-[38.75rem] max-h-[80vh] flex flex-col overflow-hidden">
        <header className="px-4 py-3 border-b border-line flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-fg text-sm font-bold">{heading} <span className="ml-1 font-normal text-xs text-muted">{history.length}/20</span></h2>
          <button data-initial-focus onClick={onClose} className="border border-dim rounded-md px-2.5 min-h-9 text-muted text-xs">
            {ja ? '閉じる' : 'Close'}
          </button>
          <p className="w-full text-xs text-muted break-all">{ja ? '復元先' : 'Restore to'}　<strong className="text-fg">{activeChar?.name}</strong></p>
        </header>

        <div className="overflow-y-auto flex-1">
          {history.length === 0 ? (
            <div className="text-muted text-center p-9 text-xs font-mono">
              {lang === 'ja' ? 'COPYまたは📸でここに保存されます' : 'Saved here when you press COPY or 📸'}
            </div>
          ) : history.map(h => (
            <article key={h.id} className="p-3 border-b border-line flex flex-wrap gap-2 items-center">
              <div className="w-full flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold break-all">{h.charEmoji} {h.charName}</h3>
                {h.charId !== activeChar?.id && <span className="text-xs rounded bg-tint-warn text-warn-text px-1.5">{ja ? '別のキャラ' : 'Other character'}</span>}
                <span className="text-muted text-xs">{fmtTime(h.ts)}</span>
                <span className="text-muted text-xs">{countTags(h.posText)}{ja ? 'タグ' : ' tags'}</span>
                {h.isSnapshot && <span className="text-accent text-xs">{ja ? '手動保存' : 'Snapshot'}</span>}
              </div>
              <div className="flex-1 min-w-[min(14rem,100%)]">
                <p className="line-clamp-2 break-all text-prompt text-xs font-mono">{h.posText || '(empty)'}</p>
                {h.negText && <p className="line-clamp-1 text-muted text-xs mt-1 break-all">− {h.negText}</p>}
              </div>
              <div className="flex items-center gap-2 ml-auto">
                <button onClick={() => onRestore(h)} disabled={!Array.isArray(h.blocks)}
                  className="border border-accent/40 rounded-md px-3 min-h-9 bg-tint-accent text-accent text-xs font-bold disabled:opacity-50">
                  {ja ? '復元' : 'Restore'}
                </button>
                <button onClick={() => {
                  if (window.confirm(ja ? 'この履歴を削除しますか？' : 'Delete this history entry?')) onDelete(h.id);
                }} aria-label={ja ? h.charName + 'の履歴を削除' : 'Delete history for ' + h.charName}
                  className="border border-linebright rounded-md min-h-9 px-2 text-muted hover:text-red-500 text-xs">{ja ? '削除' : 'Delete'}</button>
              </div>
            </article>
          ))}
        </div>
      </div>
    </Dialog>
  );
}
