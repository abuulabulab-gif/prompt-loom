// 2026-12-22 LOOM — キャラの切替・複製で未保存の入力が他人の記録に混ざる再発を防ぐ。
import { test, expect } from '@playwright/test';

const button = (page, name) => page.getByRole('button', { name, exact: typeof name === 'string' });
const character = (page, index) => page.locator('[data-charid]').nth(index);
const title = page => page.getByPlaceholder(/壁紙用/);
const logToggle = page => button(page, '▼');

test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', route => new URL(route.request().url()).origin === new URL(baseURL).origin
    ? route.continue() : route.abort());
  await page.goto('/');
  await button(page, /始める/).click();
  await button(page, /キャラノート/).click();
});

test('tag drafts survive A → B → A and switching tabs, add and cancel affect one owner', async ({ page }) => {
  await button(page, /タグ対応表/).click();
  const label = page.getByPlaceholder(/銀黒の長髪/);
  const prompt = page.getByPlaceholder('silver hair, long hair');
  const add = button(page, /行を追加/);
  await add.click();
  await label.fill('Aの髪');
  await prompt.fill('long hair');
  await page.getByRole('combobox').filter({ has: page.locator('option[value="body"]') }).selectOption('body');
  await page.getByPlaceholder('—', { exact: true }).fill('Aの備考');

  await button(page, /新キャラ/).click();
  await expect(label).toHaveCount(0);
  await add.click();
  await expect(label).toHaveValue('');
  await label.fill('Bの服');
  await character(page, 0).click();
  await expect(label).toHaveValue('Aの髪');
  await button(page, /プロンプトログ/).click();
  await button(page, /エディタ$/).click();
  await button(page, /キャラノート/).click();
  await button(page, /タグ対応表/).click();
  await expect(prompt).toHaveValue('long hair');
  await button(page, '追加').click();
  const row = page.getByRole('table').getByRole('row').last();
  await expect(row.getByRole('combobox')).toHaveValue('body');
  await expect(row.getByPlaceholder('—')).toHaveValue('Aの備考');
  await character(page, 1).click();
  await expect(label).toHaveValue('Bの服');
  await expect(row).toHaveCount(0);
  await button(page, /キャンセル/).click();
  await add.click();
  await expect(label).toHaveValue('');
  await character(page, 0).click();
  await expect(add).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: '保存済み' })).toBeVisible();
  await page.reload();
  await expect(row.getByRole('textbox').first()).toHaveValue('Aの髪');
  await character(page, 1).click();
  await expect(row).toHaveCount(0);
});

test('duplicated characters have independent edits even with the same prompt log ID', async ({ page }) => {
  await button(page, /プロンプトログ/).click();
  await button(page, /現在のプロンプトを記録/).click();
  await title(page).fill('元の記録');
  await button(page, '保存').click();
  await logToggle(page).click();
  await button(page, /✏️.*編集/).click();
  const memo = page.getByPlaceholder('メモ...', { exact: true });
  await memo.fill('元キャラの下書き');
  await character(page, 0).getByTitle('複製').click();
  await expect(memo).toHaveCount(0);
  await logToggle(page).click();
  await button(page, /✏️.*編集/).click();
  await expect(memo).toHaveValue('');
  await memo.fill('複製側の下書き');
  await character(page, 0).click();
  await expect(memo).toHaveValue('元キャラの下書き');
  await button(page, 'キャンセル').click();
  await character(page, 1).click();
  await expect(memo).toHaveValue('複製側の下書き');
  await button(page, '保存').click();
  await expect(page.getByRole('status').filter({ hasText: '保存済み' })).toBeVisible();
  await page.reload();
  await logToggle(page).click();
  await expect(page.getByText(/複製側の下書き/)).toBeVisible();
  await character(page, 0).click();
  await logToggle(page).click();
  await button(page, /✏️.*編集/).click();
  await expect(memo).toHaveValue('');
});

test('manual record follows its character through the command palette, including pending labels', async ({ page }) => {
  await button(page, /新キャラ/).click();
  await character(page, 0).click();
  await button(page, /プロンプトログ/).click();
  await button(page, /現在のプロンプトを記録/).click();
  await title(page).fill('Aの記録');
  const label = page.getByPlaceholder('ラベル追加...');
  await label.fill('未確定');
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'コマンド' });
  await palette.getByRole('textbox').fill('キャラ 2');
  await palette.getByText('キャラ 2', { exact: true }).click();
  await expect(character(page, 1)).toHaveAttribute('aria-current', 'true');
  await expect(title(page)).toHaveCount(0);
  await character(page, 0).click();
  await expect(title(page)).toHaveValue('Aの記録');
  await expect(label).toHaveValue('未確定');
  await button(page, 'キャンセル').click();
  await button(page, /現在のプロンプトを記録/).click();
  await expect(title(page)).toHaveValue('');
});

