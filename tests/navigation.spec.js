// 2026-12-13 LOOM — catch unreachable controls, wrong-character output and lost navigation on local test data.
import { Buffer } from 'node:buffer';
import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', route => new URL(route.request().url()).origin === new URL(baseURL).origin
    ? route.continue() : route.abort());
  await page.goto('/');
  const start = page.getByRole('button', { name: /始める/ });
  await expect(start).toBeInViewport({ ratio: 1 });
  await start.click();
});

test('random mode fits the character strip and preserves locked text on reload', async ({ page }) => {
  const switcher = page.getByRole('button', { name: /生成モードを切り替え/ });
  const roll = page.getByRole('button', { name: 'おまかせ', exact: true });
  const style = page.locator('#block-artstyle');
  await style.locator('textarea').first().fill('watercolor, close-up');
  await style.getByTitle('編集をロック').click();
  await page.setViewportSize({ width: 320, height: 700 });
  await page.getByRole('button', { name: /▼ 詳細/ }).click();
  await expect(switcher).toContainText('イラスト');
  await switcher.click();
  for (const width of [320, 360, 599, 600, 768, 1280]) {
    await page.setViewportSize({ width, height: 700 });
    await expect(switcher).toContainText('キャラ特化');
    await expect(roll).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    const [modeBox, rollBox] = await Promise.all([switcher.boundingBox(), roll.boundingBox()]);
    expect(modeBox.x + modeBox.width).toBeLessThan(rollBox.x);
    expect(rollBox.height).toBeGreaterThanOrEqual(32);
  }
  page.once('dialog', dialog => dialog.dismiss());
  await roll.click();
  const output = page.locator('.loom-output');
  await expect(output).not.toContainText('solo');
  page.once('dialog', dialog => dialog.accept());
  await roll.click();
  await expect(output).toContainText('solo');
  await expect(output).toContainText('watercolor');
  await expect(output).toContainText('close-up');
  await expect(output).not.toContainText('full body');
  await expect(page.getByRole('status').filter({ hasText: '保存済み' })).toBeVisible();
  await page.reload();
  await expect(switcher).toContainText('キャラ特化');
  await expect(output).toContainText('watercolor');
  await expect(output).toContainText('close-up');
  await expect(output).not.toContainText('full body');
  await expect(output).toContainText('solo');
});

test('three variations fit, keep locks, and restore only their own character', async ({ page }) => {
  const composition = page.locator('#block-composition');
  await composition.locator('textarea').first().fill('portrait');
  await composition.getByTitle('編集をロック').click();
  const open = page.getByTitle('バリエーションを3案比較');
  await page.locator('.loom-output').getByRole('button', { name: /ネガティブ/ }).click();
  await page.getByTitle('出力エリアを折りたたむ/展開').click();
  await open.click();
  const dialog = page.getByRole('dialog', { name: '3案を比較' });
  const apply = dialog.getByRole('button', { name: /案.*を適用/ });
  await expect(apply).toHaveCount(3);
  for (const button of await apply.all()) await expect(button).toBeInViewport({ ratio: 1 });
  await expect(dialog.getByRole('article').first()).toContainText('portrait');
  await apply.first().click();
  await expect(composition.locator('textarea').first()).toHaveValue('portrait');
  await expect(page.locator('.loom-output')).toContainText('portrait');
  const outfit = page.locator('#block-outfit textarea').first();
  await outfit.fill('edited coat');
  await open.click();
  await expect(dialog.getByRole('article').first()).toContainText('edited coat');
  await dialog.getByRole('button', { name: '元に戻す' }).click();
  await expect(outfit).toHaveValue('');
  await open.click();
  await apply.first().click();
  await expect(outfit).toHaveValue('edited coat');
  await page.getByRole('button', { name: /新キャラ/ }).click();
  await open.click();
  await expect(dialog).not.toContainText('edited coat');
  await expect(dialog.getByRole('button', { name: '元に戻す' })).toHaveCount(0);
});

test('variation copy follows the visible text and can retry on a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 600 });
  const open = page.getByTitle('バリエーションを3案比較');
  await expect(open).toBeInViewport({ ratio: 1 });
  await open.click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: '案 3', exact: true }).click();
  const card = dialog.getByRole('article');
  await card.getByRole('button', { name: '自然文' }).click();
  const preview = await card.locator('p').innerText();
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', {
    configurable: true, value: { writeText: async () => { throw new Error('denied'); } },
  }));
  const copy = card.getByRole('button', { name: 'コピー' });
  await expect(copy).toBeInViewport({ ratio: 1 });
  await copy.click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await page.evaluate(() => { navigator.clipboard.writeText = async text => { window.copiedText = text; }; });
  await copy.click();
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  expect(await page.evaluate(() => window.copiedText)).toBe(preview);
  await page.keyboard.press('Escape');
  await expect(open).toBeFocused();
});

