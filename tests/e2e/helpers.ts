import { toControls } from '../fixtures/to-controls';
import { unchainPlan } from '../../src/stages/unchain';
import { expect, type Page } from '@playwright/test';
import { rmSync } from 'node:fs';
import path from 'node:path';

const selectedId = async (page: Page) =>
  (await page.locator('#command-popover').getAttribute('data-id')) ?? '';
import type { RoutePlan, Stage } from '../../src/world/types';

/** Only for fresh UUIDs allocated by a test, never an existing authored stage.
 * Releases are versioned data now; a test must not leave withdrawal files in Git. */
export function removeFixtureStageFiles(id: string) {
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))
    throw Error('Invalid test fixture UUID');
  for (const area of ['stages', 'releases']) {
    const directory = path.resolve('data', area),
      file = path.resolve(directory, id + '.json');
    if (path.dirname(file) !== directory) throw Error('Fixture path outside data');
    rmSync(file, { force: true });
  }
}
/** Set a hand control (a slider) the way a drag would, to an exact value. */
export async function setRange(page: Page, selector: string, n: number | string) {
  await page
    .locator(selector)
    .first()
    .evaluate((e: HTMLInputElement, n) => {
      e.step = 'any';
      e.value = String(n);
      e.dispatchEvent(new Event('input', { bubbles: true }));
      e.dispatchEvent(new Event('change', { bubbles: true }));
    }, n);
}
async function value(page: Page, selector: string, n: number) {
  await page.locator(selector).evaluate((e: HTMLInputElement, n) => {
    e.step = 'any';
    e.value = String(n);
    e.dispatchEvent(new Event('input', { bubbles: true }));
  }, n);
}
async function addRow(page: Page, kind: string) {
  const before = new Set(
    await page
      .locator('.program-command')
      .evaluateAll((rows) => rows.map((r) => r.getAttribute('data-command'))),
  );
  await page.locator('[data-add="' + kind + '"]').click();
  const ids = await page
    .locator('.program-command')
    .evaluateAll((rows) => rows.map((r) => r.getAttribute('data-command')));
  const id = ids.find((id) => !before.has(id));
  expect(id).toBeTruthy();
  return page.locator('.program-command[data-command="' + id + '"]');
}
/** Sets the first matching popover control (a number field before its slider). */
async function edit(page: Page, key: string, n: number | string) {
  const box = page.locator('#command-popover');
  const field = box.locator(`input[type="number"][data-edit="${key}"]`);
  const any = box.locator(`[data-edit="${key}"]`);
  // A control the item does not have (a separation has no delay slider at 0 s).
  if (!(await any.count())) return;
  const target = (await field.count()) ? field.first() : any.first();
  await target.evaluate((e: HTMLInputElement | HTMLSelectElement, v) => {
    if (e instanceof HTMLInputElement) e.step = 'any';
    e.value = String(v);
    e.dispatchEvent(
      new Event(e instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }),
    );
    if (e instanceof HTMLSelectElement) e.dispatchEvent(new Event('input', { bubbles: true }));
  }, n);
}
/** Choose an answer in one of the editor's labelled choices (언제 · 방향 · 발사). */
async function choose(page: Page, kind: string, value: string) {
  const button = page.locator(`#command-popover [data-seg-pick="${kind}"][data-value="${value}"]`);
  if (await button.count()) return button.click();
  const select = page.locator(`#command-popover select[data-pick="${kind}"]`);
  if (await select.count()) await select.selectOption(value);
}
async function press(page: Page, selector: string) {
  const b = page.locator('#command-popover ' + selector).first();
  // A long item editor scrolls; the button is pressed where it is.
  if (await b.count()) await b.evaluate((e: HTMLElement) => e.click());
}
/**
 * Δv plans (burns, triggers, chains) through the timeline and its item popover, the
 * way a player builds them: each reservation is placed in the order the plan runs it
 * and, when it follows another, chained to the one placed just before it.
 */
