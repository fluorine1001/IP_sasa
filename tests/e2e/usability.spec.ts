import { setRange, openMission, ATMOSPHERE_MISSION } from './helpers';
import { test, expect } from '@playwright/test';
test('전체 화면은 설정·화면에서 켜고 끄며 단추 이름도 바뀐다', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '설정', exact: true }).click();
  await page.locator('[data-tab="video"]').click();
  const b = page.locator('#fullscreen-toggle');
  await b.click();
  await expect(b).toHaveText('창으로');
  await expect(b).toHaveAttribute('aria-pressed', 'true');
  await b.click();
  await expect(b).toHaveText('전체 화면으로');
});
async function tutorial(page: import('@playwright/test').Page) {
  await page.goto('/');
  await page.locator('#tutorials').click();
  await page.locator('[data-lesson="0"]').click();
}
test('게임 설명은 선택되지 않고 입력창의 편집은 유지한다', async ({ page }) => {
  await tutorial(page);
  const title = page.locator('#training-current b');
  await title.dblclick();
  expect(await page.evaluate(() => getSelection()?.toString())).toBe('');
  const r = (await title.boundingBox())!;
  await page.mouse.move(r.x + 2, r.y + 5);
  await page.mouse.down();
  await page.mouse.move(r.x + r.width - 2, r.y + 5, { steps: 8 });
  await page.mouse.up();
  expect(await page.evaluate(() => getSelection()?.toString())).toBe('');
  await setRange(page, '#timeline-time', '3.25');
  await expect(page.locator('#timeline-time')).toHaveValue('3.25');
  expect(await page.locator('#timeline-time').evaluate((e) => getComputedStyle(e).userSelect)).toBe(
    'text',
  );
});
test('강조는 잠시 뒤 사라지고 전체 단계 목록은 패널 안에서만 펼쳐진다', async ({ page }) => {
  await tutorial(page);
  await expect(page.locator('#training-spotlight')).toBeHidden({ timeout: 5000 });
  const before = (await page.locator('#training-panel').boundingBox())!;
  await page.locator('.training-all > summary').click();
  const after = (await page.locator('#training-panel').boundingBox())!;
  expect(after.height).toBeGreaterThan(before.height);
  expect(after.y).toBeGreaterThanOrEqual(0);
  const deck = (await page.locator('.flight-deck').boundingBox())!;
  expect(after.y + after.height).toBeLessThanOrEqual(deck.y + 2);
  await expect(page.locator('[data-training-step="goals"]')).toHaveClass(/current/);
});
test('패널 본문을 끌어 발사 패널 위에 놓고 최소화·복원할 수 있다', async ({ page }) => {
  await tutorial(page);
  await expect(page.locator('#training-spotlight')).toBeHidden({ timeout: 5000 });
  const panel = page.locator('#training-panel'),
    r = (await panel.boundingBox())!;
  const deck = (await page.locator('.flight-deck').boundingBox())!;
  await page.mouse.move(r.x + 100, r.y + 120);
  await page.mouse.down();
  await page.mouse.move(r.x + 30, deck.y + 50, { steps: 8 });
  await page.mouse.up();
  const moved = (await panel.boundingBox())!;
  expect(moved.y + moved.height).toBeGreaterThan(deck.y);
  await page.locator('#training-minimize').click();
  expect((await panel.boundingBox())!.height).toBeLessThan(60);
  await expect(page.locator('#training-minimize')).toHaveAttribute(
    'aria-label',
    '실습 패널 펼치기',
  );
  await page.locator('#training-minimize').click();
  await expect(page.locator('#training-current')).toBeVisible();
});
test('예약 삭제는 표식 위 팝업에 있고 출력·방향은 그림으로 편집한다', async ({ page }) => {
  await page.goto('/');
  await page.locator('#start').click();
  await openMission(page, ATMOSPHERE_MISSION);
  await page.locator('#separate').click();
  const popup = (await page.locator('#command-popover').boundingBox())!;
  const marker = (await page.locator('.timeline-event.separate').boundingBox())!;
  expect(popup.y + popup.height).toBeLessThanOrEqual(marker.y + 8);
  await expect(page.locator('#command-popover input[type="number"]')).toHaveCount(0);
  await page.locator('[data-remove]').click();
  await page.locator('#engine').click();
  await page.locator('[data-edit="output"]').fill('25');
  await expect(page.locator('#command-popover')).toContainText('25%');
  // Before any stage is dropped the stage stack and the one-choice actor list are not shown.
  await expect(page.locator('#command-popover .actor-diagram')).toHaveCount(0);
  await expect(page.locator('#command-popover [data-edit="actor"]')).toHaveCount(0);
  await page.locator('[data-close]').click();
  await page.locator('[data-tool="turn"]').click();
  const svg = page.locator('#command-popover .dir-dial[data-dial-for="rotate"] svg');
  const dial = (await svg.boundingBox())!;
  expect(dial.width).toBeGreaterThan(150);
  // The dial's centre is the craft; up is the nose. Equal offsets right and up: 45° clockwise.
  const cx = dial.x + (84 / 168) * dial.width,
    cy = dial.y + (74 / 148) * dial.height;
  await page.mouse.click(cx + 30, cy - 30);
  // About 45° clockwise (the card can still be settling as the click lands).
  await expect
    .poll(async () =>
      Number(await page.locator('#command-popover [data-edit="rotate"]').inputValue()),
    )
    .toBeLessThan(-38);
  expect(
    Number(await page.locator('#command-popover [data-edit="rotate"]').inputValue()),
  ).toBeGreaterThan(-52);
  await page.screenshot({ path: 'test-results/screens/visual-direction-control.png' });
});
test('계획 버튼 경계에 마우스를 놓아도 버튼 위치가 반복 변하지 않는다', async ({ page }) => {
  await page.goto('/');
  await page.locator('#start').click();
  await openMission(page, ATMOSPHERE_MISSION);
  const b = page.locator('#launch'),
    r = (await b.boundingBox())!;
  await page.mouse.move(r.x + 1, r.y + r.height / 2);
  const positions = await b.evaluate(async (e) => {
    const result: number[] = [];
    for (let i = 0; i < 12; i++) {
      result.push(e.getBoundingClientRect().y);
      await new Promise(requestAnimationFrame);
    }
    return result;
  });
  expect(Math.max(...positions) - Math.min(...positions)).toBeLessThan(0.5);
});
