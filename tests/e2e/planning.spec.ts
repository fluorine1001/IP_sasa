import { test, expect } from '@playwright/test';
import { openMission, ATMOSPHERE_MISSION } from './helpers';
test('시간선에 조작을 끌어 배치하고 각도 슬라이더·시각 이동으로 계획을 설계한다', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect(page.locator('#stages')).toHaveCount(0);
  await page.locator('#start').click();
  await expect(page.locator('.stage-card').first()).toBeVisible();
  await openMission(page, ATMOSPHERE_MISSION);
  // No derived figures (thrust/weight, acceleration) or verdicts in the side panel.
  await expect(page.locator('.resources')).not.toContainText(/추력 대 무게|추진 가속/);
  await expect(page.locator('.resources')).not.toContainText(/부족|떠오를|필요한 출력/);
  await expect(page.locator('#gravity-buoy')).toHaveCount(0);
  const rail = (await page.locator('#timeline-track').boundingBox())!,
    button = (await page.locator('[data-tool="turn"]').boundingBox())!;
  await page.mouse.move(button.x + button.width / 2, button.y + button.height / 2);
  await page.mouse.down();
  await page.mouse.move(rail.x + rail.width / 3, rail.y + rail.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator('.timeline-event.turn')).toHaveCount(1);
  await expect(page.locator('#command-popover')).toBeVisible();
  // New turns turn from the current facing; a fixed map direction is one choice away.
  await page.locator('#command-popover select[data-pick="frame"]').selectOption('map');
  const angle = page.getByRole('slider', { name: '목표 방향', exact: true });
  await expect(angle).toHaveAttribute('min', '-180');
  await expect(angle).toHaveAttribute('max', '180');
  await angle.evaluate((e: HTMLInputElement) => {
    e.value = '120';
    e.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect(page.locator('#command-popover output').filter({ hasText: '°' })).toHaveText('120°');
  await expect(page.locator('#rotation-info')).toContainText('초 내외');
  await page.screenshot({ path: 'test-results/screens/timeline-angle-planning.png' });
  await page.locator('[data-close]').click();
  const marker = (await page.locator('.timeline-event.turn').boundingBox())!;
  const before = Number(await page.locator('.timeline-event.turn').getAttribute('data-time'));
  const grabX = marker.x + marker.width / 2;
  await page.mouse.move(grabX, marker.y + marker.height / 2);
  await page.mouse.down();
  await page.mouse.move(rail.x + rail.width / 2, rail.y + rail.height / 2, { steps: 8 });
  await page.mouse.up();
  // The timeline's scale is fixed: 80 px per second. The chip keeps the spot where it was
  // taken under the pointer, so it moves by the pointer's travel.
  const moved = Number(await page.locator('.timeline-event.turn').getAttribute('data-time'));
  // (The chip is drawn at its execution time, which can be later than its placed time when
  // it waits for the reservation before it; it is moved from where it is drawn.)
  const drawnBefore = (marker.x - rail.x) / 80;
  expect(Math.abs(moved - (drawnBefore + (rail.x + rail.width / 2 - grabX) / 80))).toBeLessThan(
    0.03,
  );
  expect(before).toBeGreaterThan(0);
  await page.locator('[data-close]').click();
  await page.mouse.click(rail.x + rail.width * 0.7, rail.y + rail.height / 2);
  await page.locator('[data-tool="stop"]').click();
  await expect(page.locator('.timeline-event.stop')).toHaveCount(1);
  await page.screenshot({ path: 'test-results/screens/timeline-direct-planning.png' });
  await expect(page.locator('#command-popover')).toBeVisible();
  // 끄기 has no output of its own; only when it happens (here, chained to the turn).
  await expect(page.locator('#command-popover [data-edit="output"]')).toHaveCount(0);
  await page.locator('#launch').click();
  await page.locator('#pause').click();
  // The placing row stays in flight, read-only.
  await expect(page.locator('[data-tool="turn"]')).toBeDisabled();
  await page.locator('.timeline-event.turn').click();
  await expect(page.getByRole('slider', { name: '목표 방향', exact: true })).toBeDisabled();
  expect(errors).toEqual([]);
});
test('배치 도중 시간선 밖에서 놓으면 예약하지 않고 회전값은 다시보기에서 당시 계획을 읽는다', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('#start').click();
  await openMission(page, ATMOSPHERE_MISSION);
  const turn = (await page.locator('[data-tool="turn"]').boundingBox())!;
  await page.mouse.move(turn.x + 10, turn.y + 10);
  await page.mouse.down();
  await page.mouse.move(500, 400, { steps: 5 });
  await page.mouse.up();
  await expect(page.locator('.timeline-event.turn')).toHaveCount(0);
  const r = (await page.locator('#timeline-track').boundingBox())!;
  await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
  await page.locator('[data-tool="turn"]').click();
  await page.locator('#command-popover select[data-pick="frame"]').selectOption('map');
  await page
    .getByRole('slider', { name: '목표 방향', exact: true })
    .evaluate((e: HTMLInputElement) => {
      e.value = '-60';
      e.dispatchEvent(new Event('input', { bubbles: true }));
    });
  await page.locator('[data-close]').click();
  await page.locator('#launch').click();
  await page.locator('#pause').click();
  await page.locator('#abort').click();
  await page.locator('#notes').click();
  await page.locator('[data-trial-view="0"]').click();
  await page.locator('[data-trial-replay="0"]').click();
  await page.locator('#replay-toggle').click();
  await page.locator('.timeline-event.turn').click();
  await expect(page.locator('#command-popover output').filter({ hasText: '°' })).toHaveText('-60°');
  await expect(page.getByRole('slider', { name: '목표 방향', exact: true })).toBeDisabled();
});
