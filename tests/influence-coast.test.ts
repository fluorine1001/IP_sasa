import { expect, it } from 'vitest';
import { emptyStage, newBody } from '../src/stages/factory';
import { createRun, tick } from '../src/world/engine';
import { binaryPair, dynamicView } from '../src/world/dynamics';
import { bodyPosition, bodyVelocity, influenceBody } from '../src/world/celestial';
import { propagate } from '../src/world/aim';
import { add, sub } from '../src/physics/vector';
it('an actual coast preserves the relative Kepler orbit while massive bodies move', () => {
  const stage = emptyStage(),
    a = newBody(),
    b = newBody();
  a.mu = 1;
  b.mu = 0.7;
  a.radius = b.radius = 0.05;
  stage.bodies = [a, b];
  binaryPair({ x: 0, y: 0 }, a, b, 3);
  const r0 = { x: 0.4, y: 0 },
    v0 = { x: 0, y: Math.sqrt(b.mu / 0.4) };
  stage.spawn = {
    placed: true,
    position: add(b.position, r0),
    velocity: add(bodyVelocity(stage, b, 0), v0),
  };
  stage.rules.maxTime = 10;
  stage.rules.worldRadius = 100;
  stage.goals = [];
  const run = createRun(stage, { launch: { x: 0, y: 0 }, impulses: [] });
  for (let i = 0; i < 300; i++) {
    tick(run, stage, 0.01, stage.objects, false);
    const view = dynamicView(stage, run),
      body = view.bodies.find((q) => q.id === b.id)!;
    expect(influenceBody(view, run.position, run.time)?.id).toBe(b.id);
    const actual = sub(run.position, bodyPosition(view, body, run.time)),
      expected = propagate(b.mu, r0, v0, run.time).r;
    expect(Math.hypot(actual.x - expected.x, actual.y - expected.y)).toBeLessThan(1e-4);
  }
});
it('crossing a boundary changes the acceleration without teleporting or chattering', () => {
  const stage = emptyStage(),
    a = newBody(),
    b = newBody();
  Object.assign(a, { mu: 1, radius: 0.05, position: { x: -1, y: 0 } });
  Object.assign(b, { mu: 1, radius: 0.05, position: { x: 1, y: 0 } });
  stage.bodies = [a, b];
  stage.goals = [];
  stage.rules.maxTime = 2;
  stage.rules.worldRadius = 100;
  stage.spawn = { placed: true, position: { x: -0.1, y: 2 }, velocity: { x: 0.5, y: 0 } };
  const run = createRun(stage, { launch: { x: 0, y: 0 }, impulses: [] });
  let previous = a.id,
    switches = 0;
  for (let i = 0; i < 50; i++) {
    const p = { ...run.position },
      v = { ...run.velocity };
    tick(run, stage, 0.01, stage.objects, false);
    expect(Math.hypot(run.position.x - p.x, run.position.y - p.y)).toBeLessThan(0.006);
    expect(Math.hypot(run.velocity.x - v.x, run.velocity.y - v.y)).toBeLessThan(0.003);
    const id = influenceBody(stage, run.position, run.time)!.id;
    if (id !== previous) switches++;
    previous = id;
  }
  expect(switches).toBe(1);
});
import { defaultRocket } from '../src/world/rocket';
import { execute } from '../src/world/engine';
import { replayAt } from '../src/world/replay';
import { segmentLength } from '../src/world/hull';
import { plannedChanges, recordedPreviewState, applyChange } from '../src/world/plan-preview';
import { conicOf } from '../src/world/conic';
it.each([false, true])(
  'a recorded finite burn keeps moving-body state and coasts after fuel exhaustion (%s)',
  (exhausted) => {
    const stage = emptyStage(),
      a = newBody(),
      b = newBody();
    a.mu = 1;
    b.mu = 0.7;
    a.radius = b.radius = 0.05;
    stage.bodies = [a, b];
    binaryPair({ x: 0, y: 0 }, a, b, 3);
    stage.rocket = defaultRocket();
    if (exhausted) stage.rocket.parts[0].fuelMass = 0.0001;
    stage.spawn = {
      placed: true,
      position: add(b.position, { x: 0.4, y: 0 }),
      velocity: add(bodyVelocity(stage, b, 0), { x: 0, y: Math.sqrt(b.mu / 0.4) }),
    };
    stage.rules.maxTime = 2;
    stage.rules.worldRadius = 100;
    stage.goals = [];
    const plan = {
      launch: { x: 0, y: 0 },
      impulses: [],
      engineCommands: [
        { id: 'turn', time: 0, actorId: 'craft', direction: { x: 0, y: 1 } },
        { id: 'light', time: 0.8, actorId: 'craft', throttle: 1 },
        {
          id: 'cut',
          time: 0.85,
          actorId: 'craft',
          throttle: 0,
          at: 'after' as const,
          ref: 'light',
          delay: 0.05,
        },
      ],
    };
    const run = execute(stage, plan, true);
    expect(run.firedAt?.cut).toBeCloseTo(0.85);
    const state = (time: number) =>
      recordedPreviewState(stage, replayAt(run.frames!, time, run.plan, segmentLength(stage))!);
    const before = state(0.8 - 1e-6),
      actual = state(0.85),
      calculated = applyChange(stage, before, plannedChanges(plan, stage)[0])!;
    expect(calculated).toBeDefined();
    expect(calculated.time).toBeCloseTo(0.85, 5);
    if (exhausted) expect(calculated.fuel![0]).toBeLessThan(1e-10);
    const expected = conicOf(actual.world!, actual.position, actual.velocity, actual.time)!,
      got = conicOf(calculated.world!, calculated.position, calculated.velocity, calculated.time)!;
    for (const key of ['periapsis', 'apoapsis'] as const)
      expect(Math.abs(got[key] - expected[key])).toBeLessThan(0.01);
  },
);

import { coastUntil } from '../src/world/plan-preview';
it('an apsis event follows the moving centre and retains its world for the next change', () => {
  const stage = emptyStage(),
    a = newBody(),
    b = newBody();
  a.mu = 1;
  b.mu = 0.7;
  a.radius = b.radius = 0.05;
  stage.bodies = [a, b];
  stage.goals = [];
  stage.rules.maxTime = 10;
  binaryPair({ x: 0, y: 0 }, a, b, 3);
  const radius = 0.4,
    speed = 0.8 * Math.sqrt(b.mu / radius),
    axis = 1 / (2 / radius - (speed * speed) / b.mu);
  const from = {
    time: 0,
    position: add(b.position, { x: radius, y: 0 }),
    velocity: add(bodyVelocity(stage, b, 0), { x: 0, y: speed }),
  };
  const after = coastUntil(stage, from, { at: 'periapsis' });
  expect(after).toBeDefined();
  expect(after!.time).toBeCloseTo(Math.PI * Math.sqrt(axis ** 3 / b.mu), 5);
  expect(after!.world).toBeDefined();
});
