// LOOM persistence layer — IndexedDB via Dexie
// Single-row "save state" model for the whole app state.
// Thumbnails are in a separate table so large blobs don't bloat the main state row.

import Dexie from 'dexie';

const db = new Dexie('loom');
db.version(1).stores({
  kv: 'key',
  thumbs: 'id',
});

const STATE_KEY = 'state';

// 保存単位は全キャラで1行。壊れた行を空の初期状態として扱うと、次の自動保存で元の行を失う。
function checkState(state) {
  const chars = state?.characters;
  if (!Array.isArray(chars) || !chars.length || !chars.every(c =>
    typeof c?.id === 'string' && Array.isArray(c.blocks) &&
    c.blocks.every(b => typeof b?.id === 'string' && (b.text == null || typeof b.text === 'string'))
  )) {
    throw new Error('Invalid LOOM save data');
  }
}

export async function loadState() {
  const row = await db.kv.get(STATE_KEY);
  if (row === undefined) return null; // 初回起動だけ。取得エラーは呼び出し側で再試行を案内する。
  checkState(row?.value);
  return row.value;
}

export async function saveState(state) {
  try {
    checkState(state);
    await db.kv.put({ key: STATE_KEY, value: state });
    return true;
  } catch (e) {
    console.error('saveState failed', e);
    return false;
  }
}

export async function saveCharImages(id, images) {
  try {
    if (!images || images.length === 0) { await db.thumbs.delete(id); }
    else { await db.thumbs.put({ id, images }); }
    return true;
  } catch (e) { console.error('saveCharImages failed', e); return false; }
}
export async function loadCharImages(id) {
  try {
    const r = await db.thumbs.get(id);
    if (!r) return [];
    if (r.images) return r.images;    // new multi-image format
    if (r.dataUrl) return [r.dataUrl]; // backward compat: old single-thumb
    return [];
  } catch { return []; }
}
export async function deleteCharImages(id) {
  try { await db.thumbs.delete(id); } catch {}
}

export default db;
