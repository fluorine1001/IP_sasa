import { test, expect, type Page } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import { enterPlan, setRange, moveSelectedTo } from './helpers';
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

test('튜토리얼은 본편과 다른 훈련 9개를 순서대로 보여 주고 다음 훈련을 표시한다', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: '튜토리얼', exact: true }).click();
  await expect(page.getByRole('heading', { name: '튜토리얼', exact: true })).toBeVisible();
  await expect(page.locator('.tutorial-card')).toHaveCount(9);
  await expect(page.locator('.tutorial-card.next')).toHaveCount(1);
  await expect(page.locator('.tutorial-card').first()).toHaveClass(/next/);
  await page.locator('#continue').click();
  await expect(page.locator('#training-panel')).toContainText('훈련 1');
  await expect(current(page)).toHaveText('성공 조건 확인하기');
  await expect(page.locator('#training-progress')).toHaveText('1 / 7');
});

test('훈련 1: 조작을 하면 안내가 스스로 다음 단계로 넘어가고, 수료 뒤 다음 훈련으로 이어진다', async ({
  page,
}) => {
  test.setTimeout(120000);
  await openLesson(page, 1);
  await page.locator('#goal-details').click();
  await page.locator('#goal-close').click();
  await expect(current(page)).toHaveText('발사 연소 줄이기');
  await expect(page.locator('[data-training-step="goals"]')).toHaveClass(/complete/);
  await page.locator('.timeline-event.fixed').first().click();
  await edit(page, 'launch-dv', lessons[0].referencePlans[0].launchDv);
  await page.locator('[data-close]').click();
  await expect(current(page)).toHaveText('발사하기');
  await page.locator('#launch').click();
  await expect(current(page)).toHaveText('시간 멈추기');
  await page.locator('#pause').click();
  await expect(current(page)).toHaveText('배속 바꾸기');
  await page.locator('#pause').click();
  await setRange(page, '#rate-range', '1');
  await expect(current(page)).toHaveText('시점 바꾸기');
  await page.locator('#follow').click();
  await expect(page.locator('#result')).toContainText(/훈련 완료|임무 완료/, { timeout: 30000 });
  await expect(page.locator('#training-finish')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('orbit-tutorial-completed-v1')))
    .toContain(lessons[0].id);
  expect(await page.evaluate(() => localStorage.getItem('orbit-completed-v1'))).toBeNull();
  await page.locator('#result-next').click();
  await expect(page.locator('#training-panel')).toContainText('훈련 2');
  await expect(current(page)).toHaveText('잘못 놓인 회전 칩 지우기');
});

test('훈련 2: 지우기·시각 고르기·출력·값 바꾸기·옮기기·연소 시간 끄기를 차례로 익힌다', async ({
  page,
}) => {
  test.setTimeout(90000);
  await openLesson(page, 2);
  await page.locator('.timeline-event.turn').first().click();
  await page.locator('[data-remove]').click();
  await expect(current(page)).toHaveText('시간선에서 시각 고르기');
  await setRange(page, '#timeline-time', '0.30');
  await expect(current(page)).toHaveText('출력 예약하기');
  await page.locator('[data-tool="ignite"]').click();
  await expect(current(page)).toHaveText('출력 세기 바꿔 보기');
  await edit(page, 'output', 60);
  await edit(page, 'output', 100);
  await expect(current(page)).toHaveText('칩을 끌어 시각 옮기기');
  await moveSelectedTo(page, 0.35);
  await page.locator('[data-close]').click();
  await expect(current(page)).toHaveText('끄기를 연소 시간으로 예약하기');
  await setRange(page, '#timeline-time', '0.40');
  await page.locator('[data-tool="stop"]').click();
  await page.locator('#command-popover [data-cut="length"]').click();
  await edit(page, 'trigger-delay', 1.9);
  await page.locator('[data-close]').click();
  await expect(current(page)).toHaveText('발사하기');
  await page.locator('#launch').click();
  await expect(page.locator('#result')).toContainText(/훈련 완료|임무 완료/, { timeout: 30000 });
  await expect(page.locator('#training-finish')).toBeVisible();
});

// The plan steps of the other lessons, entered the player's way: every plan step is ticked
// and the reference flight wins.
for (const n of [3, 4, 5, 6, 7, 8])
  test(`훈련 ${n}: 계획 단계가 실제 화면 조작으로 채워지고 기준 계획이 성공한다`, async ({
    page,
  }) => {
    test.setTimeout(150000);
    const stage = lessons[n - 1];
    await openLesson(page, n);
    await enterPlan(page, stage, stage.referencePlans[0]);
    for (const step of stage.tutorial.steps.filter(
      (s: { check?: object }) => s.check && 'plan' in s.check,
    ))
      await expect(page.locator(`[data-training-step="${step.id}"]`)).toHaveClass(/complete/);
    await setRange(page, '#rate-range', '2');
    await page.locator('#launch').click();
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
