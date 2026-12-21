// 入力の表記と、タグの比較に使う名前を分ける。まとめたタグは入出力では一組、
// 検索・削除では一語ずつ扱う。エスケープした記号は名前の一部。
const close = { '(': ')', '{': '}', '[': ']' };
const number = /^-?(?:\d+\.?\d*|\.\d+)$/;
// :3、rating:safe など、コロン自体が名前の一部のタグもある。
const colonName = /^(?:[a-z][\w-]*:[a-z][\w-]*|:[a-z0-9])$/i;
const maxDepth = 32;

function scan(text, visit, onPair) {
  const stack = [];
  let start = 0, balanced = true;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\\') {
      if (++i === text.length) return false;
      continue;
    }
    if (close[ch]) {
      if (!stack.length) start = i;
      stack.push(close[ch]);
    } else if (')}]'.includes(ch)) {
      if (stack.pop() !== ch) { balanced = false; continue; }
      if (!stack.length) onPair?.(start, i);
    } else if (!stack.length) visit?.(ch, i);
  }
  return balanced && !stack.length;
}

export function splitTags(text) {
  if (!text) return [];
  if (!text.includes(',')) return text.trim() ? [text.trim()] : [];
  if (!/[\\()[\]{}]/.test(text)) return text.split(',').map(s => s.trim()).filter(Boolean);
  const result = [];
  let start = 0;
  scan(text, (ch, i) => {
    if (ch !== ',') return;
    result.push(text.slice(start, i).trim());
    start = i + 1;
  });
  result.push(text.slice(start).trim());
  return result.filter(Boolean);
}

// 一語（または一組）を丸ごと囲うものだけ。名前の末尾の括弧や
// [from:to:0.5]、{a|b}、閉じていない手入力は重みとみなさない。
function wrapper(raw) {
  const end = close[raw[0]];
  if (!end || raw.at(-1) !== end) return null;
  const inner = raw.slice(1, -1);
  let start = 0, colon = -1, special = false;
  const balanced = scan(inner, (ch, i) => {
    if (special) return;
    if (ch === '|') special = true;
    if (ch === ':') {
      if (end === ']' || (colon >= 0 && !colonName.test(inner.slice(start, i).trim()))) special = true;
      colon = i;
    }
    if (ch === ',') {
      if (colon >= 0 && !colonName.test(inner.slice(start, i).trim())) special = true;
      start = i + 1;
      colon = -1;
    }
  });
  if (!balanced || special) return null;
  if (colon >= 0 && colonName.test(inner.slice(start).trim())) colon = -1;
  if (colon >= 0 && (!inner.slice(start, colon).trim() || !number.test(inner.slice(colon + 1).trim()))) return null;
  const body = (colon < 0 ? inner : inner.slice(0, colon)).trim();
  return body ? { body, tail: colon < 0 ? '' : inner.slice(colon) } : null;
}

export function bareTag(seg) {
  let name = seg.trim();
  for (let i = 0; i < maxDepth; i++) {
    const wrap = wrapper(name);
    if (!wrap) break;
    name = wrap.body;
  }
  return name;
}

const normalize = name => /__|::|[<>|]/.test(name) ? name : name.toLowerCase().replace(/[\s_]+/g, ' ').trim();
export const tagKey = seg => normalize(bareTag(seg));

export function tagNames(text, depth = 0) {
  const names = [];
  for (const raw of splitTags(text)) {
    const name = bareTag(raw);
    if (depth < maxDepth && name !== raw && name.includes(',')) {
      for (const child of tagNames(name, depth + 1)) names.push(child);
    } else names.push(name);
  }
  return names;
}
export const tagKeys = text => tagNames(text).map(normalize);

// まとめの外側の重みを保ったまま、中の一語を選別する。
export function filterTags(text, keep, depth = 0) {
  let changed = false;
  const kept = splitTags(text).map(raw => {
    const wrap = depth < maxDepth && wrapper(raw);
    if (wrap) {
      const body = filterTags(wrap.body, keep, depth + 1);
      if (body === wrap.body) return raw;
      changed = true;
      return body ? raw[0] + body + wrap.tail + raw.at(-1) : '';
    }
    if (keep(normalize(raw))) return raw;
    changed = true;
    return '';
  });
  return changed ? kept.filter(Boolean).join(', ') : text;
}