async function enterEventPlan(page: Page, stage: Stage, plan: RoutePlan) {
  const { chainTime } = await import('../../src/world/chain');
  await page.locator('[data-event="launch"]').click();
  if (stage.rules.launchLimit > 0)
    await edit(
      page,
      'launch-power',
      (Math.hypot(plan.launch.x, plan.launch.y) / stage.rules.launchLimit) * 100,
    );
  if (plan.launchDv !== undefined) await edit(page, 'launch-dv', plan.launchDv);
  if (!stage.rocket && stage.rules.launchLimit > 0) {
    const a = Math.atan2(plan.launch.y, plan.launch.x) - (stage.launchAngle ?? 0);
    await edit(page, 'launch-angle', (Math.atan2(Math.sin(a), Math.cos(a)) * 180) / Math.PI);
  }
  if (plan.launchHold) {
    await choose(page, 'hold', 'phase');
    if (plan.launchHold.phaseTarget) await edit(page, 'hold-target', plan.launchHold.phaseTarget);
    await edit(page, 'hold-angle', plan.launchHold.atAngle);
  }
  await press(page, '[data-close]');
  type Item =
    | { kind: 'engine'; c: NonNullable<RoutePlan['engineCommands']>[number] }
    | { kind: 'push'; c: RoutePlan['impulses'][number] };
  const items: Item[] = [
    ...(plan.engineCommands ?? []).map((c) => ({ kind: 'engine' as const, c })),
    ...plan.impulses.map((c) => ({ kind: 'push' as const, c })),
  ].sort((a, b) => chainTime(plan, a.c.id) - chainTime(plan, b.c.id));
  const ids = new Map<string, string>();
  // Chained items are dropped after the launch burn could end, in run order.
  let slot = 3;
  for (const item of items) {
    const c = item.c as Record<string, any>;
    const trigger = (item.kind === 'engine' ? (c.burn ?? c) : c) as Record<string, any>;
    const tool =
      item.kind === 'push'
        ? 'push'
        : c.burn
          ? 'burn'
          : c.separate
            ? 'separate'
            : c.releasePayload
              ? 'deploy'
              : c.throttle !== undefined
                ? c.throttle > 0
                  ? 'ignite'
                  : 'stop'
                : 'turn';
    // Chained items go in order just after the previous; timed ones at their own time.
    // A cut that is a burn length goes just after its own ignition, so it ties to that one.
    const time =
      tool === 'stop' && trigger.ref && trigger.ref !== 'launch'
        ? chainTime(plan, trigger.ref) + 0.01
        : trigger.ref
          ? slot
          : c.time;
    if (time >= slot) slot = time + 0.05;
    await setRange(page, '#timeline-time', time.toFixed(2));
    await page.locator(`[data-tool="${tool}"]`).click();
    await expect(page.locator('#command-popover')).toBeVisible();
    // The game names new reservations itself: remember which one stands for this item.
    const made = await page
      .locator('.timeline-event[aria-pressed="true"], .timeline-event.selected')
      .first()
      .getAttribute('data-event')
      .catch(() => null);
    if (made) ids.set(c.id, made);
    if (c.actorId && c.actorId !== 'craft') await edit(page, 'actor', c.actorId);
    if (c.burn) {
      await choose(page, 'frame', c.burn.heading.frame);
      if (c.burn.heading.targetId) await edit(page, 'match-target', c.burn.heading.targetId);
    } else if (tool === 'turn' && c.heading) {
      await choose(page, 'frame', c.heading.frame);
      if (c.heading.targetId) await edit(page, 'match-target', c.heading.targetId);
    } else if (item.kind === 'push' && c.heading) {
      await choose(page, 'frame', c.heading.frame);
      if (c.heading.targetId) await edit(page, 'match-target', c.heading.targetId);
    } else if (item.kind === 'push' && c.rotate === undefined) {
      // A fixed map direction (pushes default to the nose now).
      await choose(page, 'frame', 'map');
      await edit(page, 'angle', (Math.atan2(c.vector.y, c.vector.x) * 180) / Math.PI);
    } else if (item.kind === 'push' && c.rotate) await edit(page, 'rotate', c.rotate);
    if (tool === 'turn' && c.direction) {
      await choose(page, 'frame', 'map');
      await edit(page, 'angle', (Math.atan2(c.direction.y, c.direction.x) * 180) / Math.PI);
    }
    // A cut carries its length; any other moment is set as dropping the chip on a timeline
    // mark would (the marks appear after a flight, so tests set the moment directly).
    if (trigger.at === 'after' && trigger.ref !== 'launch')
      await edit(page, 'trigger-delay', trigger.delay ?? 0);
    else if (trigger.at) {
      await page.evaluate(
        ([id, time, t]) =>
          (
            window as unknown as {
              __setMoment: (id: string, time: number, t: Record<string, unknown>) => void;
            }
          ).__setMoment(id as string, time as number, t as Record<string, unknown>),
        [
          await selectedId(page),
          c.time,
          {
            at: trigger.at,
            ref: trigger.ref,
            delay: trigger.delay,
            altitude: trigger.altitude,
            atAngle: trigger.atAngle,
            phaseTarget: trigger.phaseTarget,
            body: (trigger as { body?: string }).body,
          },
        ] as const,
      );
      // A cut by speed / orbit height shows its cut-mode row instead of a moment row.
      await expect(
        page.locator('#command-popover .when-row, #command-popover [data-cut]').first(),
      ).toBeVisible();
    } else if (await page.locator('#command-popover [data-time-readout]').count())
      // Time is moved on the timeline; tests place it directly as a drag would.
      await page.evaluate(
        ([id, time]) =>
          (window as unknown as { __setTime: (id: string, time: number) => void }).__setTime(
            id as string,
            time as number,
          ),
        [await selectedId(page), c.time] as const,
      );
    const heading = c.burn?.heading ?? c.heading;
    if (heading && heading.frame !== 'map') await edit(page, 'tilt', heading.angle);
    if (c.burn) await edit(page, 'dv', c.burn.dv);
    if (item.kind === 'push')
      await edit(page, 'push', c.magnitude ?? Math.hypot(c.vector.x, c.vector.y));
    if (c.throttle) await edit(page, 'output', c.throttle * 100);
    await press(page, '[data-close]');
  }
  await expect(page.locator('#world')).toBeVisible();
}

