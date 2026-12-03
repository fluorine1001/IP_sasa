import { test, expect, type Page } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import { enterPlan, setRange } from './helpers';
const authoredStages = readdirSync('data/stages')
  .filter((f) => f.endsWith('.json'))
  .map((f) => JSON.parse(readFileSync('data/stages/' + f, 'utf8')));
const lessons = authoredStages
  .filter((s) => s.track === 'tutorial')
  .sort((a, b) => a.tutorial.lesson - b.tutorial.lesson);

async function openLesson(page: Page, n: number) {
  await page.goto('/');
  await page.locator('#tutorials').click();
  await page.locator(`[data-lesson="${n - 1}"]`).click();
  await expect(page.locator('#training-panel')).toBeVisible();
}
const current = (page: Page) => page.locator('#training-current b');
const edit = (page: Page, key: string, value: number) =>
  page
    .locator(`#command-popover [data-edit="${key}"]`)
    .first()
    .evaluate((e: HTMLInputElement, v) => {
      e.value = String(v);
      e.dispatchEvent(new Event('input', { bubbles: true }));
      e.dispatchEvent(new Event('change', { bubbles: true }));
    }, value);

test('튜토리얼은 본편과 다른 훈련 2개를 간결하게 보여 주고 다음 훈련을 표시한다', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: '튜토리얼', exact: true }).click();
  await expect(page.getByRole('heading', { name: '튜토리얼', exact: true })).toBeVisible();
  await expect(page.locator('.tutorial-card')).toHaveCount(2);
  // A card is the lesson's name and what it covers: no step counts or part lists.
  await expect(page.locator('.tutorial-card .tutorial-parts')).toHaveCount(0);
  await expect(page.locator('.tutorial-card.next')).toHaveCount(1);
  await expect(page.locator('.tutorial-card').first()).toHaveClass(/next/);
  await expect(page.locator('#continue')).toHaveCount(0);
  await page.locator('.tutorial-card.next').click();
  await expect(page.locator('#training-panel')).toContainText('훈련 1');
  await expect(current(page)).toHaveText('성공 조건 확인하기');
  await expect(page.locator('#training-current .training-part')).toHaveText('계획');
  await expect(page.locator('#training-progress')).toHaveText(
    '1 / ' + lessons[0].tutorial.steps.length,
  );
  // One count only: no dots, no preview of the next step.
  await expect(page.locator('#training-dots, #training-upnext')).toHaveCount(0);
});

test('훈련 안내: 장이 바뀔 때만 화면을 어둡게 하고, 그 사이에는 조작에 후광과 화살표만 둔다', async ({
  page,
}) => {
  await openLesson(page, 1);
  await page.locator('#goal-details').click();
  await page.locator('#goal-close').click();
  await expect(current(page)).toHaveText('회전 칩 지우기');
  // Same part: no dimming sweep, the chip just gets the halo and the arrow.
  await expect(page.locator('#training-spotlight')).toBeHidden();
  await expect(page.locator('.timeline-event.turn')).toHaveClass(/training-focus/);
  await expect(page.locator('#training-arrow')).toBeVisible();
});

test('훈련 1: 조작마다 안내가 스스로 넘어가고, 계획을 세워 발사하면 수료 뒤 훈련 2로 이어진다', async ({
  page,
}) => {
  test.setTimeout(180000);
  const stage = lessons[0];
  await openLesson(page, 1);
  await page.locator('#goal-details').click();
  await page.locator('#goal-close').click();
  await expect(current(page)).toHaveText('회전 칩 지우기');
  await expect(page.locator('[data-training-step="goals"]')).toHaveClass(/complete/);
  await page.locator('.timeline-event.turn').first().click();
  await page.locator('[data-remove]').click();
  await expect(current(page)).toHaveText('출력 예약하기');
  await enterPlan(page, stage, stage.referencePlans[0]);
  for (const step of stage.tutorial.steps.filter(
    (s: { check?: object }) => s.check && 'plan' in s.check,
  ))
    await expect(page.locator(`[data-training-step="${step.id}"]`), step.id).toHaveClass(
      /complete/,
    );
  await expect(current(page)).toHaveText('발사하기');
  await page.locator('#launch').click();
  await expect(page.locator('#result')).toContainText(/훈련 완료|임무 완료/, { timeout: 60000 });
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('orbit-tutorial-completed-v1')))
    .toContain(stage.id);
  expect(await page.evaluate(() => localStorage.getItem('orbit-completed-v1'))).toBeNull();
  await page.locator('#result-next').click();
  await expect(page.locator('#training-panel')).toContainText('훈련 2');
  await expect(current(page)).toHaveText('추진 방향 돌리기');
});

