import { test, expect, openEditor, openWelcome } from './local-app.js';

test('app loads without errors', async ({ page }) => {
  await openEditor(page);
  await expect(page.locator('.loom-header').getByText('LOOM', { exact: true })).toBeVisible();
});

test('default theme is light', async ({ page }) => {
  const dialog = await openWelcome(page);
  await expect(dialog.getByRole('button', { name: /ライト/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

test('theme toggle switches between light and dark', async ({ page }) => {
  const dialog = await openWelcome(page);
  await dialog.getByRole('button', { name: /ダーク/ }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await dialog.getByRole('button', { name: /ライト/ }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

test('the quality block expands and collapses its own tags', async ({ page }) => {
  await openEditor(page);
  const quality = page.locator('#block-quality');
  const tag = quality.getByTitle('highres', { exact: true });
  await expect(tag).toBeHidden();
  await quality.getByTitle('展開', { exact: true }).click();
  await expect(tag).toBeVisible();
  await expect(quality.getByRole('button', { name: /標準.*1\.0/ })).toHaveAttribute('aria-pressed', 'true');
  await quality.getByTitle('折りたたむ', { exact: true }).click();
  await expect(tag).toBeHidden();
});

test('a tag updates both the edited block and the final output', async ({ page }) => {
  await openEditor(page);
  const quality = page.locator('#block-quality');
  await quality.getByTitle('展開', { exact: true }).click();
  const tag = quality.locator('button[title="highres"]');
  const output = page.locator('.loom-output');
  await expect(output).not.toContainText('highres');
  await tag.click();
  await expect(quality.locator('textarea')).toHaveValue(/highres/);
  await expect(output).toContainText('highres');
  await expect(tag).toHaveAttribute('aria-pressed', 'true');
  await tag.click();
  await expect(quality.locator('textarea')).not.toHaveValue(/highres/);
  await expect(output).not.toContainText('highres');
});
