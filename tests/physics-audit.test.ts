import { describe, expect, it } from 'vitest';
import { blankStage, newBody, newGoal } from '../src/stages/factory';
import { defaultRocket } from '../src/world/rocket';
import { createRun, tick } from '../src/world/engine';
import { length, sub } from '../src/physics/vector';
import type { RoutePlan, Stage } from '../src/world/types';

// Physics audit (2026-11-20): the answers a flight gives must not depend on how the
// display cut time into frames, and a burn must give the rocket equation's speed change.
function orbitStage(): Stage {
  const stage = blankStage();
  const earth = {
    ...newBody(),
    id: 'earth',
    name: '지구',
    radius: 1,
    mu: 1,
    position: { x: 0, y: 0 },
  };
  stage.bodies = [earth];
  stage.launchBodyId = undefined;
  // A circular orbit at r = 2 (speed √(μ/r)).
  stage.spawn = { position: { x: 2, y: 0 }, velocity: { x: 0, y: Math.sqrt(1 / 2) } };
  stage.rocket = defaultRocket();
  stage.rules.launchLimit = 1;
  stage.rules.maxTime = 40;
  stage.goals = [
    {
      ...newGoal(),
      endTime: 40,
      condition: {
        kind: 'compare',
        left: { kind: 'constant', value: 0 },
        operator: 'gt',
        right: { kind: 'constant', value: 1 },
      },
    },
  ];
  return stage;
}
const plan: RoutePlan = {
  launch: { x: 0, y: 0 },
  impulses: [],
  engineCommands: [
    { id: 'go', time: 1.003, actorId: 'craft', throttle: 0.6 },
    { id: 'off', time: 2.517, actorId: 'craft', throttle: 0 },
  ],
};
function fly(frame: number) {
  const stage = orbitStage();
  const run = createRun(stage, plan);
  run.rocket!.airborne = true;
  run.rocket!.direction = { x: 0, y: 1 };
  for (let t = 0; t < 8 - 1e-9; t += frame) tick(run, stage, Math.min(frame, 8 - t));
  return run;
}

describe('물리 감사', () => {
  it('추진 중에도 화면 프레임 길이가 결과를 바꾸지 않는다 (추력은 적분기 안에서)', () => {
    const a = fly(1 / 60),
      b = fly(1 / 23),
      c = fly(0.1);
    expect(length(sub(a.position, b.position))).toBeLessThan(1e-6);
    expect(length(sub(a.position, c.position))).toBeLessThan(1e-6);
    expect(length(sub(a.velocity, c.velocity))).toBeLessThan(1e-6);
  });
  it('무추진 원궤도는 뉴턴·케플러대로 주기 2π√(r³/μ)에 제자리로 돌아온다', () => {
    const stage = orbitStage();
    const run = createRun(stage, { launch: { x: 0, y: 0 }, impulses: [], engineCommands: [] });
    run.rocket!.airborne = true;
    const start = { ...run.position },
      r0 = length(run.position);
    void r0;
    const period = 2 * Math.PI * Math.sqrt(8);
    for (let t = 0; t < period - 1e-9; t += 0.05) tick(run, stage, Math.min(0.05, period - t));
    expect(length(sub(run.position, start))).toBeLessThan(2e-3);
  });
});
