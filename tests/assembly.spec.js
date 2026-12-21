import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', route => new URL(route.request().url()).origin === new URL(baseURL).origin
    ? route.continue() : route.abort());
  await page.goto('/');
  await page.getByRole('button', { name: /始める/ }).click();
});

const style = page => page.locator('#block-artstyle');
const snapshot = page => page.locator('.loom-output').getByTitle(/スナップショット/);
const newChar = page => page.getByRole('button', { name: /新キャラ/ }).click();

test('an unfinished group cannot be added after locking or carried over to another character', async ({ page }) => {
  const block = style(page);
  await block.getByTitle(/複数選択して/).click();
  for (const tag of ['水彩', '線画']) await block.getByRole('button', { name: new RegExp(tag) }).first().click();
  const commit = block.getByRole('button', { name: '括弧でまとめて追加' });
  await expect(commit).toBeEnabled();
  await block.getByTitle('編集をロック').click();
  await expect.soft(commit).toBeDisabled({ timeout: 800 });
  await newChar(page);
  await expect(commit).toHaveCount(0, { timeout: 1000 });
  await expect(style(page).locator('textarea').first()).toHaveValue('');
});

test('snapshots of the same prompt by two characters stay separate', async ({ page }) => {
  await snapshot(page).click();
  await newChar(page);
  await snapshot(page).click();
  await page.locator('.loom-history').click();
  await expect(page.getByRole('button', { name: '復元', exact: true })).toHaveCount(2, { timeout: 1000 });
});

test('custom block and pinned tag survive history, save and reload', async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  for (let step = 0; step < 2; step++) {
    await page.keyboard.press('Control+k');
    await page.getByText(/表示モード切替/).first().click();
  }
  await page.locator('.loom-tools > button').first().click();
  await page.getByRole('button', { name: /カスタムブロック/ }).click();
  const custom = page.locator('textarea[placeholder*="カスタム"]').first();
  await custom.fill('twilight sky');
  await style(page).getByTitle('watercolor', { exact: true }).first().click();
  const pin = style(page).getByLabel('水彩をピン留め').first();
  await pin.click();
  await snapshot(page).click();
  await custom.fill('changed');
  await page.locator('.loom-history').click();
  await page.getByRole('button', { name: '復元', exact: true }).first().click();
  await expect.poll(() => errors.length || 0, {timeout: 500}).toBe(0);
  await expect(custom).toHaveValue('twilight sky');
  await expect(pin).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('status').filter({ hasText: '保存済み' })).toBeVisible();
  await page.reload();
  await expect(custom).toHaveValue('twilight sky');
  await expect(pin).toHaveAttribute('aria-pressed', 'true');
  expect(errors).toEqual([]);
});

test('weighted source survives editing, search, grouping and output conversions', async ({ page }) => {
  const block = style(page);
  const input = block.locator('textarea').first();
  const output = page.locator('.loom-output');
  const source = 'Watercolor, (watercolor:1.2), lineart';
  await input.fill(source);
  await block.getByTitle('1.3', { exact: true }).click();
  await expect(output).toContainText('(watercolor:1.2), lineart');
  await expect(output).not.toContainText('Watercolor');
  await expect(block.locator('.loom-chip')).toHaveCount(2);
  await expect(block.getByText('2タグ', { exact: true })).toBeVisible();
  await expect(block.locator('.loom-chip').first()).toContainText('×1.2');
  await page.getByLabel('出力形式').selectOption('nai');
  await expect(output).toContainText('{watercolor:1.2}');
  await page.getByLabel('出力形式').selectOption('general');
  await expect(input).toHaveValue(source);
  await block.getByRole('button', { name: '水彩を外す' }).click();
  await expect(input).toHaveValue('lineart');
  const search = block.getByLabel('作風のタグを検索');
  await search.fill('watercolor');
  await search.press('Enter');
  await expect(input).toHaveValue('lineart, (watercolor:1.3)');
  await search.press('Escape');
  await expect(search).toHaveValue('');
  await block.getByTitle(/複数選択して/).click();
  await expect(block.getByTitle('watercolor', { exact: true }).first()).toBeDisabled();
  for (const name of ['sketch', 'pixel art']) await block.getByTitle(name, { exact: true }).first().click();
  await block.getByRole('button', { name: '括弧でまとめて追加' }).click();
  await expect(input).toHaveValue('lineart, (watercolor:1.3), (sketch, pixel art:1.3)');
  await block.getByRole('button', { name: /スケッチ$/, exact: false }).last().click();
  await expect(input).toHaveValue('lineart, (watercolor:1.3), (pixel art:1.3)');
  await expect(page.getByRole('status').filter({ hasText: '保存済み' })).toBeVisible();
  await page.reload();
  await expect(input).toHaveValue('lineart, (watercolor:1.3), (pixel art:1.3)');
});

test('both characters keep their copy drafts and cross-character restore can be cancelled', async ({ page }) => {
  const output = page.locator('.loom-output');
  const draft = output.locator('textarea');
  const edit = output.getByTitle('コピー前に手直し');
  await edit.click();
  await draft.fill('draft one');
  await snapshot(page).click();
  await newChar(page);
  await style(page).locator('textarea').first().fill('lineart');
  await edit.click();
  await draft.fill('draft two');
  await page.locator('[data-charid]').first().getByRole('button', { name: 'キャラ 1', exact: true }).press('Enter');
  await expect(draft).toHaveValue('draft one');
  await page.locator('[data-charid]').nth(1).getByRole('button', { name: 'キャラ 2', exact: true }).press('Space');
  await expect(draft).toHaveValue('draft two');
  await page.locator('.loom-history').click();
  const history = page.getByRole('dialog', { name: 'プロンプト履歴' });
  await expect(history).toContainText('別のキャラ');
  let confirmation;
  page.once('dialog', async dialog => { confirmation = dialog.message(); await dialog.dismiss(); });
  await history.getByRole('button', { name: '復元', exact: true }).click();
  expect(confirmation).toMatch(/キャラ 1.*キャラ 2/);
  await page.keyboard.press('Escape');
  await expect(page.locator('.loom-history')).toBeFocused();
  await expect(draft).toHaveValue('draft two');
  await expect(style(page).locator('textarea').first()).toHaveValue('lineart');
});

test('an old AI response cannot appear in a different character with identical source', async ({ page }) => {
  await page.evaluate(async () => {
    const { default: db } = await import('/src/storage.js');
    await db.kv.put({ key: 'apiConfig', value: { provider: 'openai', apiKey: 'local-test-only' } });
  });
  await expect(page.getByRole('status').filter({ hasText: '保存済み' })).toBeVisible();
  await page.reload();
  let reply, ready;
  const pending = new Promise(resolve => { ready = resolve; });
  const response = new Promise(resolve => { reply = resolve; });
  await page.route('https://api.openai.com/**', async route => {
    ready();
    await response;
    await route.fulfill({ json: { choices: [{ message: { content: 'OLD-RESPONSE' } }] } });
  });
  const output = page.locator('.loom-output');
  await output.getByRole('button', { name: /自然文/ }).click();
  await pending;
  await newChar(page);
  const done = page.waitForResponse('https://api.openai.com/**');
  reply();
  await done;
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(output).not.toContainText('OLD-RESPONSE');
  await expect(output.getByRole('button', { name: /自然文/ })).toBeVisible();
});
