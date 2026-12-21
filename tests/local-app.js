import { test as base, expect } from '@playwright/test';

// Keep the editor on the test server. Ignore only the network errors we cause.
export const test = base.extend({
  serviceWorkers: 'block',
  page: async ({ page, baseURL }, runTest) => {
    const origin = new URL(baseURL).origin;
    const blocked = new Set();
    const errors = [];
    await page.route('**/*', route => {
      const url = route.request().url();
      if (new URL(url).origin === origin) return route.continue();
      blocked.add(url);
      return route.abort();
    });
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {
      if (message.type() === 'error' && !blocked.has(message.location().url)) errors.push(message.text());
    });
    await runTest(page);
    expect(errors).toEqual([]);
  },
});

export { expect };

export async function openWelcome(page) {
  await page.goto('/');
  const dialog = page.getByRole('dialog', { name: /LOOMへようこそ/ });
  await expect(dialog).toBeVisible();
  return dialog;
}

export async function enterEditor(page, dialog) {
  await dialog.getByRole('button', { name: /始める/ }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.loom-output')).toContainText('masterpiece');
}

export async function openEditor(page) {
  await enterEditor(page, await openWelcome(page));
}

export async function openCharacterPanel(page, theme) {
  const dialog = await openWelcome(page);
  if (theme === 'dark') await dialog.getByRole('button', { name: /ダーク/ }).click();
  await enterEditor(page, dialog);
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  const button = page.getByTitle('キャラクター一覧', { exact: true });
  await button.click();
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  const row = page.getByRole('button', { name: /キャラ 1.*\d+t.*\d+\/\d+b/ });
  await expect(row).toBeInViewport({ ratio: 1 });
  await expect(row.getByTitle(/髪色未設定/)).toBeVisible();
  await expect(row.getByTitle('基本品質')).toBeVisible();
  return button;
}