test('search opens a block from notes and respects the lock', async ({ page }) => {
  for (const width of [320, 360, 599, 600, 768, 900, 1280]) {
    await page.setViewportSize({ width, height: 720 });
    await expect(page.locator('.loom-find')).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('button', { name: /キャラノート/ })).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
  await page.setViewportSize({ width: 320, height: 640 });
  await page.getByRole('button', { name: /キャラノート/ }).click();
  await page.getByRole('button', { name: /タグ対応表/ }).click();
  const find = page.locator('.loom-find');
  const dialog = page.getByRole('dialog');
  const tag = dialog.getByRole('button', { name: /青髪/ });
  await find.click();
  await dialog.getByRole('textbox').fill('青髪');
  await expect(dialog.getByRole('status')).toContainText(/^1件/);
  await tag.click();
  await expect(tag).toHaveAttribute('aria-pressed', 'true');
  await dialog.getByRole('button', { name: /顔・表情/ }).click();
  await expect(page.locator('#block-face textarea').first()).toHaveValue(/blue hair/);
  await expect(page.locator('.loom-output')).toContainText('blue hair');
  await page.locator('#block-face').getByTitle('編集をロック').click();
  await find.click();
  await dialog.getByRole('textbox').fill('blue_hair');
  await expect(tag).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(find).toBeFocused();
  await page.getByRole('button', { name: /キャラノート/ }).click();
  await expect(page.getByRole('button', { name: /タグ対応表/ })).toHaveAttribute('aria-pressed', 'true');
});

test('copy edits stay with their source and saved character selection survives reload', async ({ page }) => {
  const output = page.locator('.loom-output');
  const format = page.getByLabel('出力形式');
  await expect(format.locator('option')).toHaveCount(8);
  for (const type of ['mj', 'nai', 'sd', 'pixai', 'flux', 'anima', 'dalle', 'general']) {
    await format.selectOption(type);
    await expect(format).toHaveValue(type);
  }
  await output.getByTitle('コピー前に手直し').click();
  await output.locator('textarea').fill('draft-first');
  await output.getByRole('button', { name: /ネガティブ/ }).click();
  await expect(output.locator('textarea')).toHaveCount(0);
  await output.getByRole('button', { name: /ポジティブ/ }).click();
  await expect(output.locator('textarea')).toHaveValue('draft-first');
  await page.getByRole('button', { name: /新キャラ/ }).click();
  await expect(output.locator('textarea')).toHaveCount(0);
  await page.getByLabel('キャラ名').fill('Test B');
  const style = page.locator('#block-artstyle textarea').first();
  await style.fill('watercolor');
  await expect(page.getByRole('status').filter({ hasText: '保存済み' })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('キャラ名')).toHaveValue('Test B');
  await expect(output).toContainText('watercolor');
  await output.getByTitle(/スナップショット/).click();
  await style.fill('oil painting');
  await page.locator('.loom-history').click();
  await page.getByRole('button', { name: '復元', exact: true }).first().click();
  await expect(output).toContainText('watercolor');
});

test('shared Japanese text survives URL parsing and long links do not stop autosave', async ({ page }) => {
  await page.getByLabel('キャラ名').fill('Local test');
  await expect(page.getByRole('status').filter({ hasText: '保存済み' })).toBeVisible();
  const share = Buffer.from(JSON.stringify({ name: '風景🌅', blocks: [{ id: 'artstyle', text: '湖畔の夕暮れ' }] })).toString('base64');
  expect(share).toContain('+');
  const originalUrl = page.url();
  await page.goto(originalUrl + '?share=' + share);
  await expect(page.getByLabel('キャラ名')).toHaveValue('風景🌅');
  await expect(page.locator('.loom-output')).toContainText('湖畔の夕暮れ');
  // Vite rejects huge HTTP headers, so simulate an already loaded offline page.
  await page.addInitScript(() => {
    if (window.location.search === '?oversized') window.history.replaceState({}, '', '?share=' + 'a'.repeat(30001));
  });
  await page.goto(originalUrl + '?oversized');
  await expect(page.getByRole('alert').filter({ hasText: '共有' })).toBeVisible();
  await expect(page).toHaveURL(originalUrl);
  await page.getByLabel('キャラ名').fill('Still saving');
  await expect(page.getByRole('status').filter({ hasText: '保存済み' })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('キャラ名')).toHaveValue('Still saving');
});

