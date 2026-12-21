import { test, expect, openWelcome, enterEditor } from './local-app.js';

test('desktop focus, output and responsive editor layouts', async ({ page }, testInfo) => {
  const shot = file => page.screenshot({ path: testInfo.outputPath(file) });
  const output = page.locator('.loom-output');
  const style = page.locator('#block-artstyle');
  const focus = style.getByTitle('集中編集', { exact: true });
  const checkLayout = async width => {
    await expect(page.getByRole('button', { name: /COPY/ })).toBeInViewport({ ratio: 1 });
    await expect(output).toContainText('masterpiece');
    await expect(style).toBeInViewport();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  };

  await page.setViewportSize({ width: 1920, height: 1080 });
  const dialog = await openWelcome(page);
  await expect(dialog.getByRole('button', { name: /始める/ })).toBeInViewport({ ratio: 1 });
  await shot('01-welcome-modal.png');
  await enterEditor(page, dialog);
  await checkLayout(1920);
  await shot('02-fhd-main.png');
  await page.evaluate(() => window.scrollTo(0, 350));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(350);
  await shot('03-fhd-blocks.png');
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(focus).toBeInViewport();
  await page.locator('.loom-header').screenshot({ path: testInfo.outputPath('04-fhd-header-area.png') });

  await focus.click();
  const heading = page.getByText(/集中編集モード/);
  await expect(heading).toBeInViewport();
  await shot('05-focus-mode-on.png');
  await style.getByTitle('集中モード解除').click();
  await expect(heading).toHaveCount(0);
  await expect(focus).toBeInViewport();
  await shot('06-focus-mode-off.png');
  await output.screenshot({ path: testInfo.outputPath('07-fhd-output-bar.png') });

  for (const [width, height, filename] of [
    [1280, 800, '08-1280-main.png'],
    [1024, 768, '09-1024-main.png'],
    [375, 812, '10-mobile-main.png'],
  ]) {
    await page.setViewportSize({ width, height });
    await page.reload();
    await expect(dialog).toHaveCount(0);
    await checkLayout(width);
    await shot(filename);
  }
  await page.evaluate(() => window.scrollTo(0, 300));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(300);
  await expect(output).toBeInViewport();
  await shot('11-mobile-blocks.png');
});