test('훈련 2: 추진 방향을 돌려 날리고, 기록을 다시 본 뒤 하나만 바꿔 성공한다', async ({
  page,
}) => {
  test.setTimeout(180000);
  const stage = lessons[1];
  await openLesson(page, 2);
  await page.locator('.timeline-event.push').first().click();
  await edit(page, 'rotate', 90);
  await page.locator('[data-close]').click();
  await expect(current(page)).toHaveText('발사하기');
  await setRange(page, '#rate-range', '2');
  await page.locator('#launch').click();
  // Let it leave the pad before ending, so the record has a flight to replay.
  await page.waitForTimeout(3000);
  await page.locator('#abort').click();
  await page.locator('#replay-exit').click();
  await page.locator('#notes').click();
  await page.locator('[data-trial-view="0"]').click();
  await page.locator('[data-trial-replay="0"]').click();
  await expect(page.locator('[data-training-step="replay"]')).toHaveClass(/complete/);
  await page.locator('#replay-exit').click();
  // One change: how far the beacon leads when the craft leaves.
  await page.locator('.timeline-event.fixed').first().click();
  await edit(page, 'hold-angle', stage.referencePlans[0].launchHold.atAngle);
  await page.locator('[data-close]').click();
  await page.locator('#launch').click();
  await expect(page.locator('[data-training-step="change"]')).toHaveClass(/complete/);
  await expect(page.locator('#result')).toContainText(/훈련 완료|임무 완료/, { timeout: 60000 });
});

test('본편에는 튜토리얼 안내가 나오지 않는다', async ({ page }) => {
  await page.goto('/');
  await page.locator('#start').click();
  await expect(page.locator('.stage-card')).toHaveCount(
    authoredStages.filter((stage) => stage.track !== 'tutorial' && stage.published !== false)
      .length,
  );
  await page.locator('.stage-card').first().click();
  await expect(page.locator('#training-panel')).toHaveCount(0);
});

for (const width of [1440, 390])
  test(`훈련 안내는 가리키는 조작과 관제석을 가리지 않는다 (${width}px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    await openLesson(page, 1);
    await expect
      .poll(async () => {
        const guide = (await page.locator('#training-panel').boundingBox())!;
        const deck = (await page.locator('.flight-deck').boundingBox())!;
        const target = (await page.locator('#goal-details').boundingBox())!;
        const cx = target.x + target.width / 2,
          cy = target.y + target.height / 2;
        const covers =
          cx > guide.x && cx < guide.x + guide.width && cy > guide.y && cy < guide.y + guide.height;
        return !covers && guide.y >= 0 && guide.y + guide.height <= deck.y;
      })
      .toBe(true);
    await page.locator('#training-locate').click();
    await expect(page.locator('#goal-details')).toHaveClass(/training-focus/);
    expect(
      await page.locator('#training-spotlight').evaluate((e) => getComputedStyle(e).pointerEvents),
    ).toBe('none');
    await page.locator('#goal-details').click();
    await expect(page.locator('#mission-goals')).toBeVisible();
    await page.screenshot({ path: `test-results/screens/tutorial-${width}.png` });
  });
