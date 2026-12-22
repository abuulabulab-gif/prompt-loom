import { test, expect, openEditor } from './local-app.js';
import { CHANGELOG } from '../src/data/changelog.js';

for (const width of [320, 1366]) {
  test(`Settings links the running version to the same release in both languages at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 320 ? 700 : 850 });
    await openEditor(page);
    await page.getByTitle(/テーマ・言語/).click();
    const release = page.getByRole('button', { name: /更新履歴を開く|View release notes/ });
    const notes = page.getByRole('region', { name: /更新履歴|Release notes/ });
    for (const lang of ['ja', 'en']) {
      if (lang === 'en') {
        await page.getByTitle(/ダークテーマに切替/).click();
        await page.getByRole('button', { name: /日本語/ }).click();
      }
      await expect(release).toHaveText(CHANGELOG[0].v);
      await release.focus();
      await page.keyboard.press('Enter');
      await expect(notes.locator('strong')).toBeInViewport({ ratio: 1 });
      await expect(notes.locator('strong')).toHaveText(CHANGELOG[0].v);
      await expect(notes.locator('p')).toHaveText(CHANGELOG[0][lang]);
      const toggle = notes.locator('summary');
      if (lang === 'ja') await toggle.click();
      const rows = notes.locator('li');
      await expect(rows.locator('span:first-child')).toHaveText(CHANGELOG.slice(1).map(e => e.v));
      await expect(rows.locator('span:last-child')).toHaveText(CHANGELOG.slice(1).map(e => e[lang]));
      await rows.last().scrollIntoViewIfNeeded();
      await expect(rows.last()).toBeInViewport();
      expect(await notes.evaluate(section => {
        const bounds = section.getBoundingClientRect();
        return bounds.left >= 0 && bounds.right <= window.innerWidth &&
          section.scrollWidth <= section.clientWidth + 1 &&
          [...section.querySelectorAll('li span:first-child')].every(el => {
            const range = document.createRange();
            range.selectNodeContents(el);
            return range.getClientRects().length === 1;
          });
      })).toBe(true);
      await release.click();
      await expect(notes.locator('strong')).toBeInViewport({ ratio: 1 });
    }
  });
}
