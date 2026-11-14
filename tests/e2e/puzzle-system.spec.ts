import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { parseStage } from '../../src/stages/validation';
import { enterPlan } from './helpers';
const mission = parseStage(
  JSON.parse(readFileSync('data/stages/87a30e7d-7ffe-4c70-8d9a-258882d5e7cc.json', 'utf8')),
);
test('recorded planning and signed cut measurements fit both desktop sizes', async ({ page }) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(
    (s) => localStorage.setItem('orbit-editor-draft-v2', JSON.stringify(s)),
    { ...mission, referencePlans: [] },
  );
  await page.goto('/editor.html');
  await page.locator('#test-stage').click();
  await enterPlan(page, mission, mission.referencePlans[0]);
  await page.locator('#notes').click();
  await page.locator('[data-probe-add]').click();
  await page.locator('#close-notes').click();
  await page.screenshot({ path: 'test-results/screens/puzzle-plan-1440.png' });
  await page.locator('#rate').click();
  await page.locator('[data-rate="8"]').click();
  await page.locator('#launch').click();
  await expect(page.locator('#result')).toContainText('임무 완료', { timeout: 30000 });
  await expect(page.locator('#result')).toContainText('높이');
  await page.screenshot({ path: 'test-results/screens/puzzle-result-1440.png' });
  await page.getByRole('button', { name: '계획으로 돌아가기', exact: true }).click();
  await expect(page.locator('#timeline-known')).toBeVisible();
  await expect(page.locator('#timeline-confidence')).toContainText('기록');
  await page.locator('.timeline-event').filter({ hasText: '끄기' }).last().click();
  await expect(page.locator('#command-popover')).toContainText('연소 방향 상대속도');
  await expect(page.locator('#command-popover')).toContainText(/남음|지나침/);
  await page.getByText('연소 방향 상대속도', { exact: true }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/screens/puzzle-record-1440.png' });
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.screenshot({ path: 'test-results/screens/puzzle-record-1920.png' });
  await page.locator('[data-close]').click();
  await page.locator('#notes').click();
  await expect(page.locator('.probe-editor')).toContainText('1 / 3');
  await page.screenshot({ path: 'test-results/screens/puzzle-observations-1920.png' });
  await page.locator('#close-notes').click();
  await page.getByRole('button', { name: '제작소로 돌아가기' }).click();
  await page.getByText('설계 검사·공개 준비', { exact: true }).click();
  await page.getByText('성공 폭 · 입력 결합 점검', { exact: true }).click();
  // Mission 5 is a known margin debt (data/margin-debt.json): the review reports, never hides.
  await expect(page.locator('#audit')).toContainText(/5% (통과|미달)/, { timeout: 45000 });
  await page.screenshot({ path: 'test-results/screens/puzzle-author-review.png' });
  expect(errors).toEqual([]);
});

test('new reservations act at their placed time and never rewire others', async ({ page }) => {
  await page.addInitScript(
    (s) => localStorage.setItem('orbit-editor-draft-v2', JSON.stringify(s)),
    { ...mission, referencePlans: [] },
  );
  await page.goto('/editor.html');
  await page.locator('#test-stage').click();
  await page.locator('#timeline-time').fill('1');
  await page.locator('[data-tool="ignite"]').click();
  // No event condition is chosen for the player: the ignition acts at 1 s.
  await expect(page.locator('#command-popover select[data-pick="at"]')).toHaveValue('');
  const light = await page.locator('.timeline-event.ignite:not(.fixed)').getAttribute('data-event');
  await page.locator('[data-close]').click();
  await page.locator('#timeline-time').fill('1.5');
  await page.locator('[data-tool="stop"]').click();
  // A cut ends its ignition after a burn length: the pair is one burn.
  await expect(page.locator('#command-popover [data-edit="chain-ref"]')).toHaveValue(light!);
  await page.locator('[data-close]').click();
  await page.locator('#timeline-time').fill('0.5');
  await page.locator('[data-tool="turn"]').click();
  await page.locator('[data-close]').click();
  // Adding the turn left the ignition as it was: still at its own time, linked to nothing.
  // (Its chip sits under the cut placed just after it, so it is opened by its id.)
  const ignition = page.locator(`[data-event="${light}"]`);
  await expect(ignition).toHaveAttribute('data-time', '1');
  await ignition.dispatchEvent('click');
  await expect(page.locator('#command-popover select[data-pick="at"]')).toHaveValue('');
  await page.screenshot({ path: 'test-results/screens/puzzle-defaults.png' });
});
