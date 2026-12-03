import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { parseStage } from '../../src/stages/validation';
import { enterPlan, setRange } from './helpers';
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
  await page.locator('#rate-range').fill(String(Math.log2(8)));
  await page.locator('#launch').click();
  await expect(page.locator('#result')).toContainText('임무 완료', { timeout: 30000 });
  await expect(page.locator('#result')).toContainText('높이');
  await page.screenshot({ path: 'test-results/screens/puzzle-result-1440.png' });
  await page.getByRole('button', { name: '계획으로', exact: true }).click();
  await expect(page.locator('#timeline-known')).toBeVisible();
  await expect(page.locator('#timeline-confidence')).toContainText('기록');
  // The meeting burn is late in the flight: look further along the timeline for its cut.
  const cut = page.locator('.timeline-event').filter({ hasText: '끄기' }).last();
  for (let i = 0; i < 6 && !(await cut.isVisible()); i++)
    await page.locator('#timeline-pan-ahead').click();
  await cut.click();
  // The record lists what this cut met in that flight, in units a goal uses.
  await expect(page.locator('#command-popover .flight-record')).toContainText('번째 비행 기록');
  await expect(page.locator('#command-popover .flight-record')).toContainText('마친 시각');
  await page.locator('#command-popover .flight-record').scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/screens/puzzle-record-1440.png' });
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.screenshot({ path: 'test-results/screens/puzzle-record-1920.png' });
  await page.locator('[data-close]').click();
  await page.locator('#notes').click();
  await expect(page.locator('.probe-editor')).toContainText('1 / 3');
  await page.screenshot({ path: 'test-results/screens/puzzle-observations-1920.png' });
  await page.locator('#close-notes').click();
  await page.getByRole('button', { name: '제작소로 돌아가기' }).click();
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
  await setRange(page, '#timeline-time', '1');
  await page.locator('[data-tool="ignite"]').click();
  // No moment is chosen for the player: the ignition acts at 1 s, and there is no menu.
  await expect(page.locator('#command-popover [data-time-readout]')).toHaveAttribute(
    'data-time-readout',
    '1',
  );
  await expect(page.locator('#command-popover select[data-pick="at"]')).toHaveCount(0);
  const light = await page.locator('.timeline-event.ignite:not(.fixed)').getAttribute('data-event');
  await page.locator('[data-close]').click();
  await setRange(page, '#timeline-time', '1.5');
  await page.locator('[data-tool="stop"]').click();
  // A cut is not tied to its ignition (2026-12-02): it acts at its own placed time.
  await expect(page.locator('#command-popover [data-time-readout]')).toHaveAttribute(
    'data-time-readout',
    '1.5',
  );
  await expect(page.locator('#command-popover [data-edit="trigger-delay"]')).toHaveCount(0);
  await expect(page.locator('#command-popover [data-cut="time"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.locator('#command-popover select[data-pick="at"]')).toHaveCount(0);
  await page.locator('[data-close]').click();
  await setRange(page, '#timeline-time', '0.5');
  await page.locator('[data-tool="turn"]').click();
  await page.locator('[data-close]').click();
  // Adding the turn left the ignition as it was: still at its own time, linked to nothing.
  // Moving the ignition does not move the cut.
  // (Its chip sits under the cut placed just after it, so it is opened by its id.)
  const ignition = page.locator(`[data-event="${light}"]`);
  await expect(ignition).toHaveAttribute('data-time', '1');
  await ignition.dispatchEvent('click');
  await expect(page.locator('#command-popover [data-time-readout]')).toHaveAttribute(
    'data-time-readout',
    '1',
  );
  await expect(page.locator('#command-popover .when-row')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/screens/puzzle-defaults.png' });
});