/** Test-only entry of author verification inputs through actual UI; no solution button. */
export async function enterPlan(page: Page, stage: Stage, plan: RoutePlan) {
  // Players have 회전 · 출력 · 끄기, not Δv burns: older witnesses are entered that way.
  plan = unchainPlan(stage, toControls(stage, plan));
  const eventPlan =
    plan.launchDv !== undefined ||
    !!plan.launchHold ||
    (plan.engineCommands ?? []).some((c) => c.burn || c.heading || (c as { at?: string }).at) ||
    plan.impulses.some((m) => m.at || m.heading);
  void eventPlan;
  // Every plan is entered the player's way: chips on the timeline, values on their cards.
  return enterEventPlan(page, stage, plan);
}

export async function testAuthorPlan(page: Page) {
  const stage = (await page.evaluate(() =>
    JSON.parse(localStorage.getItem('orbit-editor-draft-v2')!),
  )) as Stage;
  await page.locator('#test-stage').click();
  await enterPlan(page, stage, stage.referencePlans[0]);
}

/** Move the selected reservation in time, as dragging its chip on the timeline does. */
export async function moveSelectedTo(page: Page, time: number) {
  const id = (await page.locator('#command-popover').getAttribute('data-id')) ?? '';
  await page.evaluate(
    ([id, time]) =>
      (window as unknown as { __setTime: (id: string, time: number) => void }).__setTime(
        id as string,
        time as number,
      ),
    [id, time] as const,
  );
}
/** Open a campaign mission from the mission list, switching to its chapter first. */
export async function openMission(page: Page, id: string) {
  const card = page.locator(`[data-stage="${id}"]`);
  if (!(await card.isVisible()))
    for (const chapter of await page.locator('[data-chapter]').all()) {
      await chapter.click();
      if (await card.isVisible()) break;
    }
  await card.click();
}
/** The 3-stage atmosphere mission most console tests were written against. */
export const ATMOSPHERE_MISSION = '8bd96b65-4665-436c-b0da-e691771ac9e0';
