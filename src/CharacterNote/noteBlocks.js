import { appendTag, dedupeTags, splitTags } from '../data/constants.js';

// Use the same destinations and legacy name as the editor. Don't offer a deleted custom block.
export const destinationId = id => id === 'feature' ? 'outfit_detail' : id;

export function noteBlocks(blocks) {
  return (blocks || []).map(({ id, name, nameEn }) => ({
    id, ja: name || nameEn || id, en: nameEn || name || id,
  }));
}

export function defaultBlock(field) {
  if (field.startsWith('outfit_')) return 'outfit';
  if (['accessories', 'belongings'].includes(field)) return 'outfit_detail';
  if (['body', 'height_child', 'height_adult', 'bust', 'skin', 'nail', 'special'].includes(field)) return 'body';
  if (['hair', 'bangs', 'inner_color', 'eyes', 'eye_shape', 'eyebrow', 'ear', 'expression'].includes(field)) return 'face';
  return 'attribute';
}

const normalized = word => word.normalize('NFKC').trim().toLowerCase().replace(/_/g, ' ');

// A label with conflicting definitions cannot be inferred. It is still selectable in Tag Map.
export function mappedFields(rows = []) {
  const map = new Map();
  for (const row of rows || []) {
    if (!row?.label?.trim() || !row.promptTags?.trim()) continue;
    const key = normalized(row.label);
    const value = { block: destinationId(row.targetBlock), tags: row.promptTags.trim(), mapped: true };
    const old = map.get(key);
    map.set(key, old !== undefined && (old?.block !== value.block || old?.tags !== value.tags) ? null : value);
  }
  return name => typeof name === 'string' && name.trim() ? map.get(normalized(name)) : undefined;
}

// Only offer exact, unambiguous matches within the field's block. Never send free-form notes.
export function fieldDictionary(blocks) {
  const dict = new Map();
  for (const b of blocks) {
    const terms = new Map();
    for (const cat of b.cats || []) for (const {ja, en} of cat.t) {
      for (const label of [ja, en]) {
        if (!label || !en) continue;
        const key = normalized(label);
        terms.set(key, terms.has(key) && terms.get(key) !== en ? null : en);
      }
    }
    dict.set(b.id, terms);
  }
  return (id, value) => {
    const terms = dict.get(id);
    if (!terms || typeof value !== 'string') return '';
    const matches = value.split(/[,、，\n]/).map(word => terms.get(normalized(word))).filter(Boolean);
    return [...new Set(matches)].join(', ');
  };
}

function appendSource(target, source) {
  let text = target.text || '';
  for (const tag of splitTags(dedupeTags(source))) text = appendTag(text, tag, target.strength);
  return text;
}

export function noteStatus(target, source) {
  if (!target) return 'missing';
  if (target.locked) return 'locked';
  if (target.enabled === false) return 'off';
  return appendSource(target, source) === (target.text || '') ? 'present' : null;
}

const messages = {
  missing: ['入れ先を再選択', 'Choose a block'],
  locked: ['ロック中', 'Locked'],
  off: ['出力オフ', 'Disabled'],
  present: ['反映済み', 'Already added'],
};
export const noteReason = (status, lang) => messages[status]?.[lang === 'ja' ? 0 : 1];

// Merge additions once per block. A later explicit weight in this batch wins over a plain
// tag. The user's existing editor text, including weights and punctuation, stays intact.
export function assembleNote(blocks, rows) {
  const sources = new Map();
  for (const {block, tags} of rows) {
    if (!sources.has(block)) sources.set(block, []);
    sources.get(block).push(tags);
  }
  return blocks.map(b => {
    if (!sources.has(b.id) || b.locked || b.enabled === false) return b;
    const text = appendSource(b, sources.get(b.id).join(', '));
    return text === b.text ? b : { ...b, text };
  });
}

export function insertNoteTags(blocks, id, source, onUpdate, lang) {
  const block = destinationId(id);
  if (!source?.trim()) return false;
  const status = noteStatus(blocks.find(b => b.id === block), source);
  if (status) {
    window.alert(noteReason(status, lang));
    return false;
  }
  onUpdate({ blocks: assembleNote(blocks, [{block, tags: source}]) });
  return true;
}
