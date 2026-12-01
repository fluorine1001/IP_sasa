import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { tutorialMotion } from '../src/screens/tutorial/motion';
import { planHas, stepDone } from '../src/screens/tutorial/checks';
import { parseStage } from '../src/stages/validation';
import { execute } from '../src/world/engine';
import { defaultPlan } from '../src/stages/default-plan';
import { unchainPlan } from '../src/stages/unchain';
import { lessonOrder } from '../src/screens/tutorial/hub';
import type { RoutePlan } from '../src/world/types';

const lessons = lessonOrder(
  readdirSync('data/stages')
    .map((f) => JSON.parse(readFileSync('data/stages/' + f, 'utf8')))
    .filter((s) => s.track === 'tutorial')
    .map((s) => parseStage(s)),
);
const campaignScenes = readdirSync('data/stages')
  .map((f) => JSON.parse(readFileSync('data/stages/' + f, 'utf8')))
  .filter((s) => s.track !== 'tutorial')
  .flatMap((s) => s.bodies.map((b: { id: string }) => b.id));

it('panel settles faster without shortening the spotlight expansion', () => {
  expect(tutorialMotion(1400).settle).toBeGreaterThan(0.85);
  expect(tutorialMotion(1850).settle).toBe(1);
  expect(tutorialMotion(1850).expand).toBeLessThan(0.5);
});

// User, 2026-12-01: the tutorial borrowed an existing stage; it must be its own lessons that
// teach every rocket control, in steps that are easy to follow — and at most two lessons,
// the whole system split between them.
describe('튜토리얼 과정', () => {
  it('본편 장면을 빌리지 않은 훈련 2개가 순서대로 있다', () => {
    expect(lessons.map((s) => s.tutorial!.lesson)).toEqual([1, 2]);
    for (const s of lessons)
      for (const b of s.bodies) expect(campaignScenes, s.title).not.toContain(b.id);
  });

  it('로켓 조작 기능을 모두 한 번 이상 직접 해 보게 한다', () => {
    const asked = new Set(
      lessons.flatMap((s) =>
        s.tutorial!.steps.map((st) =>
          st.check ? Object.entries(st.check)[0].join(':') : 'action:' + st.id,
        ),
      ),
    );
    for (const control of [
      'action:goals',
      'action:launch',
      'action:pause',
      'action:rate',
      'action:follow',
      'action:choose-time',
      'action:edit',
      'action:move',
      'action:observe',
      'action:records',
      'action:replay',
      'action:seek',
      'action:copy',
      'action:single-change',
      'action:compare',
      'plan:launch-burn',
      'plan:launch-angle',
      'plan:launch-hold',
      'plan:removed-start',
      'plan:ignite',
      'plan:stop-length',
      'plan:stop-speed',
      'plan:stop-orbit',
      'plan:turn',
      'plan:turn-prograde',
      'plan:turn-retrograde',
      'plan:turn-outward',
      'plan:separate',
      'plan:ignite-after-separate',
      'plan:deploy',
      'plan:other-actor',
      'plan:attach-apoapsis',
      'plan:attach-altitude',
      'plan:attach-near',
      'plan:push',
      'plan:push-match',
    ])
      expect(asked, control).toContain(control);
  });

  for (const s of lessons)
    it(`${s.tutorial!.lesson} ${s.title}: 기준 계획은 성공, 시작 계획은 실패, 계획 단계는 이룰 수 있다`, () => {
      const start = unchainPlan(s, structuredClone(s.tutorial!.startPlan ?? defaultPlan(s)));
      const ref = s.referencePlans[0];
      expect(execute(s, ref).status).toBe('won');
      expect(execute(s, start).status).not.toBe('won');
      for (const step of s.tutorial!.steps)
        if (step.check && 'plan' in step.check && !step.passing)
          expect(planHas(step.check.plan, ref, start), step.id).toBe(true);
      // Each lesson ends on its goal.
      expect(s.tutorial!.steps.at(-1)!.check).toEqual({ won: true });
      // A long lesson is told in parts, every step in one, the parts in one run each.
      const parts = s.tutorial!.steps.map((st) => st.part);
      expect(parts.every(Boolean), 'part').toBe(true);
      expect(new Set(parts).size).toBe(parts.filter((p, i) => p !== parts[i - 1]).length);
    });

  it('시작 계획에 있던 예약은 새로 한 조작으로 치지 않는다', () => {
    const start: RoutePlan = {
      launch: { x: 0, y: 0 },
      impulses: [],
      engineCommands: [{ id: 'a', time: 1, actorId: 'craft', throttle: 1 }],
    };
    expect(planHas('ignite', start, start)).toBe(false);
    const plan = structuredClone(start);
    plan.engineCommands!.push({ id: 'b', time: 2, actorId: 'craft', throttle: 1 });
    expect(planHas('ignite', plan, start)).toBe(true);
    expect(planHas('removed-start', { ...start, engineCommands: [] }, start)).toBe(true);
    expect(
      stepDone(
        { id: 'x', label: 'x', check: { action: 'pause' } },
        { plan, start, seen: new Set(['pause']) },
        false,
      ),
    ).toBe(true);
    expect(
      stepDone(
        { id: 'w', label: 'w', check: { won: true } },
        { plan, start, seen: new Set() },
        false,
      ),
    ).toBe(false);
  });
});
