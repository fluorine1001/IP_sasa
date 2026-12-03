import { test, expect } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseStage } from '../../src/stages/validation';

test.beforeAll(async () => {
  await promisify(execFile)(process.execPath, ['scripts/launch.mjs', 'play', '--no-open']);
});

test('단일 HTML은 서버·네트워크 없이 플레이·예약·비행·다시보기를 실행한다', async ({ page }) => {
  // Explicit offline mode; the default team URL may optionally refresh public stages.
  await page.addInitScript(() => localStorage.setItem('orbit-stage-server-v1', JSON.stringify('')));
  const requests: string[] = [],
    errors: string[] = [];
  page.on('request', (request) => {
    if (/^https?:/.test(request.url())) requests.push(request.url());
  });
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route(/^https?:/, (route) => route.abort());
  const file = path.resolve('dist/play.html');
  const html = await readFile(file, 'utf8');
  expect(html).not.toContain('/__dev/stages');
  expect(html).not.toContain('orbit-editor-draft-v2');
  const stages = await Promise.all(
    (await readdir('data/stages'))
      .filter((file) => file.endsWith('.json'))
      .map(async (file) =>
        parseStage(JSON.parse(await readFile(path.join('data/stages', file), 'utf8'))),
      ),
  );
  // The stage files carry solution plans; the bundle must ship every stage with none.
  // (Command ids are short names like 'p1' now, so look for non-empty plan lists instead.)
  expect(stages.some((stage) => stage.referencePlans.length > 0)).toBe(true);
  expect(html).toContain('referencePlans:[]');
  expect(html).not.toMatch(/referencePlans:\s*\[\s*[^\]\s]/);
  const proofIds = stages
    .flatMap((stage) =>
      stage.referencePlans.flatMap((plan) =>
        [...plan.impulses, ...(plan.engineCommands ?? []), ...(plan.deployments ?? [])].map(
          (command) => command.id,
        ),
      ),
    )
    .filter((id) => /^[0-9a-f-]{36}$/i.test(id));
  for (const id of proofIds) expect(html).not.toContain(id);
  await page.goto(pathToFileURL(file).href + '?editor=1');
  await expect(page.locator('#start')).toBeVisible();
  await expect(page.locator('#stage-source')).toHaveCount(0);
  await expect(page.locator('script[src], link[rel="stylesheet"]')).toHaveCount(0);
  await page.locator('#start').click();
  await expect(page.locator('.stage-card')).toHaveCount(
    stages.filter((stage) => stage.track !== 'tutorial' && stage.published !== false).length,
  );
  await // The first mission shows only its launch chip (plan v2): open '옆으로', which has
  // the turn, light and cut keys.
  await page.locator('[data-stage="e3a7c1d9-5b2f-4e8a-b6c4-9d0f2a7e1c35"]').click();
  await page.locator('#goal-close').click();
  await page.locator('#timeline-time').evaluate((e: HTMLInputElement) => {
    e.value = '4.23';
    e.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.locator('[data-tool="turn"]').click();
  await expect(page.locator('.timeline-event.turn')).toHaveAttribute('data-time', '4.23');
  await page.locator('[data-close]').click();
  await page.locator('#launch').click();
  await expect(page.locator('#world')).toHaveAttribute('data-phase', 'flight');
  await page.locator('#pause').click();
  await page.locator('#abort').click();
  await page.locator('#notes').click();
  await page.locator('[data-trial-view="0"]').click();
  await page.locator('[data-trial-replay="0"]').click();
  await expect(page.locator('#world')).toHaveAttribute('data-phase', 'replay');
  await expect(page.locator('.timeline-event.turn')).toHaveAttribute('data-time', '4.23');
  await page.screenshot({ path: 'test-results/screens/offline-play.png' });
  expect(requests).toEqual([]);
  expect(errors).toEqual([]);
});
