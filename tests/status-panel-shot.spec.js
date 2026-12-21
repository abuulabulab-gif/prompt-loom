import { test, expect, openCharacterPanel } from './local-app.js';

test('character panel opens in dark mode and adds a character', async ({ page }, testInfo) => {
  const grid = await openCharacterPanel(page, 'dark');
  const add = page.getByRole('button', { name: /新キャラクターを追加/ });
  await expect(add).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: testInfo.outputPath('block-status-dark.png') });
  await add.click();
  await expect(grid).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByLabel('キャラ名')).toHaveValue('キャラ 2');
});
