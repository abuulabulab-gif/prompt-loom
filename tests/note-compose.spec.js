import { test, expect, openEditor } from './local-app.js';
import { assembleNote, noteStatus, fieldDictionary, mappedFields } from '../src/CharacterNote/noteBlocks.js';

const note = page => page.getByRole('button', { name: /キャラノート/ });
const build = page => page.getByRole('button', { name: '組み立てる', exact: true });
const apply = page => page.getByRole('button', { name: '反映して出力へ' });
const output = page => page.locator('.loom-output');

test('combines by destination, preserving weights, locks, disabled fields and existing text', () => {
  const face = { id: 'face', text: '1girl, (smile:1.1)', strength: '1.2' };
  const off = { id: 'body', text: '', enabled: false };
  const locked = { id: 'quality', text: 'best quality', locked: true };
  const blocks = [face, off, locked];
  const rows = [{block:'face', tags:'blue eyes, smile'}, {block:'face', tags:'(blue_eyes:1.3), black hair'},
    {block:'body', tags:'tall'}, {block:'quality', tags:'other'}, {block:'missing', tags:'other'}];
  expect(noteStatus(face, 'smile')).toBe('present');
  expect(noteStatus(off, 'tall')).toBe('off');
  expect(noteStatus(locked, 'other')).toBe('locked');
  expect(noteStatus(undefined, 'other')).toBe('missing');
  const next = assembleNote(blocks, rows);
  expect(next[0].text).toBe('1girl, (smile:1.1), (blue_eyes:1.3), (black hair:1.2)');
  expect(next[1]).toBe(off);
  expect(next[2]).toBe(locked);
  expect(assembleNote(next, rows)).toEqual(next);
  const lookup = fieldDictionary([{id: 'face', cats: [{ t: [
    {ja:'銀髪', en:'silver hair'}, {ja:'銀髪', en:'ash hair'}, {ja:'ロング', en:'long hair'}
  ]}]}]);
  expect(lookup('face', '銀髪、ロング、私的なメモ')).toBe('long hair');
  expect(lookup('body', 'ロング')).toBe('');
  const map = mappedFields([{label:'A', promptTags:'a', targetBlock:'feature'},
    {label:'B', promptTags:'b', targetBlock:'face'}, {label:'Ｂ', promptTags:'c', targetBlock:'face'}]);
  expect(map('Ａ')).toMatchObject({block:'outfit_detail', tags:'a'});
  expect(map('B')).toBeNull();
  expect(map('unknown')).toBeUndefined();
});

test('profile to output, cancel, review, apply, reload and switch character', async ({page}) => {
  await openEditor(page);
  await note(page).click();
  await page.getByLabel('髪色・ヘアスタイル', { exact: true }).fill('銀髪、ロング');
  await page.getByLabel('瞳の色・特徴', { exact: true }).fill('青い目');
  await page.getByLabel('メイン衣装（詳細）', { exact: true }).fill('コート');
  await page.getByLabel('性格', { exact: true }).fill('非公開のメモ');
  await build(page).click();
  await page.keyboard.press('Escape');
  await expect(build(page)).toBeFocused();
  await page.getByRole('button', { name:/エディタ$/ }).click();
  await expect(output(page)).not.toContainText('silver hair');
  await note(page).click();
  await build(page).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('checkbox')).toHaveCount(3);
  await dialog.getByText('全解除').click();
  await expect(apply(page)).toBeDisabled();
  await dialog.getByText('全選択').click();
  await dialog.getByRole('checkbox', {name:/メイン衣装/}).uncheck();
  const preview = 'masterpiece, best quality, 1girl, silver hair, long hair, blue eyes';
  await expect(dialog.locator('.note-preview p')).toHaveText(preview);
  await apply(page).click();
  await expect(output(page)).toContainText(preview);
  await expect(output(page)).not.toContainText(/coat|非公開のメモ/);
  await expect(page.getByRole('status').filter({hasText:'保存済み'})).toBeVisible();
  await page.reload();
  await expect(output(page)).toContainText(preview);
  await note(page).click();
  await build(page).click();
  await expect(dialog.getByRole('checkbox', {disabled: true})).toHaveCount(2);
  await apply(page).click();
  await expect(output(page)).toContainText(preview + ', coat');
  await page.getByRole('button', {name:/新キャラ/}).click();
  await expect(output(page)).not.toContainText('silver hair');
  await note(page).click();
  await expect(build(page)).toHaveCount(0);
});

test('grid to manual tag fields, explicit choice and weights override dictionary and persist', async ({page}) => {
  await openEditor(page);
  await note(page).click();
  await page.getByRole('button', {name:/一覧で編集/}).click();
  await page.getByLabel('髪色・ヘアスタイル',{exact:true}).fill('銀髪');
  await page.getByRole('button', { name:/タグ欄を開く/ }).click();
  const hair = page.getByLabel('髪色・ヘアスタイルのAIタグ');
  await expect(hair).toBeVisible();
  await expect(page.getByLabel('髪色・ヘアスタイルの入れ先')).toHaveValue('face');
  await expect(page.getByLabel('メイン衣装（詳細）の入れ先')).toHaveValue('outfit');
  await hair.fill('silver hair');
  await hair.clear();
  await expect(build(page)).toHaveCount(0);
  await hair.fill('(light blue hair:1.3)');
  await page.getByLabel('髪色・ヘアスタイルの入れ先').selectOption('attribute');
  await build(page).click();
  await expect(page.locator('.note-preview')).not.toContainText('silver hair');
  await apply(page).click();
  await expect(output(page)).toContainText('(light blue hair:1.3)');
  await note(page).click();
  await expect(page.getByLabel('髪色・ヘアスタイルの入れ先')).toHaveValue('attribute');
});

