import { appendTag, dedupeTags, splitTags } from '../data/constants.js';

// Use the same destinations and legacy name as the editor. Don't offer a deleted custom block.
export const destinationId = id => id === 'feature' ? 'outfit_detail' : id;

export function noteBlocks(blocks) {
  return (blocks || []).map(({ id, name, nameEn }) => ({
    id, ja: name || nameEn || id, en: nameEn || name || id,
  }));
}

export function insertNoteTags(blocks, id, source, onUpdate, lang) {
  const target = blocks.find(b => b.id === destinationId(id));
  if (!target || !source?.trim()) return false;
  if (target.locked) {
    window.alert(lang === 'ja' ? 'エディタでブロックのロックを解除してください。' : 'Unlock this block in the editor first.');
    return false;
  }
  let text = target.text;
  for (const tag of splitTags(dedupeTags(source))) text = appendTag(text, tag, target.strength);
  if (text !== target.text) onUpdate({ blocks: blocks.map(b => b === target ? { ...b, text } : b) });
  return true;
}