export const countTags = text => tagNames(text).length;
export function hasTag(text, en) {
  if (!text) return false;
  const keys = tagKeys(text);
  const wanted = tagKeys(en);
  return wanted.length > 0 && wanted.every(key => keys.includes(key));
}

export function removeTag(text, en) {
  const unwanted = new Set(tagKeys(en));
  return filterTags(text, key => !unwanted.has(key));
}

// 同じ欄の単独タグは最初の位置に集約。明示の重みがあればそれを優先し、
// 明示同士は先の指定を残す。複数人物の区切りや複雑な構文は触らない。
export function dedupeTags(text) {
  if (!text.includes(',') || /\b(?:BREAK|AND)\b|[\r\n]/.test(text)) return text;
  const first = new Map(), kept = [];
  let changed = false;
  for (const raw of splitTags(text)) {
    const name = bareTag(raw);
    if ((!/^[\p{L}\p{N} _.'-]+$/u.test(name) && !colonName.test(name)) || name.includes('__')) {
      kept.push(raw);
      continue;
    }
    const key = normalize(name);
    if (!first.has(key)) {
      first.set(key, kept.length);
      kept.push(raw);
    } else {
      const index = first.get(key);
      if (name !== raw && !wrapper(kept[index])) kept[index] = raw;
      changed = true;
    }
  }
  return changed ? kept.join(', ') : text;
}

// 明示済みの強度はブロックの初期値より優先。まとめの途中に指定済みの語が
// あっても二重に包まず、その前後の未指定の語だけを順にまとめる。
const needsWeight = value => number.test(value) && Number(value) !== 1;
export function groupTags(tags, strength = '1.0') {
  const groups = [], plain = [];
  const flush = () => {
    if (!plain.length) return;
    const body = plain.join(', ');
    groups.push(needsWeight(strength) ? `(${body}:${strength})` : `(${body})`);
    plain.length = 0;
  };
  for (const raw of splitTags(dedupeTags(tags.join(', ')))) {
    if (wrapper(raw) || /[<>|]/.test(raw) || (raw.includes(':') && !colonName.test(raw)) || !scan(raw)) {
      flush();
      groups.push(raw);
    } else plain.push(raw);
  }
  flush();
  return groups.join(', ');
}

export function fmtTag(en, str = '1.0') {
  return needsWeight(str) ? groupTags([en], str) : en.trim();
}

export function appendTag(cur, en, str) {
  const existing = new Set(tagKeys(cur));
  const addition = filterTags(dedupeTags(en.trim()), key => !existing.has(key));
  if (!addition) return cur;
  const formatted = fmtTag(addition, str);
  const base = cur.trimEnd();
  const separated = base.endsWith(',') && scan(base.slice(0, -1));
  return base ? base + (separated ? ' ' : ', ') + formatted : formatted;
}
export const toggleTag = (text, en, str) => hasTag(text, en) ? removeTag(text, en) : appendTag(text, en, str);

function convertWeights(text, nai, depth = 0) {
  if (depth >= maxDepth || !text.includes(':')) return text;
  let result = '', offset = 0;
  scan(text, null, (start, end) => {
    const raw = text.slice(start, end + 1);
    const wrap = wrapper(raw);
    if (!wrap) return;
    const body = convertWeights(wrap.body, nai, depth + 1);
    result += text.slice(offset, start);
    if (wrap.tail && (!nai || raw[0] === '(')) {
      result += nai ? `{${body}${wrap.tail}}` : body;
    } else result += body === wrap.body ? raw : raw[0] + body + wrap.tail + raw.at(-1);
    offset = end + 1;
  });
  return result + text.slice(offset);
}
export const stripWeights = text => convertWeights(text, false);
export const toNaiWeights = text => convertWeights(text, true);
