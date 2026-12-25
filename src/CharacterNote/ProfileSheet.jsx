import { useState, useEffect, useMemo, useRef } from "react";
import { uid } from "../data/constants.js";
import Dialog from "../components/Dialog.jsx";
import ComposeNote from "./ComposeNote.jsx";
import { destinationId, noteBlocks, insertNoteTags, defaultBlock, fieldDictionary, mappedFields, noteStatus, noteReason } from "./noteBlocks.js";

// ── Section definitions ────────────────────────────────────────────────────
const SECTIONS = [
  {
    id: 'basic', icon: '📌', ja: '基本情報', en: 'Basic Info',
    fields: [
      { key: 'species',     ja: '種族・出自',         en: 'Species / Origin' },
      { key: 'gender',      ja: '性別',               en: 'Gender' },
      { key: 'personality', ja: '性格',               en: 'Personality' },
      { key: 'age_child',   ja: '外見年齢（子ども）',  en: 'Age appearance (child)' },
      { key: 'age_adult',   ja: '外見年齢（大人）',    en: 'Age appearance (adult)' },
      { key: 'birthday',    ja: '誕生日',             en: 'Birthday' },
      { key: 'pronoun',     ja: '一人称',             en: '1st-person pronoun' },
      { key: 'voice',       ja: '声のイメージ',        en: 'Voice type' },
      { key: 'origin',      ja: '国・出自のイメージ',  en: 'Country / Origin' },
    ],
  },
  {
    id: 'appearance', icon: '🎨', ja: '外見設定', en: 'Appearance',
    fields: [
      { key: 'hair',         ja: '髪色・ヘアスタイル',       en: 'Hair color & style' },
      { key: 'bangs',        ja: '前髪',                     en: 'Bangs' },
      { key: 'inner_color',  ja: 'インナーカラー',            en: 'Inner hair color' },
      { key: 'eyes',         ja: '瞳の色・特徴',              en: 'Eye color & features' },
      { key: 'eye_shape',    ja: '目の形・印象',              en: 'Eye shape / impression' },
      { key: 'eyebrow',      ja: '眉の形',                   en: 'Eyebrow shape' },
      { key: 'expression',   ja: '得意な表情',                en: 'Signature expression' },
      { key: 'skin',         ja: '肌の色・質感',              en: 'Skin tone & texture' },
      { key: 'nail',         ja: '爪の色',                   en: 'Nail color' },
      { key: 'ear',          ja: '耳の形',                   en: 'Ear shape' },
      { key: 'body',         ja: '体型・スタイル傾向',         en: 'Body type & style' },
      { key: 'height_child', ja: '身長（子ども）',            en: 'Height (child)' },
      { key: 'height_adult', ja: '身長（大人）',              en: 'Height (adult)' },
      { key: 'bust',         ja: 'バストサイズ',              en: 'Bust size' },
      { key: 'special',      ja: '身体的特徴・特殊パーツ',     en: 'Physical features' },
      { key: 'color_main',   ja: 'イメージカラー（メイン）',   en: 'Theme color (main)' },
      { key: 'color_sub',    ja: 'サブカラー',                en: 'Sub color' },
      { key: 'accessories',  ja: '装飾品・アクセサリー',       en: 'Accessories' },
      { key: 'posture',      ja: '歩き方・姿勢の特徴',         en: 'Walk & posture' },
      { key: 'other',        ja: 'その他外見メモ',            en: 'Other appearance notes' },
    ],
  },
  {
    id: 'outfit', icon: '👗', ja: '衣装・見た目', en: 'Outfits',
    fields: [
      { key: 'outfit_main',    ja: 'メイン衣装（詳細）',  en: 'Main outfit (details)', multi: true },
      { key: 'outfit_outdoor', ja: '外出衣装',            en: 'Outdoor outfit' },
      { key: 'outfit_casual',  ja: '部屋着',              en: 'Casual / home wear' },
      { key: 'outfit_sleep',   ja: 'パジャマ・寝具',      en: 'Sleepwear' },
    ],
  },
  {
    id: 'ai', icon: '🤖', ja: 'AI用メモ', en: 'AI Notes',
    fields: [
      { key: 'ai_tags',        ja: 'よく使うAIタグ',          en: 'Common AI tags', multi: true },
      { key: 'ai_visual',      ja: 'ビジュアル・構図の指針',   en: 'AI visual & composition hints', multi: true },
    ],
  },
  {
    id: 'speech', icon: '💬', ja: '話し方・感情', en: 'Speech & Emotions',
    fields: [
      { key: 'speech_style',  ja: '話し方の特徴・口調',         en: 'Speech style & tone' },
      { key: 'voice_change',  ja: '声のトーン変化（感情ごと）',  en: 'Voice tone by emotion' },
      { key: 'spoiled',       ja: '甘えるときの行動・セリフ',    en: 'When spoiled (behavior)', multi: true },
      { key: 'angry',         ja: '怒ったときのセリフ例',        en: 'Angry speech example' },
      { key: 'shy',           ja: '照れポイント・照れ方',        en: 'Blushing triggers' },
      { key: 'joy',           ja: '喜びの表現・セリフ',          en: 'Joy expression' },
      { key: 'sadness',       ja: '悲しみの表現',               en: 'Sadness expression' },
      { key: 'excited',       ja: '楽しさの表現',               en: 'Excitement expression' },
      { key: 'preferences',   ja: 'フェチ・嗜好',               en: 'Preferences & interests' },
    ],
  },
  {
    id: 'lifestyle', icon: '🏠', ja: '生活スタイル', en: 'Lifestyle',
    fields: [
      { key: 'daily_rhythm',   ja: '生活リズム',          en: 'Daily rhythm' },
      { key: 'daily_behavior', ja: '日常行動の特徴',       en: 'Daily behavior traits' },
      { key: 'social_style',   ja: '他者との関わり方',     en: 'Social style' },
      { key: 'morning',        ja: '起床時の様子',         en: 'Morning habits' },
      { key: 'night',          ja: '就寝時の特徴・寝相',   en: 'Sleep habits' },
    ],
  },
  {
    id: 'likes', icon: '❤️', ja: '好き・嫌い・趣味', en: 'Likes & Hobbies',
    fields: [
      { key: 'hobbies',        ja: '趣味',                en: 'Hobbies' },
      { key: 'dislikes',       ja: '苦手なもの・嫌いなもの', en: 'Dislikes' },
      { key: 'food',           ja: '食の好み',             en: 'Food preferences' },
      { key: 'entertainment',  ja: '好きな作品・エンタメ',  en: 'Favourite media & entertainment' },
    ],
  },
  {
    id: 'relations', icon: '🔗', ja: '関係性・持ち物', en: 'Relationships',
    fields: [
      { key: 'relationships',  ja: '他キャラとの関係性',       en: 'Relationships with others', multi: true },
      { key: 'belongings',     ja: '大切にしている物・持ち物',  en: 'Important belongings' },
      { key: 'personal_space', ja: '居場所・プライベート空間',  en: 'Personal space' },
    ],
  },
  {
    id: 'special', icon: '⚔️', ja: '特殊設定・能力', en: 'Special Abilities',
    fields: [
      { key: 'race_ability',   ja: '種族能力・属性',     en: 'Species ability / Attribute' },
      { key: 'combat',         ja: '戦闘スタイル',       en: 'Combat style' },
      { key: 'transform',      ja: '変身・解放形態',     en: 'Transformation / Awakening form', multi: true },
    ],
  },
  {
    id: 'memo', icon: '📝', ja: '背景・その他メモ', en: 'Background & Notes',
    fields: [
      { key: 'background',     ja: '設定・背景・世界観',  en: 'Background & lore', multi: true },
    ],
  },
];

