import { test, expect, type Page } from '@playwright/test';
import { openMission } from './helpers';

// How much a mission's first screen asks the player to take in (user, 2026-12-03: too many
// elements at once). Counts what is on screen before anything is touched: controls one can
// press or drag, and readouts that carry a number. The first chapter sets the bar.
const FIRST = '03932525-ba06-485c-bbe4-b3544c9ca766'; // 처음 올라가기
const LIMITS = { controls: 17, numbers: 17 }; // tightened as the overhaul lands

async function count(page: Page) {
  return page.evaluate(() => {
    const shown = (e: Element) => {
      const s = getComputedStyle(e);
      const r = e.getBoundingClientRect();
      return (
        r.width > 2 &&
        r.height > 2 &&
        s.visibility !== 'hidden' &&
        s.display !== 'none' &&
        Number(s.opacity) > 0.05 &&
        r.bottom > 0 &&
        r.top < innerHeight
      );
    };
    const controls = [
      ...document.querySelectorAll('button, input:not([type=hidden]), select, [role=slider]'),
    ].filter((e) => shown(e) && !(e as HTMLInputElement).hidden).length;
    const numbers = [...document.querySelectorAll('body *')].filter(
      (e) => e.children.length === 0 && shown(e) && /[0-9]/.test(e.textContent ?? ''),
    ).length;
    return { controls, numbers };
  });
}

test('첫 임무 첫 화면의 조작·숫자 개수가 기준 이하다', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/');
  await page.locator('#start').click();
  await openMission(page, FIRST);
  const ready = page.locator('#briefing-ready');
  if (await ready.isVisible()) await ready.click();
  await expect(page.locator('#timeline-track')).toBeVisible();
  await page.waitForTimeout(400);
  const n = await count(page);
  console.log('first screen', JSON.stringify(n));
  expect(n.controls).toBeLessThanOrEqual(LIMITS.controls);
  expect(n.numbers).toBeLessThanOrEqual(LIMITS.numbers);
});
