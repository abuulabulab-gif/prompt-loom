// 2026-12-13 LOOM — catch unreachable controls, wrong-character output and lost navigation on local test data.
import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', route => new URL(route.request().url()).origin === new URL(baseURL).origin
    ? route.continue() : route.abort());
  await page.goto('/');
  const start = page.getByRole('button', { name: /始める/ });
  await expect(start).toBeInViewport({ ratio: 1 });
  await start.click();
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
