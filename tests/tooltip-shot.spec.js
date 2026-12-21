import { test, expect, openEditor } from './local-app.js';

test('highres help is centered on its tag and Escape dismisses it', async ({ page }, testInfo) => {
  await openEditor(page);
  const quality = page.locator('#block-quality');
  await quality.getByTitle('展開', { exact: true }).click();
  const tag = quality.getByRole('button', { name: '高解像度', exact: true });
  await tag.hover();
  const tip = page.getByRole('tooltip');
  await expect(tip).toContainText('highres');
  await expect(tip).toContainText('高解像度を指定');
  await expect(tip).toBeInViewport({ ratio: 1 });
  await expect(tag).toHaveAttribute('aria-describedby', await tip.getAttribute('id'));
  const anchor = await tag.boundingBox();
  const box = await tip.boundingBox();
  expect(Math.abs(box.x + box.width / 2 - anchor.x - anchor.width / 2)).toBeLessThan(2);
  expect(box.y + box.height <= anchor.y || box.y >= anchor.y + anchor.height).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('tooltip-center-test.png') });
  await page.keyboard.press('Escape');
  await expect(tip).toHaveCount(0);
  await expect(tag).toHaveAttribute('aria-pressed', 'false');
});
