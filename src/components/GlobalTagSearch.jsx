import { useState } from "react";
import Dialog from "./Dialog.jsx";
import { hasTag } from "../data/constants.js";

// ── Search utilities ──────────────────────────────────────────────────────────
// Katakana → Hiragana (for normalized comparison)
const toHira = str => str.replace(/[ァ-ヶ]/g, c =>
  String.fromCharCode(c.charCodeAt(0) - 0x60));

// Japanese keyword → expanded search terms
const JA_EXPAND = {
  '赤': ['red'], '青': ['blue'], '緑': ['green'], '黄': ['yellow'],
  '金': ['gold', 'golden', 'blonde'], '銀': ['silver'],
  '白': ['white'], '黒': ['black'], '茶': ['brown'],
  'ピンク': ['pink'], '紫': ['purple'], '橙': ['orange'],
  '水色': ['light blue', 'aqua'],
  '長': ['long'], '短': ['short'],
  '大': ['large', 'big', 'huge'], '小': ['small', 'tiny', 'petite'],
  '細': ['slim', 'slender', 'thin'], '太': ['thick', 'muscular', 'chubby'],
  '若': ['young', 'teenage'], '大人': ['adult', 'mature'],
  '笑': ['smile', 'grin', 'happy'], '怒': ['angry'],
  '悲': ['sad'], '泣': ['crying', 'tear'],
  '目': ['eyes', 'eye'], '髪': ['hair'],
  '肌': ['skin'], '耳': ['ears', 'ear'],
  '猫': ['cat', 'cat ears', 'cat tail', 'neko'],
  '狐': ['fox', 'fox ears', 'fox tail'],
  'うさぎ': ['bunny', 'rabbit', 'bunny ears'],
  '犬': ['dog', 'dog ears', 'dog tail'],
  '馬': ['horse', 'horse ears', 'horse tail'],
  '龍': ['dragon'], '天使': ['angel'], '悪魔': ['demon'],
  '魔法': ['magic', 'magic circle', 'aura'],
  '剣': ['sword'], '銃': ['gun'], '翼': ['wings'],
  '花': ['flower', 'floral', 'cherry'], '桜': ['cherry blossom'],
  '雪': ['snow', 'snowfall'], '雨': ['rain', 'rainy'],
  '夜': ['night'], '昼': ['day'], '夕': ['sunset'],
  '森': ['forest'], '海': ['ocean', 'beach'], '空': ['sky'],
  '学校': ['school', 'classroom', 'school uniform'],
  '制服': ['uniform', 'school uniform', 'sailor uniform'],
  'メイド': ['maid'], '巫女': ['shrine maiden'],
  'ビキニ': ['bikini'], '水着': ['swimsuit'],
  '和': ['kimono', 'yukata', 'japanese'],
};

function expandQuery(raw) {
  const q = raw.trim();
  const qHira = toHira(q).toLowerCase();
  const terms = new Set([q.toLowerCase(), qHira]);

  for (const [key, aliases] of Object.entries(JA_EXPAND)) {
    const keyHira = toHira(key).toLowerCase();
    // Match if query contains the key or key contains query (for partial kanji)
    if (qHira.includes(keyHira) || keyHira.includes(qHira) ||
        q.includes(key) || key.includes(q)) {
      aliases.forEach(a => terms.add(a.toLowerCase()));
    }
  }
  return [...terms];
}

const normalize = s => toHira(s.normalize('NFKC')).toLowerCase().replaceAll('_', ' ').trim();

function search(blocks, raw) {
  const query = normalize(raw);
  if (!query) return [];
  // 「青髪」がある時に「青」「髪」のどちらかだけを含む候補で埋めない。
  const terms = expandQuery(query).map(normalize);
  const direct = [], related = [];
  for (const block of blocks) {
    if (block.id === 'negative') continue;
    const seen = new Set();
    const tags = [
      ...block.cats.flatMap(cat => cat.t),
      ...(block.customTags || []).map(ct => ({ en: ct.text, ja: ct.label || ct.text, isCustom: true })),
    ];
    for (const tag of tags) {
      if (seen.has(tag.en)) continue;
      seen.add(tag.en);
      const names = [normalize(tag.en), normalize(tag.ja || tag.en)];
      if (names.some(n => n.includes(query))) {
        direct.push({ block, tag, exact: names.includes(query) });
      } else if (terms.some(t => names.some(n => n.includes(t)))) related.push({ block, tag });
    }
  }
  return direct.length ? direct.sort((a, b) => Number(b.exact) - Number(a.exact)) : related;
}

