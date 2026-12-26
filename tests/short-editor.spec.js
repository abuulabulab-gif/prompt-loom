import { test, expect, openEditor } from './local-app.js';

test('landscape editing remains reachable after resizing a tall output panel', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openEditor(page);
  const panel = page.locator('.loom-output');
  const handle = panel.getByTitle('ドラッグで高さ調整');
  const height = () => panel.evaluate(el => el.offsetHeight);
  async function drag(delta) {
    const box = await handle.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + 6);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + 6 + delta, { steps: 4 });
    await page.mouse.up();
  }
  await drag(-210);
  expect(await height()).toBeGreaterThan(400);
  const input = page.locator('#block-artstyle textarea').first();
  for (const [width, h] of [[640, 360], [568, 320]]) {
    await page.setViewportSize({ width, height: h });
    await expect.poll(height).toBeLessThanOrEqual(h / 2);
    await input.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await input.click({ timeout: 3000 });
    await input.fill('watercolor' + width);
    await expect(panel).toContainText('watercolor' + width);
    const field = await input.boundingBox();
    expect(field.y).toBeGreaterThanOrEqual(0);
    expect(field.y + field.height).toBeLessThanOrEqual((await panel.boundingBox()).y + 1);
  }
  const capped = await height();
  await drag(24);
  expect(await height()).toBe(capped - 24);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect.poll(height).toBe(capped - 24);
  await expect(page.locator('.loom-header')).toBeInViewport();
});
