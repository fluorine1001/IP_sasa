import { testAuthorPlan } from './helpers';
import { test, expect } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
const stages = readdirSync('data/stages')
  .filter((f) => f.endsWith('.json'))
  .map((f) => JSON.parse(readFileSync('data/stages/' + f, 'utf8')));
const powered = stages.find((s) => s.rocket && s.track !== 'tutorial' && s.order === 1);

// A dragged chip stays where it was taken under the pointer, in its lane, at every step:
// it is not drawn at the test flight's execution time while it moves, and no lane repacks.
test('끄는 예약 칩은 잡은 자리 그대로 마우스를 따라간다', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?editor=1');
  await page.getByText('스테이지 파일', { exact: true }).click();
  await page.locator('#stage-source').selectOption(powered.id);
  await page.getByText('스테이지 파일', { exact: true }).click();
  await testAuthorPlan(page);
  await expect(page.locator('#world')).toBeVisible();
  const chips = page.locator('.timeline-event:not(.fixed):not([hidden])');
  await expect(chips.first()).toBeVisible();
  const count = await chips.count();
  for (let i = 0; i < count; i++) {
    const chip = chips.nth(i);
    const id = await chip.getAttribute('data-event');
    const box = (await chip.boundingBox())!;
    const track = (await page.locator('#timeline-track').boundingBox())!;
    // Room to move right without reaching the track's end (which pans the window).
    const room = track.x + track.width - 30 - (box.x + box.width);
    if (room < 60) continue;
    const grabX = box.x + box.width * 0.75,
      grabY = box.y + box.height / 2;
    const others = new Map<string, { x: number; y: number }>();
    for (const o of await page.locator('.timeline-event:not([hidden])').all()) {
      const oid = (await o.getAttribute('data-event'))!;
      const b = await o.boundingBox();
      if (oid !== id && b) others.set(oid, { x: b.x, y: b.y });
    }
    await page.mouse.move(grabX, grabY);
    await page.mouse.down();
    const step = Math.min(40, room / 3);
    for (let k = 1; k <= 3; k++) {
      await page.mouse.move(grabX + step * k, grabY, { steps: 4 });
      await page.waitForTimeout(60);
      const now = (await page.locator(`.timeline-event[data-event="${id}"]`).boundingBox())!;
      // 0.01 s rounding = 0.8 px; allow a couple of pixels.
      expect(Math.abs(now.x - (box.x + step * k))).toBeLessThan(3);
      expect(Math.abs(now.y - box.y)).toBeLessThan(1);
      // No other chip moves, except one tied to this chip (a burn length after its ignition).
      for (const [other, was] of others) {
        const tied = await page
          .locator(`.timeline-event[data-event="${other}"]`)
          .evaluate((e) => e.classList.contains('stop') && !e.classList.contains('matched'));
        if (tied) continue;
        const b = await page.locator(`.timeline-event[data-event="${other}"]`).boundingBox();
        if (!b) continue;
        expect(Math.abs(b.x - was.x) + Math.abs(b.y - was.y), `chip ${other} moved`).toBeLessThan(
          1,
        );
      }
    }
    await page.mouse.up();
    const close = page.locator('#command-popover [data-close]');
    if (await close.isVisible()) await close.click();
  }
});

test('Delete 키로 고른 예약을 지운다', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?editor=1');
  await page.getByText('스테이지 파일', { exact: true }).click();
  await page.locator('#stage-source').selectOption(powered.id);
  await page.getByText('스테이지 파일', { exact: true }).click();
  await testAuthorPlan(page);
  const chip = page.locator('.timeline-event:not(.fixed):not([hidden])').first();
  const id = (await chip.getAttribute('data-event'))!;
  const before = await page.locator('.timeline-event').count();
  await chip.click();
  await expect(page.locator('#command-popover')).toBeVisible();
  // Not while typing in a field of the card.
  const slider = page.locator('#command-popover input[type="range"]').first();
  if (await slider.count()) {
    await slider.focus();
    await page.keyboard.press('Delete');
    await expect(page.locator(`.timeline-event[data-event="${id}"]`)).toHaveCount(1);
    await chip.click();
  }
  await page.keyboard.press('Delete');
  await expect(page.locator(`.timeline-event[data-event="${id}"]`)).toHaveCount(0);
  expect(await page.locator('.timeline-event').count()).toBeLessThan(before);
  await expect(page.locator('#command-popover')).toBeHidden();
});