test('template undo cannot overwrite a different character', async ({ page }) => {
  const style = page.locator('#block-artstyle textarea').first();
  await page.getByLabel('キャラ名').fill('First test');
  await style.fill('first watercolor');
  await style.blur();
  await page.keyboard.press('t');
  await page.getByText('アニメ標準', { exact: true }).first().click();
  await expect(style).toHaveValue(/cel shading/);
  const undo = page.getByRole('button', { name: '元に戻す', exact: true });
  await expect(undo).toBeVisible();
  await page.getByRole('button', { name: /新キャラ/ }).click();
  await style.fill('second sketch');
  if (await undo.isVisible()) await undo.click();
  await expect(style).toHaveValue('second sketch', { timeout: 800 });
  await expect(undo).toHaveCount(0);
  await expect(page.locator('#block-artstyle').getByTitle('テンプレート適用前に戻す')).toHaveCount(0);
  await page.getByText('First test', { exact: true }).first().click();
  await undo.click();
  await expect(style).toHaveValue('first watercolor');
});

test('copy failure is announced and retry uses the visible edits only', async ({ page }) => {
  const output = page.locator('.loom-output');
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: async () => { throw new window.DOMException('not allowed', 'NotAllowedError'); } },
  }));
  await output.getByTitle('コピー前に手直し').click();
  await output.locator('textarea').fill('first edit');
  await page.keyboard.press('Control+Enter');
  const error = page.getByRole('alert').filter({ hasText: 'コピーできませんでした' });
  await expect(error).toBeVisible({ timeout: 1200 });
  await expect(output.locator('textarea')).toHaveValue('first edit');
  await page.evaluate(() => { navigator.clipboard.writeText = async text => { window.copiedText = text; }; });
  await output.locator('textarea').fill('second edit');
  await output.getByRole('button', { name: /COPY/ }).click();
  await expect(output).toContainText('Copied!');
  expect(await page.evaluate(() => window.copiedText)).toBe('second edit');
  await expect(error).toHaveCount(0);
  await output.locator('textarea').fill('third edit');
  await expect(output).not.toContainText('Copied!', { timeout: 500 });
  expect(errors).toEqual([]);
});

test('wrong .loom file explains where to retry without changing the active character', async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const messages = [];
  page.on('dialog', async d => { messages.push(d.message()); await d.accept(); });
  const add = 'プリセットを追加読み込み', restore = 'バックアップから復元';
  const load = async (action, data) => {
    await page.getByTitle('キャラのバックアップ・復元').click();
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: new RegExp(action) }).click();
    await (await chooser).setFiles({
      name: 'backup.loom', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(data)),
    });
  };
  const failed = async (action, data, message) => {
    const index = messages.length;
    await load(action, data);
    await expect.poll(() => messages[index], { timeout: 2000 }).toContain(message);
  };
  const editor = page.locator('#block-artstyle textarea').first();
  await editor.fill('watercolor');
  const character = { name: '再開用', blocks: [] };
  const preset = { costumePresets: [{ name: '試験用衣装', text: 'blue jacket' }] };
  await failed(add, { version: 'loom-v4', character }, restore);
  await failed(restore, preset, add);
  await failed(add, { costumePresets: [null] }, '読み込みに失敗');
  await failed(restore, { character: { ...character, shotPresets: [{ text: 'wide', memo: {} }] } }, '読み込みに失敗');
  await failed(add, { shotPresets: [], costumePresets: [] }, '空');
  await failed(add, { shotPresets: 'x'.repeat(1_000_000) }, '最大1MB');
  await failed(restore, { character: { memo: 'x'.repeat(5_000_000) } }, '最大5MB');
  await expect(editor).toHaveValue('watercolor');
  await load(add, preset);
  const details = page.getByRole('button', { name: /キャラ詳細/ });
  await details.click();
  await expect(page.getByText('試験用衣装', { exact: true })).toBeVisible();
  await expect(editor).toHaveValue('watercolor');
  await expect(page.getByRole('status').filter({ hasText: '保存済み' })).toBeVisible();
  await page.reload();
  await details.click();
  await expect(page.getByText('試験用衣装', { exact: true })).toBeVisible();
  await expect(editor).toHaveValue('watercolor');
  await load(restore, { characters: [{ ...character, costumePresets: ['blue scarf'] }] });
  await expect(page.getByText('「再開用」を追加しました', { exact: false })).toBeVisible();
  await expect(page.getByText('blue scarf', { exact: true })).toBeVisible();
  await load(restore, { version: 'loom-v4', character: { ...character, name: '現行形式' } });
  await expect(page.getByText('「現行形式」を追加しました', { exact: false })).toBeVisible();
  await load(add, { shotPresets: ['wide shot'] });
  await expect(page.getByText('wide shot', { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});
