import { expect, it } from 'vitest';
import { blankStage, newObject } from '../src/stages/factory';
import { createRun } from '../src/world/engine';
import { recordBlackbox } from '../src/world/blackbox';
it('a match burn retains the ignition axis when velocity and later heading reverse', () => {
  const s = blankStage(),
    target = newObject('station');
  target.position = { x: 10, y: 0 };
  s.objects = [target];
  const run = createRun(s, {
    launch: { x: 0, y: 0 },
    impulses: [],
    engineCommands: [
      { id: 'light', actorId: 'craft', time: 0, throttle: 1 },
      { id: 'cut', actorId: 'craft', time: 1, throttle: 0, at: 'after', ref: 'light', delay: 1 },
    ],
  });
  run.holding = [{ actorId: 'craft', heading: { frame: 'match', angle: 0, targetId: target.id } }];
  run.rocket!.direction = { x: 1, y: 0 };
  run.velocity = { x: -1, y: 0 };
  run.firedAt = { light: 0 };
  recordBlackbox(run, s);
  expect(run.blackbox!.light.burnDirection).toEqual({ x: 1, y: 0 });
  for (const [speed, remaining] of [
    [-0.2, 0.2],
    [0.2, -0.2],
  ]) {
    delete run.blackbox!.cut;
    run.velocity = { x: speed, y: 0 };
    run.time = 1;
    run.firedAt.cut = 1;
    run.rocket!.direction = { x: -1, y: 0 };
    run.holding = [];
    recordBlackbox(run, s);
    expect(run.blackbox!.cut.remainingAlongBurn).toBeCloseTo(remaining);
  }
});
