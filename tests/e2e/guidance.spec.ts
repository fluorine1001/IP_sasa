import { test, expect } from '@playwright/test';
import { openMission } from './helpers';

test('예약 한도에 도달한 단 분리 버튼은 유휴 갱신 중 활성 상태를 왕복하지 않는다', async ({
  page,
}) => {
  // 부스터의 귀환: a two-stage rocket with one separation to reserve.
  await page.goto('/');
  await page.locator('#start').click();
  await openMission(page, '828dda53-5ef3-4326-b415-96c2937b8352');
  const separate = page.locator('[data-tool="separate"]');
  // Use the real palette limit so repeated HUD updates exercise both callers.
  while (await separate.isEnabled()) await separate.click();
  const changes = await separate.evaluate(async (button) => {
    let count = 0;
    const observer = new MutationObserver((records) => {
      count += records.filter((r) => r.attributeName === 'disabled').length;
    });
    observer.observe(button, { attributes: true, attributeOldValue: true });
    await new Promise((resolve) => setTimeout(resolve, 900));
    observer.disconnect();
    return count;
  });
  expect(changes).toBe(0);
  await expect(separate).toBeDisabled();
});
