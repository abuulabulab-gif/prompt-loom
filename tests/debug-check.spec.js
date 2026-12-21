import { test, expect, openEditor } from './local-app.js';

test('quick tools, filtered makers and random outfit tags', async ({ page }, testInfo) => {
  await openEditor(page);
  const shot = file => page.screenshot({ path: testInfo.outputPath(file) });
  const tools = page.locator('.loom-tools');
  const menu = tools.getByTitle('テンプレート・カラー・キャラ共演');
  const face = page.locator('#block-face');
  const outfit = page.locator('#block-outfit');
  const output = page.locator('.loom-output');
  const maker = page.locator('div.fixed').filter({ hasText: '生成されるタグ' });
  const option = name => maker.getByRole('button', { name, exact: true });
  const dismiss = async () => {
    await page.keyboard.press('Escape');
    await expect(maker).toHaveCount(0);
  };
  await shot('dbg-01-initial.png');

  await menu.click();
  await tools.getByRole('button', { name: /カラーメーカー/ }).click();
  for (const label of ['髪全体', '前髪', '部分カラー', '爪', '背景カラー']) {
    await expect(option(label)).toBeVisible();
  }
  await shot('dbg-02-color-maker-full.png');
  await option('髪全体').click();
  await expect(option('グラデ')).toBeVisible();
  await expect(option('ツートン')).toBeVisible();
  await expect(option('マルチ')).toHaveCount(0);
  await shot('dbg-03-hair-types.png');
  await option('グラデ').click();
  await expect(maker.getByText(/カラー①/)).toBeVisible();
  await expect(maker.getByText(/カラー②/)).toBeVisible();
  const gradient = 'gradient hair, blue hair, red hair';
  await expect(maker.locator('code')).toHaveText(gradient);
  await shot('dbg-04-gradient-dual.png');
  await maker.getByRole('button', { name: /「髪全体」ブロックに追加/ }).click();
  await dismiss();
  await expect(face.locator('textarea')).toHaveValue(new RegExp(gradient));
  await expect(output).toContainText(gradient);

  await face.getByTitle('カラーメーカーで色を追加').click();
  await expect(option('瞳')).toBeVisible();
  await expect(option('爪')).toHaveCount(0);
  await expect(option('背景カラー')).toHaveCount(0);
  await shot('dbg-05-block-color-filtered.png');
  await dismiss();

  await face.getByTitle('特徴メーカーで特徴を追加').click();
  await expect(maker.getByText(/パーツ$/)).toBeVisible();
  await expect(option('眼鏡')).toHaveCount(0);
  await dismiss();
  await menu.click();
  await tools.getByRole('button', { name: /特徴メーカー/ }).click();
  await maker.getByRole('button', { name: /小物・アクセ/ }).click();
  await expect(maker.getByRole('button', { name: /^(眼鏡|サングラス)$/ })).toHaveText(['眼鏡', 'サングラス']);
  await option('眼鏡').click();
  await expect(option('ノーマル')).toBeVisible();
  await option('アンダーリム').click();
  await option('着用中').click();
  await expect(maker.locator('code')).toHaveText('under-rim glasses');
  await shot('dbg-06-feature-glasses.png');
  await maker.getByRole('button', { name: /「衣装」ブロックに追加/ }).click();
  await dismiss();
  await expect(outfit.locator('textarea')).toHaveValue('under-rim glasses');
  await expect(output).toContainText('under-rim glasses');

  const confirmed = page.waitForEvent('dialog').then(async dialog => {
    const message = dialog.message();
    await dialog.accept();
    return message;
  });
  await page.getByRole('button', { name: 'おまかせ', exact: true }).click();
  expect(await confirmed).toContain('おまかせ');
  const picked = page.getByText('抽選', { exact: true }).first();
  await expect(picked).toBeVisible();
  await picked.scrollIntoViewIfNeeded();
  await shot('dbg-07-random-dice.png');

  const style = outfit.getByRole('button', { name: /服装スタイル/ });
  await style.scrollIntoViewIfNeeded();
  await expect(style).toBeInViewport();
  await expect(outfit.getByRole('button', { name: /レッグウェア \(/ })).toBeVisible();
  await shot('dbg-08-outfit-block.png');
});
