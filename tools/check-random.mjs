// node tools/check-random.mjs — 同じ抽選列で2モード × ロック有無を比較する。
import assert from 'node:assert/strict';
import { BLOCKS_DEF, makeCustomBlock } from '../src/data/blocks.js';
import { bareTag, splitTags } from '../src/data/constants.js';
import { detectConflicts } from '../src/data/conflicts.js';
import { weaveRandomCharacter } from '../src/hooks/useRandomGen.js';

const fresh = locked => ({
  id: 'sim', name: 'sample',
  blocks: BLOCKS_DEF.map(b => ({
    ...b, text: '', strength: '1.0', enabled: true, collapsed: false, favTags: [], customTags: [],
    ...(locked && b.id === 'composition'
      ? { text: 'from above, (close-up:1.1), standing, blue hair', locked: true }
      : {}),
  })),
});
const positive = c => c.blocks.filter(b => b.enabled && b.id !== 'negative').map(b => b.text).join(', ');
const original = Math.random;
let seed = 12345678;
try {
  Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  for (const mode of ['illust', 'chardesign']) {
    for (const locked of [false, true]) {
      const source = fresh(locked);
      const composition = source.blocks.find(b => b.id === 'composition');
      let duplicates = 0, conflicts = 0;
      for (let i = 0; i < 500; i++) {
        const result = weaveRandomCharacter(source, mode);
        if (locked) assert.deepEqual(result.blocks.find(b => b.id === composition.id), composition);
        const text = positive(result);
        const tags = splitTags(text).map(tag => bareTag(tag).toLowerCase());
        if (new Set(tags).size !== tags.length) duplicates++;
        if (detectConflicts(text).some(r => r.level !== 'warn')) conflicts++;
      }
      console.log({ mode, locked, runs: 500, duplicates, conflicts });
      if (duplicates || conflicts) process.exitCode = 1;
    }
  }

  const custom = { ...makeCustomBlock(), text: '(blue hair:1.2), watercolor', collapsed: true };
  const user = fresh(false);
  user.blocks.push(custom);
  const neg = user.blocks.find(b => b.id === 'negative');
  neg.text = 'back view, extreme close-up, tattoo';
  seed = 77;
  const result = weaveRandomCharacter(user, 'illust');
  assert.deepEqual(result.blocks.at(-1), custom);
  assert.ok(result.blocks.find(b => b.id === 'negative').text.startsWith(neg.text));
  neg.text = '';
  seed = 77;
  assert.equal(positive(weaveRandomCharacter(user, 'illust')), positive(result));

  // キャラ特化の自動で入る固定語と、別欄の手入力が同じ・矛盾する場合。
  for (const locked of [false, true]) {
    for (const text of ['(standing:1.3), masterpiece', 'close-up, side view', 'white background, simple background']) {
      const c = fresh(false);
      const kept = locked ? c.blocks.find(b => b.id === 'attribute') : makeCustomBlock();
      if (!locked) c.blocks.push(kept);
      Object.assign(kept, { text, locked, enabled: true });
      const before = structuredClone(kept);
      const out = weaveRandomCharacter(c, 'chardesign');
      assert.deepEqual(out.blocks.find(b => b.id === kept.id), before);
      const tags = splitTags(positive(out)).map(tag => bareTag(tag).toLowerCase());
      assert.equal(tags.length, new Set(tags).size, text);
      assert.equal(detectConflicts(positive(out)).filter(r => r.level !== 'warn').length, 0, text);
      assert.ok(tags.includes('best quality'), '衝突しない自動の固定語は残す');
    }
  }
} finally {
  Math.random = original;
}