const DEFAULT_OPEN = new Set(['basic', 'appearance', 'outfit', 'ai']);

// Fields where AI tag binding is visually meaningful for image generation
const VISUAL_TAG_FIELDS = new Set([
  'species', 'gender', 'age_child', 'age_adult', 'origin',
  'hair', 'bangs', 'inner_color', 'eyes', 'eye_shape', 'eyebrow', 'expression',
  'skin', 'nail', 'ear', 'body', 'height_child', 'height_adult', 'bust', 'special',
  'color_main', 'color_sub', 'accessories',
  'belongings',
  'race_ability', 'transform',
  'outfit_main', 'outfit_outdoor', 'outfit_casual', 'outfit_sleep',
]);

// ── TagRow ─────────────────────────────────────────────────────────────────
function TagRow({ ft, field, label, suggestion, color, blockOptions, blocks, lang, onChange, onInsert }) {
  const tags = ft?.tags || '';
  const source = tags || suggestion?.tags || '';
  const blockId = destinationId(ft?.block) || suggestion?.block || defaultBlock(field);
  const target = blocks.find(b => b.id === blockId);
  const blockOk = !!target;
  const reason = source.trim() && noteStatus(target, source);
  const canInsert = source.trim() && !reason;

  return (
    <div className="flex gap-2 items-center mb-[0.4375rem]">
      <span className="w-[8rem] flex-shrink-0 max-[599px]:hidden" />
      <div className="flex-1 flex gap-[0.3125rem] items-center min-w-0">
        <input
          aria-label={label + (lang === 'ja' ? 'のAIタグ' : ' tags')}
          value={tags}
          onChange={e => onChange({ block: blockId, tags: e.target.value })}
          placeholder={suggestion?.tags ? (lang === 'ja' ? 'AIタグ候補 ' : 'Suggested tags ') + suggestion.tags : (lang === 'ja' ? 'AIタグを入力' : 'Enter tags')}
          className="flex-1 min-w-0 min-h-8 max-[599px]:min-h-10 bg-surface border border-dashed rounded-[0.3125rem] text-xs px-[0.4375rem] py-[0.1875rem] font-mono text-prompt outline-none"
          style={{ borderColor: tags ? color + '55' : 'rgb(var(--dim))' }}
        />
        <select
          aria-label={label + (lang === 'ja' ? 'の入れ先' : ' destination')}
          value={blockId}
          onChange={e => onChange({ tags: source, block: e.target.value })}
          title={!blockOk ? (lang === 'ja' ? 'このブロックは存在しません' : 'Block not found') : undefined}
          className="min-h-8 max-[599px]:min-h-10 bg-bg border rounded text-xs px-1 py-[0.1875rem] font-mono text-muted outline-none cursor-pointer flex-shrink-0"
          style={{ borderColor: blockOk ? 'rgb(var(--dim))' : 'rgb(var(--c-warn, 234 179 8) / 0.6)', maxWidth: '88px' }}
        >
          {!blockOk && <option value={blockId} disabled>{lang === 'ja' ? '再選択' : 'Reselect'}</option>}
          {blockOptions.map(b => <option key={b.id} value={b.id}>{b.label}</option>)}
        </select>
        <button
          onClick={() => onInsert(blockId, source)}
          aria-label={label + ' · ' + (noteReason(reason, lang) || (lang === 'ja' ? 'タグを挿入' : 'Insert tags'))}
          disabled={!canInsert}
          title={
            reason        ? noteReason(reason, lang) :
            !blockOk      ? (lang === 'ja' ? 'ブロックが存在しません' : 'Block not found') :
            !source.trim()  ? (lang === 'ja' ? 'タグを入力してください' : 'Enter tags first') :
                             (lang === 'ja' ? 'ブロックに挿入（重複スキップ）' : 'Insert to block (skip duplicates)')
          }
          style={canInsert ? { borderColor: color + '60', color } : undefined}
          className="border border-dim rounded min-h-8 min-w-9 max-[599px]:min-h-10 max-[599px]:min-w-10 text-sm font-semibold px-1 bg-transparent flex-shrink-0 text-muted disabled:cursor-default"
        >
          {reason === 'present' ? '✓' : reason ? <span className="text-xs">{noteReason(reason, lang)}</span> : '→'}
        </button>
      </div>
    </div>
  );
}