test('jump to a collapsed section, match the current character’s map and use the suggested destination', async ({page}) => {
  await page.setViewportSize({width:320,height:680});
  await openEditor(page);
  await note(page).click();
  await page.getByRole('button',{ name:/タグ対応表/ }).click();
  await page.getByRole('button',{ name:/行を追加/ }).click();
  await page.getByPlaceholder(/銀黒の長髪/).fill('銀髪');
  await page.getByPlaceholder('silver hair, long hair').fill('silver hair, bob cut');
  await page.getByRole('button',{name:'追加',exact:true}).click();
  await page.getByRole('button',{name:/設定シート/}).click();
  await page.getByRole('button',{name:/外見設定/}).click();
  const jump = page.getByLabel('項目へ移動');
  await jump.selectOption('appearance');
  const hair = page.getByLabel('髪色・ヘアスタイル',{exact:true});
  await expect(hair).toBeFocused();
  await expect(hair).toBeInViewport({ratio:1});
  await hair.fill('銀髪');
  await build(page).click();
  await expect(page.getByText('対応表一致')).toBeVisible();
  await expect(page.locator('.note-preview p')).toContainText('silver hair, bob cut');
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:/タグ欄を開く/}).click();
  await page.getByLabel('髪色・ヘアスタイルの入れ先').selectOption('attribute');
  await expect(page.getByLabel('髪色・ヘアスタイルのAIタグ')).toHaveValue('silver hair, bob cut');
  await build(page).click();
  await apply(page).click();
  await expect(output(page)).toContainText('silver hair, bob cut, 1girl');
});

test('opening notes after creating a character brings the sheet into view on a small screen', async ({page}) => {
  await page.setViewportSize({width:320,height:640});
  await openEditor(page);
  await page.getByRole('button', {name:/新キャラ/}).click();
  const details = page.getByRole('button',{name:/詳細$/});
  await expect(details).toHaveAttribute('aria-expanded','true');
  await note(page).click();
  await expect(details).toHaveAttribute('aria-expanded','false');
  await expect(page.getByLabel('項目へ移動')).toBeInViewport({ratio:1});
  await expect(page.getByLabel('種族・出自',{exact:true})).toBeInViewport({ratio:1});
  await details.click();
  await expect(details).toHaveAttribute('aria-expanded','true');
});

test('tag map can send only negative tags with no overflow or covered actions at 320px', async ({page}) => {
  await page.setViewportSize({width:320,height:640});
  await openEditor(page);
  await note(page).click();
  await page.getByRole('button',{ name:/タグ対応表/ }).click();
  await page.getByRole('button',{ name:/行を追加/ }).click();
  await page.getByPlaceholder(/銀黒の長髪/).fill('除外');
  await page.getByPlaceholder('silver hair, long hair').fill('blue ribbon');
  await page.getByRole('combobox').filter({has:page.locator('option[value="negative"]')}).selectOption('negative');
  await page.getByRole('button',{name:'追加',exact:true}).click();
  await build(page).click();
  for (const [width,height] of [[320,640],[568,320],[1440,900]]) {
    await page.setViewportSize({width,height});
    await expect(apply(page)).toBeInViewport({ratio:1});
    expect(await page.locator('.note-review-panel').evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight + 1)).toBe(true);
  }
  const preview = await page.locator('.note-preview p').innerText();
  await apply(page).click();
  await expect(output(page)).toContainText(preview);
  await expect(output(page)).toContainText('blue ribbon');
});

test('profile toolbar keeps even rows and offers selectable text when clipboard access is denied', async ({page}) => {
  await openEditor(page);
  await note(page).click();
  const tools = page.locator('.loom-profile-tools');
  for (const [width, columns] of [[320,2],[390,2],[520,3],[600,3],[759,3],[760,6],[1366,6],[1920,6]]) {
    await page.setViewportSize({width,height:760});
    const tabTops = await page.locator('.note-tabs button').evaluateAll(tabs => tabs.map(t => t.getBoundingClientRect().top));
    expect(new Set(tabTops).size, 'tabs at ' + width).toBe(1);
    const counts = await tools.evaluate(bar => {
      const rows = {};
      for (const child of bar.children) {
        const top = child.getBoundingClientRect().top;
        rows[top] = (rows[top] || 0) + 1;
        if (child.scrollWidth > child.clientWidth + 1) return ['overflow'];
      }
      return Object.values(rows);
    });
    expect(counts, String(width)).toEqual(Array(6/columns).fill(columns));
  }
  await page.setViewportSize({width:320,height:640});
  await page.getByLabel('髪色・ヘアスタイル',{exact:true}).fill('銀髪');
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', {
    configurable: true, value: { writeText: async () => { throw new DOMException('blocked', 'NotAllowedError'); } },
  }));
  for (const [action, expected] of [['テキストをコピー','髪色・ヘアスタイル: 銀髪'],['表をコピー','髪色・ヘアスタイル\t銀髪']]) {
    await page.getByRole('button', {name:action}).click();
    const dialog = page.getByRole('dialog', {name:'手動でコピー'});
    const content = dialog.getByRole('textbox');
    await expect(content).toBeFocused();
    expect(await content.evaluate(el => el.value.slice(el.selectionStart, el.selectionEnd))).toContain(expected);
    await page.keyboard.press('Escape');
  }
  await page.evaluate(() => { navigator.clipboard.writeText = async text => { window.copiedText = text; }; });
  await page.getByRole('button', {name:'表をコピー'}).click();
  expect(await page.evaluate(() => window.copiedText)).toContain('髪色・ヘアスタイル\t銀髪');
  await expect(page.getByRole('button',{name:/コピー済み/})).toBeVisible();
});
