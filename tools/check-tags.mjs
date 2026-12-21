// node tools/check-tags.mjs — 保存データを使わず、入力から各形式への変換まで確認。
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  appendTag, bareTag, countTags, dedupeTags, fmtTag, groupTags, hasTag,
  removeTag, splitTags, stripWeights, tagKeys, toggleTag, toNaiWeights,
} from '../src/data/constants.js';
import { detectConflicts } from '../src/data/conflicts.js';
import { applyMakerTags, isTagActive, removeCoveringTags } from '../src/data/makerCover.js';
import { getTagLabels } from '../src/utils/naturalLanguage.js';
import { BLOCKS_DEF, makeCustomBlock } from '../src/data/blocks.js';
import { weaveRandomCharacter } from '../src/hooks/useRandomGen.js';

test('棚の全タグを強度指定で追加して、解除・重み除去で元に戻せる', () => {
  for (const { en } of BLOCKS_DEF.flatMap(b => b.cats.flatMap(c => c.t))) {
    const raw = appendTag('', en, '1.2');
    assert.equal(raw, `(${en}:1.2)`);
    assert.equal(appendTag(raw, en, '1.3'), raw);
    assert.equal(removeTag(raw, en), '');
    assert.equal(stripWeights(raw), en);
  }
});

test('対応表・設定シートで強度1.3の欄に同じ指定を2回挿入', () => {
  let text = '';
  for (let i = 0; i < 2; i++) {
    for (const tag of splitTags('(blue hair:1.2), smile')) {
      if (!hasTag(text, tag)) text = appendTag(text, tag, '1.3');
    }
    assert.equal(text, '(blue hair:1.2), (smile:1.3)');
  }
  assert.equal(appendTag(text, 'BLUE_hair', '0.8'), text);
  assert.equal(appendTag('blue hair', '(blue hair:1.2)', '1.3'), 'blue hair');
  assert.equal(fmtTag('smile', 1), 'smile');
});

test('表記ゆれは比較時だけ揃え、既存の指定を優先して同じボタンで解除', () => {
  for (const raw of ['(Blue_hair:1.2)', '{blue hair:0.8}', '( Blue  hair : .8 )', '((blue hair:1.2):1.3)', '{{blue hair}}', '[blue hair]']) {
    assert.equal(fmtTag(raw, '1.1'), raw);
    assert.equal(hasTag(raw, '(blue hair:1.1)'), true);
    assert.equal(appendTag(raw, 'blue hair', '1.2'), raw);
    assert.equal(toggleTag(raw, '{BLUE_HAIR:1.1}', '1.3'), '');
    assert.equal(removeTag(`smile, ${raw}`, 'BLUE_HAIR'), 'smile');
    assert.equal(hasTag(raw, 'hair'), false);
  }
});

test('まとめは入出力で維持し、検索と削除は内側の1語にも届く', () => {
  const group = '(blue hair, smile:1.2)';
  assert.deepEqual(splitTags(group + ', hat'), [group, 'hat']);
  assert.equal(countTags(group + ', hat'), 3);
  assert.deepEqual(tagKeys(group), ['blue hair', 'smile']);
  assert.equal(appendTag(group, 'smile', '1.3'), group);
  assert.equal(appendTag(group, group, '0.8'), group);
  assert.equal(appendTag('smile', group, '1.3'), 'smile, (blue hair:1.2)');
  assert.equal(removeTag(group, 'blue_hair'), '(smile:1.2)');
  assert.equal(removeTag(group, 'smile'), '(blue hair:1.2)');
  assert.equal(removeTag(group, group), '');
  assert.equal(removeTag('{sky, (sun, moon:1.2):1.3}', 'moon'), '{sky, (sun:1.2):1.3}');
  assert.deepEqual(tagKeys('(rating:safe, :3)'), ['rating:safe', ':3']);
  assert.equal(removeTag('(smile, :3:1.2)', 'smile'), '(:3:1.2)');
});

