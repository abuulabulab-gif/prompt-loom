import { test, expect } from '@playwright/test';

// A synthetic identity and Firestore module. No remote requests, real logins or Firebase writes.
async function startOffline(page, baseURL, empty = false) {
  const origin = new URL(baseURL).origin;
  await page.route('**/*', route => new URL(route.request().url()).origin === origin
    ? route.continue() : route.abort());
  await page.route(/\/src\/hooks\/useAuth\.js(\?|$)/, route => route.fulfill({
    contentType: 'application/javascript',
    body: "const user = {uid:'offline-test',displayName:'Test'}; export function useAuth() { return {user}; }",
  }));
  await page.route(/\/firebase_firestore\.js(\?|$)/, route => route.fulfill({
    contentType: 'application/javascript',
    body: `
      window.reads = 0; window.writes = [];
      export const getFirestore = () => ({});
      export const doc = () => 'fake';
      export const serverTimestamp = () => 1;
      export const setDoc = (_, value) => window.writes.push(value);
      export const deleteDoc = () => { throw Error('Unexpected delete'); };
      export async function getDocFromServer() {
        window.reads++;
        if (window.reads === 1) throw new Error('offline');
        return {exists: () => ${!empty}, data: () => ({
          characters: [{id:'remote', name:'Remote', blocks:[], lastModified:1}]
        })};
      }
    `,
  }));
  await page.clock.install();
  await page.goto('/');
  await page.getByRole('button', { name: /始める/ }).click();
  await expect.poll(() => page.evaluate(() => window.reads)).toBe(1);
  await expect(page.getByText('同期エラー', { exact: true }).first()).toBeVisible();
}

test('sync must read successfully before sending local changes, including on network recovery', async ({ page, baseURL }) => {
  await startOffline(page, baseURL);
  await page.locator('#block-artstyle textarea').first().fill('watercolor');
  await page.clock.fastForward(4000);
  expect(await page.evaluate(() => window.writes.length)).toBe(0);
  await expect(page.getByText('同期エラー', { exact: true }).first()).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new window.Event('online')));
  await expect(page.locator('[data-charid]')).toHaveCount(2);
  await page.clock.fastForward(4000);
  await expect.poll(() => page.evaluate(() => window.writes.length)).toBe(1);
  const chars = await page.evaluate(() => window.writes[0].characters);
  expect(chars.map(c => c.name)).toContain('Remote');
  expect(chars.find(c => c.id !== 'remote').blocks.find(b => b.id === 'artstyle').text).toBe('watercolor');
});

test('edits made during an outage also sync when the server has no saved state yet', async ({ page, baseURL }) => {
  await startOffline(page, baseURL, true);
  await page.locator('#block-artstyle textarea').first().fill('after outage');
  await page.clock.fastForward(4000);
  expect(await page.evaluate(() => window.writes)).toEqual([]);
  await page.evaluate(() => window.dispatchEvent(new window.Event('online')));
  await expect.poll(() => page.evaluate(() => window.reads)).toBe(2);
  await expect(page.getByText('同期エラー', { exact: true })).toHaveCount(0);
  await page.clock.fastForward(4000);
  const writes = await page.evaluate(() => window.writes);
  expect(writes).toHaveLength(1);
  expect(writes[0].characters[0].blocks.find(b => b.id === 'artstyle').text).toBe('after outage');
  await expect(page.getByText('同期済み ✓', { exact: true }).first()).toBeVisible();
});

test('an empty cloud stays empty after an unedited retry until the next local edit', async ({ page, baseURL }) => {
  await startOffline(page, baseURL, true);
  await page.evaluate(() => window.dispatchEvent(new window.Event('online')));
  await expect(page.getByText('クラウド同期 ON', { exact: true }).first()).toBeVisible();
  await page.clock.fastForward(4000);
  expect(await page.evaluate(() => window.writes)).toEqual([]);
  await page.locator('#block-artstyle textarea').first().fill('new sky');
  await page.clock.fastForward(4000);
  await expect.poll(() => page.evaluate(() => window.writes.length)).toBe(1);
  await expect(page.getByText('同期済み ✓', { exact: true }).first()).toBeVisible();
});
