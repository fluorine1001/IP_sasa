import { enterPlan, openMission, setRange } from './helpers';
import { test, expect, type Page } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
test('예약 표식의 시각 축과 아이콘 비율은 계획·비행·재생에서 유지한다', async ({ page }) => {
  await page.goto('/');
  await page.locator('#tutorials').click();
  // The rocket lesson: turns can be reserved.
  await page.locator('[data-lesson="0"]').click();
  await setRange(page, '#timeline-time', '4');
  await page.locator('[data-tool="turn"]').click();
  // The lesson starts with a turn of its own: follow the one just reserved.
  const id = await page.locator('#command-popover').getAttribute('data-id');
  await page.locator('[data-close]').click();
  const marker = () => page.locator(`[data-event="${id}"]`);
  const shape = () =>
    marker().evaluate((e) => {
      const r = e.getBoundingClientRect(),
        svg = e.querySelector('svg')!.getBoundingClientRect();
      return {
        width: r.width,
        height: r.height,
        svgWidth: svg.width,
        svgHeight: svg.height,
        left: (e as HTMLElement).style.left,
        transform: getComputedStyle(e).transform,
      };
    });
  const before = await shape();
  await page.locator('#launch').click();
  await page.locator('#pause').click();
  const live = await shape();
  expect(live).toEqual(before);
  await page.locator('#abort').click();
  await page.locator('#notes').click();
  await page.locator('[data-trial-replay="0"]').click();
  expect(await shape()).toEqual(before);
});

// User, 2026-12-02: chips sat in one place before launch and in another during the flight.
// A chip matched to a flight moment is now drawn where the flight will really act (the plan
// is flown here before launch), lanes pack the same in every phase (the done tick is a corner
// badge), and the timeline's scale is fixed (it scrolls with the playhead only near its end).
const chips = (page: Page) =>
  page.evaluate(() =>
    Object.fromEntries(
      [...document.querySelectorAll<HTMLElement>('.timeline-event')].map((e) => {
        const r = e.getBoundingClientRect();
        return [e.dataset.event!, [Math.round(r.left), Math.round(r.top), Math.round(r.width)]];
      }),
    ),
  );
test('예약 칩은 발사 전과 비행 중 같은 자리·줄·너비에 있다 (순간에 맞춘 예약 포함)', async ({
  page,
}) => {
  test.setTimeout(120000);
  const stage = readdirSync('data/stages')
    .map((f) => JSON.parse(readFileSync('data/stages/' + f, 'utf8')))
    .find((s) => s.title === '올라가기와 옆으로 밀기');
  await page.goto('/');
  await page.locator('#start').click();
  await openMission(page, stage.id);
  await enterPlan(page, stage, stage.referencePlans[0]);
  if (await page.locator('[data-close]').isVisible()) await page.locator('[data-close]').click();
  // The apoapsis-matched ignition is drawn where the flown plan reaches apoapsis (the
  // orbit-height cut-offs are matched chips too; the ignition is the last one to act).
  await expect
    .poll(() =>
      page
        .locator('.timeline-event.matched')
        .last()
        .evaluate((e) => parseFloat((e as HTMLElement).style.left)),
    )
    .toBeGreaterThan(20);
  const before = await chips(page);
  await page.locator('#launch').click();
  // Past the matched ignition (7.2 s), before the window scrolls on.
  await expect
    .poll(async () => parseFloat((await page.locator('#timeline-clock').textContent()) ?? '0'), {
      timeout: 60000,
    })
    .toBeGreaterThan(8);
  await page.locator('#pause').click();
  expect(await chips(page)).toEqual(before);
});
