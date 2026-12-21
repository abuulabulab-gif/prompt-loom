import { test, expect, openCharacterPanel } from './local-app.js';

test('character panel opens in light mode and closes with Escape', async ({ page }, testInfo) => {
  const grid = await openCharacterPanel(page, 'light');
  await page.screenshot({ path: testInfo.outputPath('block-status-light.png') });
  await page.keyboard.press('Escape');
  await expect(grid).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('button', { name: /新キャラクターを追加/ })).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('block-status-closed.png') });
});
