import { mock } from 'node:test';
import { test, expect } from '@playwright/test';
import db, { loadState } from '../src/storage.js';

test('only a missing state row means first launch', async () => {
  let row;
  const get = mock.method(db.kv, 'get', async () => row);
  try {
    expect(await loadState()).toBeNull();
    const broken = [
      undefined, null, {}, { characters: [] }, { characters: [null] },
      { characters: [{ id: 'test', blocks: [null] }] },
      { characters: [{ id: 'test', blocks: [{ id: 'face', text: {} }] }] },
    ];
    for (const value of broken) {
      row = { key: 'state', value };
      await expect(loadState()).rejects.toThrow('Invalid LOOM save data');
    }
    // Legacy saves can have an empty blocks array and no activeCharId.
    row = { key: 'state', value: { characters: [{ id: 'test', blocks: [] }] } };
    expect(await loadState()).toEqual(row.value);
  } finally {
    get.mock.restore();
  }
});

test('a failed startup read leaves the saved character intact until retry', async ({ page, baseURL }) => {
  const origin = new URL(baseURL).origin;
  await page.route('**/*', route => new URL(route.request().url()).origin === origin
    ? route.continue() : route.abort());
  await page.clock.install();
  await page.goto('/');
  await page.getByRole('button', { name: /始める/ }).click();
  const name = page.getByLabel('キャラ名');
  const style = page.locator('#block-artstyle textarea').first();
  await name.fill('再読み込み試験');
  await style.fill('watercolor');
  await expect(page.getByRole('status').filter({ hasText: '保存済み' })).toBeVisible();

  // Break reads for one page load (including both StrictMode mount effects).
  // Keep writes functional so an accidental autosave would replace the test data.
  await page.addInitScript(() => {
    if (sessionStorage.getItem('loom-read-failed')) return;
    sessionStorage.setItem('loom-read-failed', '1');
    const store = window.IDBObjectStore.prototype;
    const { get, put } = store;
    store.get = function (key) {
      if (this.name === 'kv' && key === 'state') throw new window.DOMException('Test read failure', 'UnknownError');
      return get.call(this, key);
    };
    window.stateWrites = 0;
    store.put = function (row, ...args) {
      if (this.name === 'kv' && row.key === 'state') window.stateWrites++;
      return put.call(this, row, ...args);
    };
  });
  await page.reload();
  const alert = page.getByRole('alert').filter({ hasText: '保存データを読み込めませんでした' });
  await expect(alert).toBeVisible();
  await page.clock.fastForward(1200); // past the 800 ms autosave delay
  await page.evaluate(() => window.dispatchEvent(new window.PageTransitionEvent('pagehide')));
  await expect(alert).toBeVisible();
  expect(await page.evaluate(() => window.stateWrites)).toBe(0);
  await page.getByRole('button', { name: '再読み込み', exact: true }).click();
  await expect(name).toHaveValue('再読み込み試験');
  await expect(style).toHaveValue('watercolor');
  await expect(alert).toHaveCount(0);
});
