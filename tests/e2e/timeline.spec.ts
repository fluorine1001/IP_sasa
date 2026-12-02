import { testAuthorPlan, moveSelectedTo } from './helpers';
import { test, expect } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
const stages = readdirSync('data/stages')
  .filter((f) => f.endsWith('.json'))
  .map((f) => JSON.parse(readFileSync('data/stages/' + f, 'utf8')));
// The campaign's staging mission (order 1); tutorials are skipped when new files appear.
const powered = stages.find((s) => s.rocket && s.track !== 'tutorial' && s.order === 1);
async function openReference(page: any) {
  await page.goto('/?editor=1');
  await page.getByText('스테이지 파일', { exact: true }).click();
  await page.locator('#stage-source').selectOption(powered.id);
  await page.getByText('스테이지 파일', { exact: true }).click();
  await testAuthorPlan(page);
  await expect(page.locator('#world')).toBeVisible();
}
test('발사 전 예약 편집·실시간 진행·비행 중 편집 잠금', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openReference(page);
  await expect(page.locator('.timeline-event:not(.fixed)')).toHaveCount(
    powered.referencePlans[0].engineCommands.length,
  );
  await page.locator('.timeline-event.fixed').first().click();
  for (const v of ['10', '100'])
    await page
      .locator('#command-popover [data-edit="launch-power"]')
      .first()
      .evaluate((e: HTMLInputElement, value) => {
        e.value = value;
        e.dispatchEvent(new Event('input', { bubbles: true }));
      }, v);
  await page.locator('[data-close]').click();
  await page.locator('#launch').click();
  await expect(page.locator('#world')).toHaveAttribute('data-phase', 'flight');
  await expect(page.locator('#gravity-buoy')).toHaveCount(0);
  await expect(page.locator('#engine')).toBeDisabled();
  await expect(page.locator('#separate')).toBeDisabled();
  // In flight the placing row stays, read-only.
  await expect(page.locator('[data-tool="ignite"]')).toBeDisabled();
  await expect(page.locator('.timeline-event.separate.executed')).toHaveCount(1, {
    timeout: 15000,
  });
  await expect(page.locator('#result')).toContainText('임무 완료', { timeout: 45000 });
  expect(errors).toEqual([]);
});
test('다시보기는 해당 시도 계획·단 분리·카메라를 복원하고 이후 계획과 격리된다', async ({
  page,
}) => {
  await openReference(page);
  await page.locator('#launch').click();
  await expect(page.locator('#result')).toContainText('임무 완료', { timeout: 45000 });
  await page.locator('#replay-exit').click();
  await page.locator('.timeline-event.separate').first().click();
  await moveSelectedTo(page, 10);
  await page.locator('[data-close]').click();
  await expect(page.locator('.timeline-event.separate[data-time="10"]')).toHaveCount(1);
  await page.locator('#notes').click();
  await page.locator('[data-trial-replay="0"]').click();
  await expect(page.locator('#world')).toHaveAttribute('data-phase', 'replay');
  await expect(page.locator('#timeline-mode')).toContainText('다시보기');
  await expect(page.locator('.timeline-event.separate[data-time="10"]')).toHaveCount(0);
  await expect(page.locator('.timeline-event.separate')).toHaveCount(
    powered.referencePlans[0].engineCommands.filter((c: { separate?: boolean }) => c.separate)
      .length,
  );
  await page.locator('#replay-toggle').click();
  await page.locator('#flight-scrub').evaluate((e: HTMLInputElement) => {
    e.value = '3';
    e.dispatchEvent(new Event('input', { bubbles: true }));
    e.blur();
  });
  await expect(page.locator('#timeline-clock')).toContainText('3.00');
  await page.locator('#flight-scrub').evaluate((e: HTMLInputElement) => {
    e.value = '18';
    e.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const time = Number((await page.locator('#timeline-clock').textContent())!.split('/')[0]);
  // Scrubbing past the end stops at the recorded flight's end (about 15 s), not at 18.
  expect(time).toBeLessThan(17);
  await page.locator('#replay-exit').click();
  await expect(page.locator('#world')).toHaveAttribute('data-phase', 'plan');
  await expect(page.locator('.timeline-event.separate[data-time="10"]')).toHaveCount(1);
});

// Keep camera input independent of the long plan-edit/replay-isolation case.
// Do not inflate its timeout or drop the replay-specific camera assertions.
test('다시보기의 카메라도 수동 이동과 로켓 추적 복귀를 지원한다', async ({ page }) => {
  await openReference(page);
  await page.locator('#launch').click();
  await expect(page.locator('#result')).toContainText('임무 완료', { timeout: 45000 });
  await expect(page.locator('#world')).toHaveAttribute('data-phase', 'replay');
  // Home brings the replay (and the scrolled timeline) back to the start, then seek to 3 s.
  await page.locator('#flight-scrub').press('Home');
  await page.locator('#flight-scrub').evaluate((e: HTMLInputElement) => {
    e.value = '3';
    e.dispatchEvent(new Event('input', { bubbles: true }));
    e.blur();
  });
  await expect(page.locator('#timeline-clock')).toContainText('3.00');
  await expect(page.locator('#follow')).toHaveText('시점 · 본체');
  await page.keyboard.down('KeyW');
  await expect(page.locator('#follow')).toHaveText('시점 · 자유');
  await page.keyboard.up('KeyW');
  await page.keyboard.press('KeyC');
  await expect(page.locator('#follow')).toHaveText('시점 · 본체');
});
test('비행 종료 전 미실행 예약도 당시 진행 바에 남고 다시보기에서 비행을 추가하지 않는다', async ({
  page,
}) => {
  await openReference(page);
  await page.locator('#launch').click();
  await page.locator('#pause').click();
  await page.locator('#abort').click();
  await page.locator('#notes').click();
  await page.locator('[data-trial-view="0"]').click();
  await page.locator('[data-trial-replay="0"]').click();
  await page.locator('#replay-toggle').click();
  await expect(page.locator('.timeline-event.separate.pending')).toHaveCount(
    powered.referencePlans[0].engineCommands.filter((c: { separate?: boolean }) => c.separate)
      .length,
  );
  await expect(page.locator('.timeline-event.separate').first()).toHaveAttribute(
    'aria-label',
    /예약했지만 실행 안 됨/,
  );
  await expect(page.locator('[data-tool="ignite"]')).toBeDisabled();
  await page.locator('#replay-exit').click();
  await expect(page.locator('#result')).toContainText('비행 중단');
});

test('직접 제작한 모든 분리 단계의 이미지 외곽이 실제 충돌 몸체 안에 있다', async ({ page }) => {
  await page.goto('/');
  const cases = await page.evaluate(async () => {
    // Browser-side imports exercise the actual canvas renderer, including stroke joins.
    const rendererPath: string = '/src/render/rocket-sprite.ts';
    const hullPath: string = '/src/world/hull.ts';
    const { paintRocket } = await import(rendererPath);
    const { hullSize } = await import(hullPath);
    const results = [];
    for (const [count, first, booster] of [
      [3, 0, false],
      [2, 1, false],
      [1, 2, false],
      [0, 3, false],
      [1, 0, true],
      [1, 1, true],
      [1, 2, true],
    ]) {
      const hull = hullSize(count, booster),
        zoom = 600,
        margin = 12;
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(hull.length * zoom + margin * 2);
      canvas.height = 66;
      const ctx = canvas.getContext('2d')!;
      ctx.translate(margin, 33);
      paintRocket(ctx, count, first, booster, zoom);
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let maximum = -Infinity,
        opaque = 0;
      for (let y = 0; y < canvas.height; y++)
        for (let x = 0; x < canvas.width; x++) {
          if (pixels[(y * canvas.width + x) * 4 + 3] < 128) continue;
          opaque++;
          const px = (x + 0.5 - margin) / zoom,
            py = (y + 0.5 - 33) / zoom;
          const axis = Math.max(hull.radius, Math.min(hull.length - hull.radius, px));
          maximum = Math.max(maximum, Math.hypot(px - axis, py) - hull.radius);
        }
      results.push({ count, first, booster, maximum, opaque });
    }
    return results;
  });
  for (const sprite of cases) {
    expect(sprite.opaque).toBeGreaterThan(300);
    expect(sprite.maximum, JSON.stringify(sprite)).toBeLessThanOrEqual(1 / 600);
  }
});
