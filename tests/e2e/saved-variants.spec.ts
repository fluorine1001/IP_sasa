import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { parseStage } from '../../src/stages/validation';
import { execute } from '../../src/world/engine';

for (const width of [390, 1440]) {
  test(`기본 임무 변형의 원본·난이도 비교와 초안 보존 (${width}px)`, async ({ page }) => {
    test.setTimeout(180000);
    await page.setViewportSize({ width, height: 1000 });
    const writes: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/api/workshop/stages') && request.method() !== 'GET')
        writes.push(request.method());
    });
    await page.goto('/editor.html');
    await page.locator('#search-auto').uncheck();
    const before = await page.evaluate(() => localStorage.getItem('orbit-editor-draft-v2'));
    await page.getByRole('button', { name: '맵 자동 생성', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '맵 자동 생성', exact: true });
    await expect(dialog.getByRole('combobox', { name: '제작 방식', exact: true })).toHaveValue(
      'saved',
    );
    await expect(dialog.getByRole('combobox', { name: '기준 임무', exact: true })).toBeVisible();
    await expect(dialog.getByRole('combobox', { name: '임무 종류', exact: true })).toBeHidden();
    await dialog.getByLabel('생성할 때 새 번호 사용').uncheck();
    await dialog.getByLabel('생성 번호', { exact: true }).fill('7');
    await dialog.getByLabel('후보 개수').fill('6');
    await dialog.getByRole('button', { name: '후보 생성', exact: true }).click();
    await expect(dialog.locator('[data-generator-status]')).toContainText('후보 생성 완료', {
      timeout: 120000,
    });
    const cards = dialog.locator('[data-generator-candidate]');
    await expect(cards).toHaveCount(6);
    const ids = await cards
      .locator('[data-saved-basis]')
      .evaluateAll((elements) => elements.map((e) => e.getAttribute('data-saved-basis')));
    expect(new Set(ids).size).toBe(6);
    await expect(cards.first()).toContainText(/원본 \d+ → 변형 \d+점/);
    await expect(cards.first()).toContainText('유지 시간');
    expect(await dialog.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(2);
    await cards.first().scrollIntoViewIfNeeded();
    await page.screenshot({ path: `test-results/screens/saved-variants-${width}.png` });
    const pending = page.waitForEvent('download');
    await cards.first().getByRole('button', { name: 'JSON 내보내기', exact: true }).click();
    const download = await pending;
    const stage = parseStage(JSON.parse(await readFile((await download.path())!, 'utf8')));
    expect(ids).not.toContain(stage.id);
    expect(stage.published).toBe(false);
    expect(stage.description).toContain('기준 임무:');
    expect(execute(stage, stage.referencePlans[0]).status).toBe('won');
    await download.saveAs(`test-results/saved-variant-${width}.json`);
    expect(await page.evaluate(() => localStorage.getItem('orbit-editor-draft-v2'))).toBe(before);
    expect(writes).toEqual([]);
    await dialog
      .getByRole('combobox', { name: '제작 방식', exact: true })
      .selectOption('templates');
    await expect(dialog.getByRole('combobox', { name: '기준 임무', exact: true })).toBeHidden();
    await expect(dialog.getByRole('combobox', { name: '임무 종류', exact: true })).toBeVisible();
    await expect(
      dialog
        .getByRole('combobox', { name: '임무 종류', exact: true })
        .locator('option[value="free-return"]'),
    ).toHaveCount(1);
    await dialog.getByRole('combobox', { name: '제작 방식', exact: true }).selectOption('saved');
    await cards.first().getByRole('button', { name: '초안으로 열기', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(page.locator('[data-field="title"]')).toHaveValue(stage.title);
  });
}

test('배포 제작소의 원본 읽기를 중지하면 늦은 응답이 후보나 초안을 교체하지 않는다', async ({
  page,
}) => {
  test.skip(
    process.env.E2E_PRODUCTION !== '1',
    '검증 계획을 제거한 production 번들에서 검사합니다.',
  );
  let resume!: () => void;
  const gate = new Promise<void>((resolve) => (resume = resolve));
  await page.goto('/editor.html');
  await page.locator('#search-auto').uncheck();
  await page.route('**/api/workshop/stages', async (route) => {
    await gate;
    try {
      await route.continue();
    } catch {
      /* The reader was aborted. */
    }
  });
  const before = await page.evaluate(() => localStorage.getItem('orbit-editor-draft-v2'));
  await page.getByRole('button', { name: '맵 자동 생성', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '맵 자동 생성', exact: true });
  await dialog.getByRole('button', { name: '후보 생성', exact: true }).click();
  await expect(dialog.locator('[data-generator-status]')).toContainText('보관함에서 기본 임무');
  await dialog.getByRole('button', { name: '중지', exact: true }).click();
  await expect(dialog.locator('[data-generator-status]')).toContainText('생성을 중지했습니다');
  resume();
  await page.unroute('**/api/workshop/stages');
  await expect(dialog.locator('[data-generator-candidate]')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('orbit-editor-draft-v2'))).toBe(before);
});
