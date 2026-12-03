import { setRange } from './helpers';
import { test, expect } from '@playwright/test';

// A turn's direction is pointed at: the dial's "up" is the chosen frame (진행 …), and the
// arrow follows the pointer. The hidden slider and −/+ carry the same value.
test('회전 방향은 다이얼을 끌어 가리키고 −/+로 미세 조정한다', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.locator('#start').click();
  await // The first mission shows only its launch chip (plan v2): open '옆으로', which has
  // the turn, light and cut keys.
  await page.locator('[data-stage="e3a7c1d9-5b2f-4e8a-b6c4-9d0f2a7e1c35"]').click();
  const rail = (await page.locator('#timeline-track').boundingBox())!,
    button = (await page.locator('[data-tool="turn"]').boundingBox())!;
  await page.mouse.move(button.x + button.width / 2, button.y + button.height / 2);
  await page.mouse.down();
  await page.mouse.move(rail.x + rail.width / 3, rail.y + rail.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator('#command-popover')).toBeVisible();
  // A new turn turns from where the nose points now: 0° is the current facing.
  const dial = page.locator('#command-popover .dir-dial[data-dial-for="rotate"] svg');
  await expect(dial).toBeVisible();
  await expect(dial).toHaveAttribute('aria-valuenow', '0');
  // Point to the dial's left: a quarter turn counter-clockwise from the frame's direction.
  const box = (await dial.boundingBox())!;
  const scale = box.width / 168;
  const cx = box.x + (24 + 60) * scale,
    cy = box.y + (14 + 60) * scale;
  await page.mouse.move(cx, cy - 40 * scale);
  await page.mouse.down();
  await page.mouse.move(cx - 40 * scale, cy, { steps: 6 });
  await page.mouse.up();
  const tilt = page.locator('#command-popover input[data-edit="rotate"]');
  await expect(tilt).toHaveValue('90');
  await expect(page.locator('#command-popover .dial-linked output')).toHaveText('반시계 90°');
  await page.locator('#command-popover .dial-linked .nudge').first().click();
  // One fine step: half a degree.
  await expect(tilt).toHaveValue('89.5');
  await expect(page.locator('#command-popover .dial-linked output')).toHaveText('반시계 89.5°');
  expect(errors).toEqual([]);
});

// "When" is chosen by putting the chip on a flight moment: after one flight the timeline
// shows that flight's apsides; dropping an ignition on one ties it there.
test('칩은 놓은 시각에 놓이고, 가까운 비행 순간에는 카드에서 명시적으로 맞춘다', async ({
  page,
}) => {
  const { readFileSync } = await import('node:fs');
  const { parseStage } = await import('../../src/stages/validation');
  const { enterPlan } = await import('./helpers');
  const mission = parseStage(
    JSON.parse(readFileSync('data/stages/87a30e7d-7ffe-4c70-8d9a-258882d5e7cc.json', 'utf8')),
  );
  await page.addInitScript(
    (s) => localStorage.setItem('orbit-editor-draft-v2', JSON.stringify(s)),
    { ...mission, referencePlans: [] },
  );
  await page.goto('/editor.html');
  await page.locator('#test-stage').click();
  // The launch alone, straight away (no waiting for the satellite): up, and back down.
  const { launchHold: _hold, ...launch } = mission.referencePlans[0];
  await enterPlan(page, mission, { ...launch, engineCommands: [] });
  // Before any flight nothing is forecast: moments come from a flown record only.
  await expect(page.locator('.moment')).toHaveCount(0);
  await setRange(page, '#rate-range', String(Math.log2(4)));
  await page.locator('#launch').click();
  await expect(page.locator('#result')).toBeVisible({ timeout: 90000 });
  await page.getByRole('button', { name: '계획으로', exact: true }).click();
  const apo = page.locator('.moment.apoapsis').first();
  await expect(apo).toBeVisible();
  // Dropping a chip near the mark places it at that time: nothing is matched by itself.
  const mark = (await apo.boundingBox())!,
    tool = (await page.locator('[data-tool="ignite"]').boundingBox())!,
    rail = (await page.locator('#timeline-track').boundingBox())!;
  await page.mouse.move(tool.x + tool.width / 2, tool.y + tool.height / 2);
  await page.mouse.down();
  await page.mouse.move(mark.x + 3, rail.y + rail.height / 2, { steps: 10 });
  await page.mouse.up();
  await expect(page.locator('#command-popover [data-time-readout]')).toHaveCount(1);
  await expect(page.locator('#command-popover .when-row')).toHaveCount(0);
  // Matching is the card's explicit choice.
  await page.locator('#command-popover [data-match]').filter({ hasText: '원점' }).click();
  await expect(page.locator('#command-popover .when-row')).toContainText('원점에 맞춤');
  await expect(page.locator('#command-popover [data-time-readout]')).toHaveCount(0);
  await page.locator('#command-popover [data-detach]').click();
  await expect(page.locator('#command-popover .when-row')).toHaveCount(0);
  await expect(page.locator('#command-popover [data-time-readout]')).toHaveCount(1);
});

// MECO on target orbit: a cut can end its burn when the orbit's far (or near) end reaches a
// height. Chosen on the cut's card, set by hand, read on the chip.
test('끄기는 궤도 높이로 끌 수 있다: 카드에서 고르고, 칩에 기준이 보인다', async ({ page }) => {
  test.setTimeout(180000);
  const { readFileSync } = await import('node:fs');
  const { parseStage } = await import('../../src/stages/validation');
  const { enterPlan } = await import('./helpers');
  const mission = parseStage(
    JSON.parse(readFileSync('data/stages/142e7c6e-0185-4a3a-90ec-9878691285d1.json', 'utf8')),
  );
  await page.addInitScript(
    (s) => localStorage.setItem('orbit-editor-draft-v2', JSON.stringify(s)),
    { ...mission, referencePlans: [] },
  );
  await page.goto('/editor.html');
  await page.locator('#test-stage').click();
  await enterPlan(page, mission, mission.referencePlans[0]);
  await setRange(page, '#rate-range', String(Math.log2(8)));
  await page.locator('#launch').click();
  await expect(page.locator('#result')).toBeVisible({ timeout: 90000 });
  await page.getByRole('button', { name: '계획으로', exact: true }).click();
  await page
    .getByRole('button', { name: /엔진 끄기/ })
    .first()
    .click();
  await page.locator('#command-popover [data-cut="orbit"]').click();
  await expect(page.locator('#command-popover [data-edit="cut-height"]')).toBeVisible();
  await expect(page.locator('#command-popover [data-cut="apo"]')).toBeVisible();
  await page.locator('#command-popover [data-cut="peri"]').click();
  await expect(page.locator('#command-popover [data-cut="peri"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.locator('#command-popover [data-cut="time"]').click();
  await expect(page.locator('#command-popover [data-edit="cut-height"]')).toHaveCount(0);
});