export default function GlobalTagSearch({ onClose, blocks, lang, onToggleTag, onJump, visibleBlocks }) {
  const [query, setQuery] = useState('');
  const results = search(blocks, query);
  const grouped = new Map();
  for (const { block, tag } of results) {
    if (!grouped.has(block)) grouped.set(block, []);
    grouped.get(block).push(tag);
  }
  const ja = lang === 'ja';
  const label = ja ? 'タグ検索' : 'Search tags';
  return (
    <Dialog label={label} onClose={onClose} className="loom-search">
      <section className="w-full max-w-[35rem] flex flex-col min-h-0 rounded-xl bg-surface shadow-2xl border border-line">
        <div className="flex items-center gap-2 p-3 border-b border-line">
          <span aria-hidden="true">🔍</span>
          <input data-initial-focus value={query} aria-label={label}
            onChange={e => setQuery(e.target.value)}
            placeholder={ja ? 'タグを検索（全ブロック横断）' : 'Search tags across blocks'}
            className="flex-1 min-w-0 text-base bg-transparent text-fg rounded px-1" />
          {query && <button onClick={() => setQuery('')} aria-label={ja ? '検索語を消す' : 'Clear search'}
            className="p-2 text-sm text-muted">✕</button>}
          <button onClick={onClose} className="px-3 py-2 text-xs text-accent font-bold bg-tint-accent rounded-lg">
            {ja ? '閉じる' : 'Close'}
          </button>
        </div>
        <div className="overflow-y-auto p-4 space-y-4" key={query}>
          {!query.trim() ? (
            <>
              <p className="text-sm text-muted">{ja ? '日本語・英語で検索できます。' : 'Search in English or Japanese.'}</p>
              <div className="flex flex-wrap gap-2">
                {(ja ? ['青髪', '笑顔', '青空'] : ['blue hair', 'smile', 'sky']).map(q => (
                  <button key={q} className="rounded-md bg-surfalt border border-line px-3 py-2 text-sm" onClick={() => setQuery(q)}>{q}</button>
                ))}
              </div>
            </>
          ) : results.length === 0 ? (
            <p role="status" className="text-sm text-muted">{ja ? '該当するタグがありません。短い言葉や英語で試してください。' : 'No tags found. Try a shorter term or a different language.'}</p>
          ) : Array.from(grouped, ([block, tags]) => {
            const visible = visibleBlocks.some(b => b.id === block.id);
            return (
              <div key={block.id}>
                <button onClick={() => onJump(block)} className="flex flex-wrap items-center gap-2 mb-2 text-sm font-bold text-fg text-left">
                  {block.icon} {ja ? block.name : block.nameEn}
                  <span className="text-accent text-xs">{visible ? (ja ? '開く' : 'Open') : (ja ? '再表示して開く' : 'Show and open')} →</span>
                </button>
                {block.locked && <p className="text-xs text-muted mb-2">{ja ? '🔒 ブロックでロックを解除すると変更できます。' : '🔒 Unlock this block to change tags.'}</p>}
                <div className="flex flex-wrap gap-1.5">
                  {tags.map(tag => {
                    const active = hasTag(block.text, tag.en);
                    return (
                      <button key={tag.en} onClick={() => onToggleTag(block.id, tag.en)}
                        title={ja ? tag.en : tag.ja} aria-pressed={active} disabled={block.locked}
                        className="rounded-md px-3 py-2 text-sm border bg-surfalt text-fg border-line aria-pressed:bg-tint-accent aria-pressed:text-accent aria-pressed:border-accent aria-pressed:font-bold disabled:cursor-not-allowed break-all">
                        {active && '✓ '}{ja ? tag.ja : tag.en}{tag.isCustom && ' ✎'}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
        {results.length > 0 && (
          <div role="status" className="px-4 py-3 text-xs text-muted border-t border-line">
            {ja ? `${results.length}件 · タグを押すと追加、もう一度押すと解除` : `${results.length} tags · Press to add, press again to remove`}
          </div>
        )}
      </section>
    </Dialog>
  );
}