test('まとめの強度は未指定の部分だけに使う', () => {
  assert.equal(groupTags(['hat', 'smile'], '1.0'), '(hat, smile)');
  assert.equal(groupTags(['hat', 'smile'], '1.2'), '(hat, smile:1.2)');
  assert.equal(groupTags(['hat', '(smile:0.8)', 'sky', 'sun'], '1.3'), '(hat:1.3), (smile:0.8), (sky, sun:1.3)');
  assert.equal(appendTag('', '(hat:0.8), smile', '1.3'), '(hat:0.8), (smile:1.3)');
});

test('エスケープ・固有名・制御構文を削らない', () => {
  const literal = String.raw`name \(series\)`;
  for (const raw of [literal, 'name (series)', String.raw`\(smile:1.2\)`, '[sky:sea:0.5]', '{red|blue}', '<lora:my_model:1.2>', '(smile:1.x)', '(smile:1.2', '(:1.2)', '(smile:1.2:1.3)']) {
    assert.equal(bareTag(raw), raw);
    assert.equal(toNaiWeights(raw), raw);
    assert.equal(stripWeights(raw), raw);
  }
  assert.equal(stripWeights(`(${literal}:1.2)`), literal);
  assert.equal(removeTag(String.raw`a\,b, smile`, 'smile'), String.raw`a\,b`);
  assert.equal(appendTag(String.raw`hello\,`, 'smile'), String.raw`hello\,, smile`);
  assert.equal(hasTag(':), smile', 'smile'), true);
  assert.equal(hasTag('__hair__', 'hair'), false);
});

test('{}変換と重み除去は括弧内カンマ、既存の{}、文中の強度に対応', () => {
  const sd = '(blue hair, smile:1.2), {hat:0.8}, a (green:1.3) field';
  const nai = '{blue hair, smile:1.2}, {hat:0.8}, a {green:1.3} field';
  assert.equal(toNaiWeights(sd), nai);
  assert.equal(toNaiWeights(nai), nai);
  assert.equal(stripWeights(nai), 'blue hair, smile, hat, a green field');
  assert.equal(stripWeights('((smile:1.2):1.3)'), 'smile');
});

test('単独タグの出力は先頭位置・明示指定を優先し、区切りやまとまりは維持', () => {
  assert.equal(dedupeTags('blue hair, hat, (BLUE_hair:1.2), {blue hair:1.3}'), '(BLUE_hair:1.2), hat');
  assert.equal(dedupeTags('{blue hair:0.8}, blue hair'), '{blue hair:0.8}');
  for (const raw of ['blue hair, smile BREAK hat, blue hair', '(a, b:1.2), a', 'a,\nb, a', '<lora:x:1>, <lora:x:1>']) {
    assert.equal(dedupeTags(raw), raw);
  }
});

test('色の置換・競合・自然文もグループ内の語を照合', () => {
  const raw = '(Blue_hair, smile:1.2)';
  assert.equal(isTagActive(raw, 'hair'), true);
  assert.equal(removeCoveringTags(raw, 'hair'), '(smile:1.2)');
  assert.equal(applyMakerTags(raw, 'red hair'), '(smile:1.2), red hair');
  assert.ok(detectConflicts('{full_body, hat:1.2}, (close-up:1.3)').some(r => r.tags.includes('full body')));
  const cats = [{ t: [{ en: 'blue hair', ja: '青髪' }, { en: 'smile', ja: '笑顔' }] }];
  assert.deepEqual(getTagLabels(raw, cats).map(t => t.ja), ['青髪', '笑顔']);
});

test('おまかせは手入力のまとまりを維持し、固定語との重複・競合を防ぐ', () => {
  const fixed = { ...makeCustomBlock(), enabled: true, text: '{close-up, best_quality:1.2}' };
  const char = { blocks: [...BLOCKS_DEF.map(b => ({ ...b, text: '', strength: '1.0', enabled: true })), fixed] };
  const out = weaveRandomCharacter(char, 'chardesign');
  assert.deepEqual(out.blocks.at(-1), fixed);
  const keys = out.blocks.filter(b => b.enabled && b.id !== 'negative').flatMap(b => tagKeys(b.text));
  assert.equal(keys.filter(key => key === 'best quality').length, 1);
  assert.equal(keys.includes('full body'), false);
});