test('IME confirmation leaves the title, label and profile grid under user control', async ({ page }) => {
  await button(page, /プロンプトログ/).click();
  await button(page, /現在のプロンプトを記録/).click();
  await title(page).fill('変換中');
  await title(page).dispatchEvent('keydown', { key: 'Enter', isComposing: true });
  await expect(title(page)).toBeFocused();
  await title(page).dispatchEvent('keydown', { key: 'Escape', keyCode: 229 });
  await expect(title(page)).toHaveValue('変換中');
  const label = page.getByPlaceholder('ラベル追加...');
  await label.fill('衣装');
  await label.dispatchEvent('keydown', { key: 'Enter', keyCode: 229 });
  await expect(label).toHaveValue('衣装');
  await label.press('Enter');
  await expect(label).toHaveValue('');
  await title(page).press('Enter');
  await expect(page.getByText('変換中', { exact: true })).toBeVisible();
  await button(page, /設定シート/).click();
  await button(page, /一覧で編集/).click();
  const fields = page.locator('[data-psgrid]');
  await fields.first().fill('仮名');
  await fields.first().dispatchEvent('keydown', { key: 'Enter', isComposing: true });
  await expect(fields.first()).toBeFocused();
  await fields.first().press('Enter');
  await expect(fields.nth(1)).toBeFocused();
});

test('note insertions prefer the explicit weight when the same tag appears twice', async ({ page }) => {
  await button(page, /タグ対応表/).click();
  await button(page, /行を追加/).click();
  await page.getByPlaceholder(/銀黒の長髪/).fill('髪色');
  await page.getByPlaceholder('silver hair, long hair').fill('blue hair, (blue_hair:1.3)');
  await button(page, '追加').click();
  await button(page, /ブロックに追加/).click();

  await button(page, /設定シート/).click();
  await button(page, /タグ欄/).click();
  await page.getByPlaceholder(/AIタグ/).first().fill('red eyes, (red eyes:1.2)');
  await page.getByRole('combobox').filter({ has: page.locator('option[value="face"]') }).first().selectOption('face');
  await page.getByTitle(/ブロックに挿入/).first().click();
  await button(page, /エディタ$/).click();
  await expect(page.locator('#block-face textarea').first()).toHaveValue('1girl, (blue_hair:1.3), (red eyes:1.2)');
});

test.describe('touch and keyboard', () => {
  test.use({ hasTouch: true, viewport: { width: 320, height: 680 } });

  test('note actions stay visible without hover and support touch and keyboard', async ({ page }) => {
    await button(page, /タグ対応表/).tap();
    await button(page, /行を追加/).tap();
    await page.getByPlaceholder(/銀黒の長髪/).fill('髪色');
    await page.getByPlaceholder('silver hair, long hair').fill('blue hair');
    await button(page, '追加').tap();
    const pin = button(page, /ピン固定/);
    const remove = button(page, /行を削除/);
    for (const action of [pin, button(page, /ブロックに追加/), button(page, 'タグをコピー'), remove]) {
      await expect(action).toBeInViewport({ ratio: 1 });
      expect(await action.evaluate(el => el.checkVisibility({ opacityProperty: true }))).toBe(true);
      expect((await action.boundingBox()).height).toBeGreaterThanOrEqual(32);
    }
    await pin.tap();
    await expect(pin).toHaveAttribute('aria-pressed', 'true');
    await pin.press('Enter');
    await expect(pin).toHaveAttribute('aria-pressed', 'false');
    page.once('dialog', dialog => dialog.accept());
    await remove.tap();
    await expect(pin).toHaveCount(0);

    await button(page, /設定シート/).tap();
    page.once('dialog', dialog => dialog.accept('口癖'));
    await button(page, /項目を追加/).tap();
    const removeField = button(page, /口癖.*削除/);
    await removeField.scrollIntoViewIfNeeded();
    expect(await removeField.evaluate(el => el.checkVisibility({ opacityProperty: true }))).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    page.once('dialog', dialog => dialog.accept());
    await removeField.press('Enter');
    await expect(removeField).toHaveCount(0);
  });
});
