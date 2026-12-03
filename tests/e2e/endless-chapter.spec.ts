import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { enterPlan, openMission } from './helpers';

// Chapter 6 · 끝없는 시간 (user, 2026-12-03): missions with no time limit play end to end in
// the real screen — the clock reads ∞, the overview bar has no end, and each reference plan
// entered the player's way succeeds.
const ids = [
  '3d9c12f4-3d75-4ed7-80dc-554733e7accd',
  'cc8c1ab8-b6a3-43fd-9165-04b2422abe8d',
  '8f77bfc8-93bc-4bd3-a626-e95bfd72ceb1',
  '97f60c04-7985-4775-8a6c-f2f24a663f69',
];
for (const id of ids)
  test(`무제한 임무 ${id.slice(0, 8)}: 끝없는 시간선에서 계획을 세워 성공한다`, async ({
    page,
  }) => {
    test.setTimeout(150000);
    const stage = JSON.parse(readFileSync(`data/stages/${id}.json`, 'utf8'));
    await page.goto('/');
    await page.locator('#start').click();
    await openMission(page, id);
    const briefing = page.locator('#mission-goals');
    if (await briefing.isVisible()) await page.keyboard.press('Escape');
    await expect(page.locator('#dock-clock, #timeline-clock').first()).toContainText('무제한');
    await enterPlan(page, stage, stage.referencePlans[0]);
    await expect(page.locator('#timeline-overview')).toHaveClass(/endless/);
    await page.locator('#launch').click();
    await page.keyboard.press('KeyE');
    await expect(page.locator('#result')).toContainText('임무 완료', { timeout: 90000 });
  });
