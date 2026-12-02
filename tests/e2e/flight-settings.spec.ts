import { test, expect } from '@playwright/test';
import { openMission, ATMOSPHERE_MISSION } from './helpers';

// The pause menu opens the full settings sheet over the flight; back returns to the pause
// menu with the mission still there.
test('비행 중 일시정지 메뉴에서 전체 설정을 열고 돌아온다', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.locator('#start').click();
  await openMission(page, ATMOSPHERE_MISSION);
  await expect(page.locator('#timeline-track')).toBeVisible();
  const briefing = page.locator('#briefing-ready');
  if (await briefing.isVisible()) await briefing.click();
  await page.keyboard.press('Escape');
  await expect(page.locator('#pause-menu')).toBeVisible();
  await page.locator('#pause-settings').click();
  const sheet = page.locator('#settings-dialog .settings-sheet');
  await expect(sheet).toBeVisible();
  await expect(page.locator('#settings-dialog [role="tab"]')).toHaveCount(5);
  // A change here is the game's setting.
  await page.locator('#settings-dialog [data-tab="video"]').click();
  await page.screenshot({ path: 'test-results/screens/flight-settings.png' });
  await page.locator('#settings-dialog #back').click();
  await expect(sheet).toHaveCount(0);
  await expect(page.locator('#pause-menu')).toBeVisible();
  await expect(page.locator('#timeline-track')).toBeVisible();
  // Esc also returns.
  await page.locator('#pause-settings').click();
  await expect(sheet).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(page.locator('#pause-menu')).toBeVisible();
});
