// 2026-12-19 LOOM — compare all three prompts without resizing the output dock.
import { useState } from 'react';
import Dialog from '../Dialog.jsx';
import { dedupeTags } from '../../data/constants.js';
import { getTagLabels, toNaturalEn, toNaturalJa } from '../../utils/naturalLanguage.js';

function Variation({ index, blocks, format, naturalLang, ja, active, choose, visible }) {
  const [natural, setNatural] = useState(false);
  const [result, setResult] = useState(null);
  const enabled = blocks.filter(b => b.enabled !== false && b.id !== 'negative')
    .map(b => ({ ...b, text: dedupeTags(b.text || '') }));
  const text = natural
    ? (naturalLang === 'ja' ? toNaturalJa(enabled) : toNaturalEn(enabled))
    : format(enabled.map(b => b.text?.trim()).filter(Boolean).join(', '));
  const summary = ['outfit', 'background', 'composition'].flatMap(id => {
    const b = enabled.find(block => block.id === id);
    return b?.text && !b.locked ? getTagLabels(b.text, b.cats).slice(0, 1).map(tag => ja ? tag.ja : tag.en) : [];
  }).slice(0, 2);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setResult({ text, ok: true });
    } catch {
      setResult({ text, ok: false });
    }
  };
  const name = (ja ? '案 ' : 'Option ') + (index + 1);
  return (
    <article aria-label={name}
      className={`${visible ? 'flex' : 'hidden min-[820px]:flex'} flex-col min-w-0 border rounded-xl p-3 gap-3 bg-surface ${active ? 'border-accent' : 'border-line'}`}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-accent text-sm font-bold">{name}</h3>
        <div className="flex rounded-lg bg-surfalt p-0.5">
          {[false, true].map(n => (
            <button key={String(n)} aria-pressed={natural === n}
              className="px-3 rounded-md text-muted text-[0.8125rem] aria-pressed:bg-surface aria-pressed:text-accent aria-pressed:shadow-sm aria-pressed:font-semibold"
              onClick={() => { setNatural(n); setResult(null); }}>
              {n ? (ja ? '自然文' : 'Prose') : (ja ? 'タグ' : 'Tags')}
            </button>
          ))}
        </div>
      </div>
      {summary.length > 0 && <h4 className="text-base font-bold [overflow-wrap:anywhere]">{summary.join(ja ? ' × ' : ' · ')}</h4>}
      <p key={text} tabIndex={0} className={`flex-1 min-h-[7rem] max-h-[clamp(7rem,100dvh-30rem,36dvh)] min-[820px]:max-h-[36dvh] overflow-auto rounded-lg bg-bg p-3 select-all [overflow-wrap:anywhere] text-sm leading-relaxed focus-visible:outline-accent ${natural ? 'text-good' : 'font-mono'}`}>{text}</p>
      {result?.text === text && !result.ok && <div role="alert" className="text-danger text-sm">
        {ja ? 'コピーできませんでした。本文を選んでコピーしてください。' : 'Copy failed. Select the text and copy it manually.'}
      </div>}
      <div className="mt-auto flex gap-2">
        <button className="border border-linebright text-muted rounded-lg px-3 hover:bg-surfalt" onClick={copy} disabled={!text}>
          {result?.text === text && result.ok ? (ja ? 'コピー済み' : 'Copied') : (ja ? 'コピー' : 'Copy')}
        </button>
        <button disabled={active} className="flex-1 font-semibold rounded-lg loom-roll disabled:bg-tint-accent disabled:text-accent"
          onClick={() => choose(index)}>
          {active ? (ja ? '編集中' : 'Editing') : (ja ? name + ' を適用' : 'Apply ' + name)}
        </button>
      </div>
    </article>
  );
}

export default function VariationDialog({ variations, choose, lang, naturalLang, format, charName }) {
  const { current, preview, close, generate } = variations;
  const [selected, setSelected] = useState(current.active ?? 0);
  const [generation, setGeneration] = useState(0);
  const ja = lang === 'ja';
  const title = ja ? '3案を比較' : 'Compare variations';
  return (
    <Dialog label={title} onClose={close}>
      <section className="w-full max-w-[70rem] bg-bg rounded-2xl shadow-2xl min-h-0 overflow-y-auto overscroll-contain text-sm [&_button]:min-h-10">
        <header className="sticky top-0 bg-surface px-4 py-3 border-b border-line flex gap-2 items-center">
          <h2 className="font-bold text-lg shrink-0">{title}</h2>
          <span className="text-muted truncate">{charName}</span>
          <button data-initial-focus className="ml-auto px-3 border border-line rounded-lg shrink-0 hover:bg-surfalt" onClick={close}>{ja ? '閉じる' : 'Close'}</button>
        </header>
        <div className="flex flex-wrap items-center gap-2 px-3 pt-3">
          <span className="text-muted mr-auto">{ja ? 'ロック中のタグはそのままです' : 'Locked tags stay unchanged.'}</span>
          {current.active !== null && <button className="px-3 border border-linebright bg-surface rounded-lg hover:bg-surfalt" onClick={() => choose(null)}>{ja ? '元に戻す' : 'Restore original'}</button>}
          <button className="px-3 border border-linebright bg-surface rounded-lg text-accent hover:bg-surfalt"
            onClick={() => { generate(); setGeneration(generation + 1); setSelected(0); }}>
            {ja ? '↻ 3案を作り直す' : '↻ Regenerate'}
          </button>
        </div>
        <div className="grid grid-cols-3 gap-2 px-3 pt-3 min-[820px]:hidden">
          {current.variants.map((_, i) => <button key={i} aria-pressed={i === selected} onClick={() => setSelected(i)}
            className="rounded-lg border border-line bg-surface aria-pressed:bg-tint-accent aria-pressed:border-accent aria-pressed:text-accent aria-pressed:font-semibold">
            {ja ? '案 ' : 'Option '}{i + 1}
          </button>)}
        </div>
        <div key={generation} className="grid min-[820px]:grid-cols-3 gap-3 p-3">
          {current.variants.map((_, i) => <Variation key={i} index={i} visible={selected === i} blocks={preview(i)}
            active={current.active === i} choose={choose} ja={ja} naturalLang={naturalLang} format={format} />)}
        </div>
      </section>
    </Dialog>
  );
}