// ── FieldRow ───────────────────────────────────────────────────────────────
function FieldRow({ label, value, onChange, color, multi }) {
  const base = "flex-1 min-w-0 bg-surface border border-line rounded-md text-[.8125rem] px-2.5 py-[.4rem] max-[599px]:min-h-10 font-sans text-fg outline-none";
  const onFocus = e => { e.target.style.borderColor = color + '80'; };
  const onBlur  = e => { e.target.style.borderColor = ''; };
  return (
    <div className="flex gap-2 mb-1.5 items-start">
      <span className="text-muted text-xs font-sans w-[8rem] max-[599px]:w-[6.875rem] flex-shrink-0 pt-2 leading-snug break-words">{label}</span>
      {multi ? (
        <textarea aria-label={label} value={value} onChange={e => onChange(e.target.value)} placeholder="—"
          className={`${base} resize-y min-h-12 leading-[1.65]`}
          onFocus={onFocus} onBlur={onBlur} />
      ) : (
        <input aria-label={label} value={value} onChange={e => onChange(e.target.value)} placeholder="—"
          className={base} onFocus={onFocus} onBlur={onBlur} />
      )}
    </div>
  );
}

// ── ProfileSheet ───────────────────────────────────────────────────────────
export default function ProfileSheet({ char, lang, onUpdate, previewOutput, onApply }) {
  const [openSecs, setOpenSecs] = useState(() => {
    try {
      const raw = localStorage.getItem(`loom_note_sections_${char.id}`);
      const parsed = raw ? JSON.parse(raw) : null;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    } catch {}
    const s = { _custom: true };
    SECTIONS.forEach(sec => { s[sec.id] = DEFAULT_OPEN.has(sec.id); });
    return s;
  });
  const [copyResult, setCopyResult] = useState(null);
  const copyRequest = useRef(0);
  const copied = copyResult?.type;
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopyResult(null), 1800);
    return () => clearTimeout(timer);
  }, [copied, copyResult]);

  const copySheet = async (type, lines) => {
    const request = ++copyRequest.current;
    const text = lines.join('\n');
    try {
      await navigator.clipboard.writeText(text);
      if (request === copyRequest.current) setCopyResult({ type });
    } catch {
      if (request === copyRequest.current) setCopyResult({ manual: text });
    }
  };
  // ★一覧モード（2026-08-06・ABUU「スプレッドシートやドキュメントみたいにサクッとまとめられるよう」）
  //   ＝全節・全項目をアコーディオン無しで1画面に並べ、Enterで次の欄へ飛ぶ書き込み特化ビュー
  const [view, setView] = useState(() => {
    try { return localStorage.getItem('loom_profile_view') === 'table' ? 'table' : 'form'; } catch {} return 'form';
  });
  const toggleView = () => {
    const next = view === 'table' ? 'form' : 'table';
    setView(next);
    try { localStorage.setItem('loom_profile_view', next); } catch {}
  };
  const gridNext = e => {
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    const all = [...document.querySelectorAll('[data-psgrid]')];
    const i = all.indexOf(e.target);
    if (all[i + 1]) all[i + 1].focus();
  };
  const [showTagFields, setShowTagFields] = useState(() => {
    try { return localStorage.getItem('loom_profile_tagfields') === 'true'; } catch {} return false;
  });

  // CharacterNoteのkeyでキャラ変更時に初期状態も読み直す。
  useEffect(() => {
    try { localStorage.setItem(`loom_note_sections_${char.id}`, JSON.stringify(openSecs)); } catch {}
  }, [char.id, openSecs]);

  const profile    = char.profile || {};
  const fieldTags  = profile.fieldTags || {};

  const blockOptions = useMemo(() => noteBlocks(char.blocks)
    .map(b => ({ id: b.id, label: lang === 'ja' ? b.ja : b.en })), [char.blocks, lang]);

  const fromMap = useMemo(() => mappedFields(char.tagMap), [char.tagMap]);
  const lookup = useMemo(() => fieldDictionary(char.blocks), [char.blocks]);

  // Backward-compat read: old top-level fields merged into sections
  const getSection = (id) => {
    const base = profile[id] || {};
    if (id === 'memo')      return { background: profile.background || '', ...base };
    if (id === 'relations') return { relationships: profile.relationships || '', ...base };
    return base;
  };

  const setField = (sectionId, key, val) => {
    onUpdate({ profile: { ...profile, [sectionId]: { ...(profile[sectionId] || {}), [key]: val } } });
  };

  // fieldTags stored as profile.fieldTags[`${sectionId}.${fieldKey}`] = { tags, block }
  const setFieldTag = (key, upd) => {
    const ft = profile.fieldTags || {};
    onUpdate({ profile: { ...profile, fieldTags: { ...ft, [key]: { ...(ft[key] || {}), ...upd } } } });
  };


  // Custom fields
  const customFields = profile.customFields || [];
  // A cleared tag field is intentional. Only infer tags for fields without a manual binding.
  const candidates = [];
  const offer = (id, label, field, value) => {
    const ft = fieldTags[id];
    const mapped = !ft ? fromMap(value) : undefined;
    if (mapped !== undefined) {
      if (mapped) candidates.push({ id, label, ...mapped });
      return;
    }
    const block = destinationId(ft?.block) || defaultBlock(field);
    const tags = ft ? ft.tags?.trim() : lookup(block, value);
    if (tags) candidates.push({ id, label, tags, block, suggested: !ft });
  };
  for (const sec of SECTIONS) for (const f of sec.fields) {
    const id = sec.id + '.' + f.key;
    if (VISUAL_TAG_FIELDS.has(f.key) || fieldTags[id]) {
      offer(id, lang === 'ja' ? f.ja : f.en, f.key, profile[sec.id]?.[f.key]);
    }
  }
  for (const f of customFields) {
    if (fieldTags['custom.' + f.id]) offer('custom.' + f.id, f.label, 'custom', f.value);
  }

  const addCustomField = () => {
    const label = window.prompt(lang === 'ja' ? '項目名を入力してください' : 'Enter field name');
    if (!label?.trim()) return;
    onUpdate({ profile: { ...profile, customFields: [...customFields, { id: uid(), label: label.trim(), value: '', multi: false }] } });
  };
  const updateCustomField = (id, key, val) => {
    onUpdate({ profile: { ...profile, customFields: customFields.map(f => f.id === id ? { ...f, [key]: val } : f) } });
  };
  const removeCustomField = (id) => {
    if (!window.confirm(lang === 'ja' ? 'この項目を削除しますか？' : 'Remove this field?')) return;
    onUpdate({ profile: { ...profile, customFields: customFields.filter(f => f.id !== id) } });
  };

  // ── TSV export ─────────────────────────────────────────────────────────
  const copyTSV = () => {
    const blockLabel = id => (blockOptions.find(o => o.id === id)?.label) ?? id;
    const esc = s => (s || '').trim().replace(/\t/g, ' ').replace(/\n+/g, ' ');
    const header = lang === 'ja'
      ? '設定項目\t設定内容\tAIプロンプトタグ\t対象ブロック'
      : 'Field\tValue\tAI Prompt Tags\tTarget Block';
    const lines = [header];
    for (const sec of SECTIONS) {
      const data = getSection(sec.id);
      for (const f of sec.fields) {
        const val  = esc(data[f.key]);
        const ft   = fieldTags[`${sec.id}.${f.key}`];
        const tags = esc(ft?.tags);
        const blk  = ft?.block ? blockLabel(ft.block) : '';
        if (val || tags) lines.push(`${lang === 'ja' ? f.ja : f.en}\t${val}\t${tags}\t${blk}`);
      }
    }
    for (const cf of customFields) {
      const val  = esc(cf.value);
      const ft   = fieldTags[`custom.${cf.id}`];
      const tags = esc(ft?.tags);
      const blk  = ft?.block ? blockLabel(ft.block) : '';
      if (val || tags) lines.push(`${esc(cf.label)}\t${val}\t${tags}\t${blk}`);
    }
    copySheet('tsv', lines);
  };

  // ── Editor → fieldTags import ──────────────────────────────────────────
  const importFromEditor = () => {
    const blocks = char.blocks || [];
    const ft = profile.fieldTags || {};
    const updated = { ...ft };
    let count = 0;
    for (const [key, val] of Object.entries(ft)) {
      if (!val?.block) continue;
      const blk = blocks.find(b => b.id === destinationId(val.block));
      if (!blk?.text?.trim()) continue;
      const newTags = blk.text.trim();
      if (val.tags === newTags) continue;
      updated[key] = { ...val, tags: newTags };
      count++;
    }
    if (count === 0) {
      alert(lang === 'ja'
        ? '取り込み対象が見つかりません。先にタグ欄でブロックを指定してください。'
        : 'No tag fields with block assignments. Set target blocks in tag rows first.');
      return;
    }
    if (window.confirm(lang === 'ja'
      ? `${count}件のタグ欄をエディタの現在のブロック内容で更新します。`
      : `Update ${count} tag field(s) from current editor blocks?`)) {
      onUpdate({ profile: { ...profile, fieldTags: updated } });
    }
  };

  // ── Text copy ──────────────────────────────────────────────────────────
  const copyProfile = () => {
    const lines = [`【${char.name}】`];
    for (const sec of SECTIONS) {
      const data = getSection(sec.id);
      const secLines = sec.fields
        .map(f => {
          const v = data[f.key];
          return v?.trim() ? `${lang === 'ja' ? f.ja : f.en}: ${v.replace(/\n+/g, ' ')}` : null;
        })
        .filter(Boolean);
      if (secLines.length) {
        lines.push('');
        lines.push(`▶ ${lang === 'ja' ? sec.ja : sec.en}`);
        lines.push(...secLines);
      }
    }
    const cf = customFields.filter(f => f.value?.trim());
    if (cf.length) {
      lines.push('');
      lines.push('▶ ' + (lang === 'ja' ? 'カスタム項目' : 'Custom Fields'));
      cf.forEach(f => lines.push(`${f.label}: ${f.value.replace(/\n+/g, ' ')}`));
    }
    copySheet('text', lines);
  };

  const jumpSection = id => {
    if (!id) return;
    if (view === 'form') setOpenSecs(prev => ({ ...prev, [id]: true }));
    requestAnimationFrame(() => {
      const section = document.getElementById('profile-' + id);
      section?.querySelector('input, textarea')?.focus({ preventScroll: true });
      section?.scrollIntoView({ block: 'start' });
    });
  };

  const toggleShowTag = () => {
    if (view === 'table') toggleView();
    const next = view === 'table' || !showTagFields;
    setShowTagFields(next);
    try { localStorage.setItem('loom_profile_tagfields', String(next)); } catch {}
  };

  const SecHeader = ({ sec }) => (
    <button
      onClick={() => setOpenSecs(prev => ({ ...prev, [sec.id]: !prev[sec.id] }))}
      className="w-full flex items-center gap-1.5 text-[.8125rem] font-bold font-sans mb-2 mt-4 cursor-pointer bg-transparent border-none p-0 text-left group"
    >
      <span style={{ color: char.color }}>{sec.icon} {lang === 'ja' ? sec.ja : sec.en}</span>
      <span className="flex-1 border-b border-line mx-1" />
      <span className="text-dim text-[0.625rem]">{openSecs[sec.id] ? '▲' : '▼'}</span>
    </button>
  );

  // タグの行は既定の欄でも自前の欄でも同じ姿＝ここ1ヶ所で作る。
  // ★前は同じ10行を2ヶ所に書いていた（2026-08-31 tools/check-dup.py が発見）＝
  //   渡す物を1つ増やす時に、**片方の欄だけ古いまま**になる。
  const tagRow = (ft, ftKey, field, label) => (
    <TagRow
      ft={ft}
      color={char.color}
      blockOptions={blockOptions}
      blocks={char.blocks}
      field={field} label={label} suggestion={!ft && candidates.find(c => c.id === ftKey)}
      lang={lang}
      onChange={upd => setFieldTag(ftKey, upd)}
      onInsert={(blockId, source) => insertNoteTags(char.blocks || [], blockId, source, onUpdate, lang)}
    />
  );

  return (
    <div className="loom-profile">
      {copyResult?.manual && <Dialog label={lang === 'ja' ? '手動でコピー' : 'Copy manually'} onClose={() => setCopyResult(null)}>
        <div className="w-full max-w-lg bg-surface p-4 rounded-xl max-h-full overflow-auto">
          <p role="alert" className="mb-3 text-sm">
            {lang === 'ja' ? '自動でコピーできませんでした。下の内容を選択してコピーしてください。' : 'Clipboard unavailable. Select and copy the text below.'}
          </p>
          <textarea readOnly value={copyResult.manual} data-initial-focus onFocus={e => e.target.select()}
            aria-label={lang === 'ja' ? 'コピーする内容' : 'Text to copy'}
            className="bg-bg w-full rounded-md border border-line p-2 font-mono text-xs h-36 max-h-[36dvh]" />
          <button className="note-secondary mt-2" onClick={() => setCopyResult(null)}>{lang === 'ja' ? '閉じる' : 'Close'}</button>
        </div>
      </Dialog>}
      {/* ── Toolbar ── */}
      <div className="loom-profile-tools grid gap-1.5 mb-3">
        <select value="" onChange={e => jumpSection(e.target.value)}
          aria-label={lang === 'ja' ? '項目へ移動' : 'Jump to section'}
          className="max-w-full w-28 text-xs text-fg px-2 rounded-md bg-surface border border-line cursor-pointer">
          <option value="" disabled>{lang === 'ja' ? '項目へ移動' : 'Jump to…'}</option>
          {SECTIONS.map(sec => <option key={sec.id} value={sec.id}>{lang === 'ja' ? sec.ja : sec.en}</option>)}
        </select>
        <button
          onClick={toggleShowTag}
          aria-pressed={showTagFields && view === 'form'}
          style={showTagFields && view === 'form'
            ? { background: char.color + '18', borderColor: char.color + '60', color: char.color }
            : undefined}
          className={`rounded-md px-[0.5625rem] py-1 text-[0.625rem] font-mono cursor-pointer border transition-all ${showTagFields && view === 'form' ? 'font-bold' : 'border-dim text-muted'}`}
          title={lang === 'ja' ? '全フィールドのAIタグ入力欄を表示/非表示' : 'Show / hide AI tag rows for all fields'}
        >
          {lang === 'ja' ? (showTagFields && view === 'form' ? 'タグ欄を閉じる' : 'タグ欄を開く') : (showTagFields && view === 'form' ? 'Hide tags' : 'Show tags')}
        </button>

        <button
          onClick={importFromEditor}
          className="border border-dim rounded-md px-[0.5625rem] py-1 text-[0.625rem] font-mono cursor-pointer bg-transparent text-muted"
          title={lang === 'ja' ? 'エディタの各ブロック内容でタグ欄を上書き（ブロック設定済み欄のみ）' : 'Overwrite tag rows from current editor blocks (only rows with a block set)'}
        >
          {lang === 'ja' ? 'エディタから取り込む' : 'Import from editor'}
        </button>

        <button
          onClick={toggleView}
          style={view === 'table'
            ? { background: char.color + '18', borderColor: char.color + '60', color: char.color }
            : undefined}
          className={`rounded-md px-[0.5625rem] py-1 text-[0.625rem] font-mono cursor-pointer border transition-all ${view === 'table' ? 'font-bold' : 'border-dim text-muted'}`}
          title={lang === 'ja'
            ? '全項目を1画面に並べて、Enterで次の欄へ進みながら一気に書き込む（タグ欄・項目管理はフォーム表示で）'
            : 'All fields on one screen — Enter jumps to the next field (tag rows live in form view)'}
        >
          {view === 'table'
            ? `⊞ ${lang === 'ja' ? '一覧で編集中' : 'Grid ON'}`
            : `⊞ ${lang === 'ja' ? '一覧で編集' : 'Grid'}`}
        </button>

        <button
          onClick={copyProfile}
          style={copied === 'text' ? { borderColor: char.color + '60', color: char.color } : undefined}
          className="border border-dim rounded-md px-[0.5625rem] py-1 text-[0.625rem] font-mono cursor-pointer bg-transparent text-muted"
        >
          {copied === 'text'
            ? `✓ ${lang === 'ja' ? 'コピー済み' : 'Copied!'}`
            : (lang === 'ja' ? 'テキストをコピー' : 'Copy text')}
        </button>

        <button
          onClick={copyTSV}
          style={copied === 'tsv' ? { borderColor: char.color + '60', color: char.color } : undefined}
          className="border border-dim rounded-md px-[0.5625rem] py-1 text-[0.625rem] font-mono cursor-pointer bg-transparent text-muted"
          title={lang === 'ja' ? 'Google Sheetsなどにそのままペーストできるタブ区切り形式でコピー' : 'Copy as TSV — paste directly into Google Sheets etc.'}
        >
          {copied === 'tsv'
            ? `✓ ${lang === 'ja' ? 'コピー済み' : 'Copied!'}`
            : (lang === 'ja' ? '表をコピー' : 'Copy table')}
        </button>
      </div>

      <p className="text-xs text-muted leading-relaxed mb-3">
        {lang === 'ja' ? '髪色に「銀髪、ロング」などを入力すると、タグ対応表や辞書の一致から候補が出ます。タグ欄への直接入力が優先です。'
                       : 'Try “silver hair, long hair” to see Tag Map or dictionary matches. Manual tags take priority.'}
      </p>
      {/* ── 一覧モード：全節・全項目を1画面に（Enterで次の欄へ） ── */}
      {view === 'table' && (
        <div>
          {SECTIONS.map(sec => {
            const data = getSection(sec.id);
            return (
              <div key={sec.id} id={'profile-' + sec.id}>
                <div className="text-[0.6875rem] font-bold font-mono mt-3 mb-1" style={{ color: char.color }}>
                  {sec.icon} {lang === 'ja' ? sec.ja : sec.en}
                </div>
                {sec.fields.map(f => (
                  <div key={f.key} className="flex gap-2 mb-[0.1875rem] items-start">
                    <span className="text-muted text-[0.625rem] font-mono w-[7.5rem] flex-shrink-0 pt-[0.3125rem] leading-tight break-keep">
                      {lang === 'ja' ? f.ja : f.en}
                    </span>
                    {f.multi ? (
                      <textarea
                        data-psgrid="1"
                        value={data[f.key] || ''}
                        aria-label={lang === 'ja' ? f.ja : f.en}
                        onChange={e => setField(sec.id, f.key, e.target.value)}
                        placeholder="—"
                        rows={2}
                        className="flex-1 min-w-0 bg-bg border border-line rounded-[0.3125rem] text-xs px-2 py-1 font-mono text-fg outline-none resize-y leading-[1.5]"
                        onFocus={e => { e.target.style.borderColor = char.color + '80'; }}
                        onBlur={e => { e.target.style.borderColor = ''; }}
                      />
                    ) : (
                      <input
                        data-psgrid="1"
                        value={data[f.key] || ''}
                        aria-label={lang === 'ja' ? f.ja : f.en}
                        onChange={e => setField(sec.id, f.key, e.target.value)}
                        placeholder="—"
                        className="flex-1 min-w-0 bg-bg border border-line rounded-[0.3125rem] text-xs px-2 py-1 font-mono text-fg outline-none"
                        onFocus={e => { e.target.style.borderColor = char.color + '80'; }}
                        onBlur={e => { e.target.style.borderColor = ''; }}
                        onKeyDown={gridNext}
                      />
                    )}
                  </div>
                ))}
              </div>
            );
          })}
          {customFields.length > 0 && (
            <div>
              <div className="text-[0.6875rem] font-bold font-mono mt-3 mb-1" style={{ color: char.color }}>
                ✏️ {lang === 'ja' ? 'カスタム項目' : 'Custom Fields'}
              </div>
              {customFields.map(f => (
                <div key={f.id} className="flex gap-2 mb-[0.1875rem] items-start">
                  <span className="text-muted text-[0.625rem] font-mono w-[7.5rem] flex-shrink-0 pt-[0.3125rem] leading-tight break-all">{f.label}</span>
                  <input
                    data-psgrid="1"
                    value={f.value}
                    onChange={e => updateCustomField(f.id, 'value', e.target.value)}
                    placeholder="—"
                    className="flex-1 min-w-0 bg-bg border border-line rounded-[0.3125rem] text-xs px-2 py-1 font-mono text-fg outline-none"
                    onFocus={e => { e.target.style.borderColor = char.color + '80'; }}
                    onBlur={e => { e.target.style.borderColor = ''; }}
                    onKeyDown={gridNext}
                  />
                </div>
              ))}
            </div>
          )}
          <div className="text-dim text-[0.625rem] font-mono mt-2">
            {lang === 'ja' ? '※ Enterで次の欄へ。AIタグ欄・項目の追加/削除はフォーム表示（もう一度ボタンを押す）で' : '※ Enter jumps to the next field. Tag rows & custom field management live in form view'}
          </div>
        </div>
      )}

      {/* ── Standard sections ── */}
      {view === 'form' && SECTIONS.map(sec => {
        const data = getSection(sec.id);
        return (
          <div key={sec.id} id={'profile-' + sec.id}>
            <SecHeader sec={sec} />
            {openSecs[sec.id] && sec.fields.map(f => {
              const ftKey   = `${sec.id}.${f.key}`;
              const ft      = fieldTags[ftKey];
              const showTag = (showTagFields && VISUAL_TAG_FIELDS.has(f.key)) || !!ft?.tags;
              return (
                <div key={f.key}>
                  <FieldRow
                    label={lang === 'ja' ? f.ja : f.en}
                    value={data[f.key] || ''}
                    onChange={v => setField(sec.id, f.key, v)}
                    color={char.color}
                    multi={f.multi}
                  />
                  {showTag && tagRow(ft, ftKey, f.key, lang === 'ja' ? f.ja : f.en)}
                </div>
              );
            })}
          </div>
        );
      })}

      {/* ── Custom fields ── */}
      {view === 'form' && (<>
      <button
        onClick={() => setOpenSecs(prev => ({ ...prev, _custom: !prev._custom }))}
        className="w-full flex items-center gap-1.5 text-[.8125rem] font-bold font-sans mb-2 mt-4 cursor-pointer bg-transparent border-none p-0 text-left group"
      >
        <span style={{ color: char.color }}>✏️ {lang === 'ja' ? 'カスタム項目' : 'Custom Fields'}</span>
        <span className="flex-1 border-b border-line mx-1" />
        <span className="text-dim text-[0.625rem]">{openSecs._custom ? '▲' : '▼'}</span>
      </button>
      {openSecs._custom && (
        <>
          {customFields.map(f => {
            const ftKey   = `custom.${f.id}`;
            const ft      = fieldTags[ftKey];
            const showTag = showTagFields || !!ft?.tags;
            return (
              <div key={f.id}>
                <div className="flex gap-2 mb-1.5 items-start">
                  <span className="text-muted text-xs font-mono w-[7.5rem] flex-shrink-0 leading-tight flex items-center gap-0.5">
                    <span className="break-all flex-1 leading-tight">{f.label}</span>
                    <button onClick={() => removeCustomField(f.id)}
                      aria-label={lang === 'ja' ? `「${f.label}」を削除` : `Delete ${f.label}`}
                      className="min-h-8 min-w-8 max-[599px]:min-h-10 max-[599px]:min-w-10 text-sm rounded text-muted hover:text-danger flex-shrink-0">✕</button>
                  </span>
                  {f.multi ? (
                    <textarea value={f.value} onChange={e => updateCustomField(f.id, 'value', e.target.value)} placeholder="—"
                      className="flex-1 min-w-0 bg-bg border border-line rounded-[0.3125rem] text-xs px-2 py-[0.3125rem] font-mono text-fg outline-none resize-y min-h-12 leading-[1.65]"
                      onFocus={e => e.target.style.borderColor = char.color + '80'} onBlur={e => e.target.style.borderColor = ''} />
                  ) : (
                    <input value={f.value} onChange={e => updateCustomField(f.id, 'value', e.target.value)} placeholder="—"
                      className="flex-1 min-w-0 min-h-8 max-[599px]:min-h-10 bg-bg border border-line rounded-[0.3125rem] text-xs px-2 py-[0.3125rem] font-mono text-fg outline-none"
                      onFocus={e => e.target.style.borderColor = char.color + '80'} onBlur={e => e.target.style.borderColor = ''} />
                  )}
                  <button
                    onClick={() => updateCustomField(f.id, 'multi', !f.multi)}
                    title={lang === 'ja' ? '1行 / 複数行を切替' : 'Toggle single / multi-line'}
                    className="min-h-8 min-w-8 max-[599px]:min-h-10 max-[599px]:min-w-10 text-xs bg-transparent border border-dim rounded px-1 text-muted flex-shrink-0 whitespace-nowrap">
                    {lang === 'ja' ? (f.multi ? '1行' : '複数行') : (f.multi ? 'Single' : 'Multi')}
                  </button>
                </div>
                {showTag && tagRow(ft, ftKey, "custom", f.label)}
              </div>
            );
          })}
          <button onClick={addCustomField}
            className="w-full rounded-[0.4375rem] py-[0.4375rem] text-[0.6875rem] font-mono cursor-pointer border border-dashed mt-1 flex items-center justify-center gap-[0.3125rem]"
            style={{ borderColor: 'rgb(var(--dim))', color: 'rgb(var(--muted))', background: 'transparent' }}>
            ＋ {lang === 'ja' ? '項目を追加' : 'Add custom field'}
          </button>
        </>
      )}
      </>)}
      <ComposeNote char={char} rows={candidates} lang={lang} previewOutput={previewOutput} onApply={onApply} />
    </div>
  );
}
