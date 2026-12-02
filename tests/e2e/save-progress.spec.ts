import { test, expect } from '@playwright/test';
import { openMission, ATMOSPHERE_MISSION } from './helpers';

// Ctrl+S saves the plan and the flights on record; the mission opens from its save, the
// mission list marks it, and the pause menu can clear it and start over.
test('Ctrl+S로 진행을 저장하고 다시 열면 이어서 한다', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.evaluate(() => indexedDB.deleteDatabase('apollo-saves'));
  await page.locator('#start').click();
  await openMission(page, ATMOSPHERE_MISSION);
  const briefing = page.locator('#briefing-ready');
  if (await briefing.isVisible()) await briefing.click();
  await expect(page.locator('#timeline-track')).toBeVisible();
  const before = await page.locator('.timeline-event').count();
  await page.locator('[data-tool="turn"]').click();
  const close = page.locator('#command-popover [data-close]');
  if (await close.isVisible()) await close.click();
  await expect(page.locator('.timeline-event')).toHaveCount(before + 1);
  await page.locator('#world').focus();
  await page.keyboard.press('Control+s');
  await expect(page.locator('#callout')).toContainText('진행 저장');
  // Leave and come back: the added reservation is still there.
  await page.locator('#exit').click();
  await expect(page.locator(`[data-stage="${ATMOSPHERE_MISSION}"] .stage-saved`)).toBeVisible();
  await openMission(page, ATMOSPHERE_MISSION);
  if (await briefing.isVisible()) await briefing.click();
  await expect(page.locator('.timeline-event')).toHaveCount(before + 1);
  await expect(page.locator('#callout')).toContainText('저장한 진행 불러옴');
  // Start over from the pause menu (two presses).
  await page.keyboard.press('Escape');
  await expect(page.locator('#pause-menu')).toBeVisible();
  await page.locator('#pause-fresh').click();
  await page.locator('#pause-fresh').click();
  await expect(page.locator('#timeline-track')).toBeVisible();
  await expect(page.locator('.timeline-event')).toHaveCount(before);
});
