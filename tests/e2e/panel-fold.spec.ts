import { test, expect } from '@playwright/test';
import { openMission, ATMOSPHERE_MISSION } from './helpers';

// Each panel folds to its title (and H folds or opens them all), remembered next time.
test('패널을 접고 펴서 지도를 넓게 본다', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.evaluate(() => localStorage.removeItem('apollo-panel-folds-v1'));
  await page.locator('#start').click();
  await openMission(page, ATMOSPHERE_MISSION);
  const briefing = page.locator('#briefing-ready');
  if (await briefing.isVisible()) await briefing.click();
  const mission = page.locator('.mission-panel'),
    resources = page.locator('.resources'),
    deck = page.locator('.flight-deck');
  const tall = {
    mission: (await mission.boundingBox())!.height,
    resources: (await resources.boundingBox())!.height,
    deck: (await deck.boundingBox())!.height,
  };
  await page.locator('[data-fold="mission"]').click();
  await expect(mission).toHaveClass(/folded/);
  expect((await mission.boundingBox())!.height).toBeLessThan(tall.mission / 2);
  await expect(page.locator('#goals')).toBeHidden();
  await page.locator('[data-fold="mission"]').click();
  await expect(page.locator('#goals')).toBeVisible();
  // H: all at once.
  await page.locator('#world').focus();
  await page.keyboard.press('h');
  for (const p of [mission, resources, deck]) await expect(p).toHaveClass(/folded/);
  expect((await resources.boundingBox())!.height).toBeLessThan(tall.resources / 3);
  expect((await deck.boundingBox())!.height).toBeLessThan(tall.deck / 2);
  await expect(page.locator('#timeline-track')).toBeHidden();
  // Still launchable from the folded deck.
  await expect(page.locator('#launch')).toBeVisible();
  // Remembered in the next mission.
  await page.locator('#exit').click();
  await openMission(page, ATMOSPHERE_MISSION);
  if (await briefing.isVisible()) await briefing.click();
  await expect(deck).toHaveClass(/folded/);
  await page.locator('#world').focus();
  await page.keyboard.press('h');
  for (const p of [mission, resources, deck]) await expect(p).not.toHaveClass(/folded/);
  await expect(page.locator('#timeline-track')).toBeVisible();
});
