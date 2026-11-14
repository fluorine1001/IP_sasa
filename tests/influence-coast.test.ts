import { expect, it } from 'vitest';
import { emptyStage, newBody } from '../src/stages/factory';
import { createRun, tick } from '../src/world/engine';
import { binaryPair, dynamicView } from '../src/world/dynamics';
import { bodyPosition, bodyVelocity, gravity, influenceBody } from '../src/world/celestial';
import { propagate } from '../src/world/aim';
import { add, sub } from '../src/physics/vector';
it('a coast feels every body: the force is the sum of all pulls, the reference stays named', () => {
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
  let drift = 0;
  for (let i = 0; i < 300; i++) {
    tick(run, stage, 0.01, stage.objects, false);
    const view = dynamicView(stage, run),
      body = view.bodies.find((q) => q.id === b.id)!;
    expect(influenceBody(view, run.position, run.time)?.id).toBe(b.id);
    const actual = sub(run.position, bodyPosition(view, body, run.time)),
      kepler = propagate(b.mu, r0, v0, run.time).r;
    drift = Math.max(drift, Math.hypot(actual.x - kepler.x, actual.y - kepler.y));
  }
  // The far body perturbs the orbit a little: real, small, and not hidden by a boundary.
  expect(drift).toBeGreaterThan(1e-6);
  expect(drift).toBeLessThan(0.05);
});
it('passing between bodies keeps position, velocity and acceleration continuous', () => {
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
    switches = 0,
    pull = gravity(stage, run.position, run.time);
  for (let i = 0; i < 50; i++) {
    const p = { ...run.position },
      v = { ...run.velocity };
    tick(run, stage, 0.01, stage.objects, false);
    expect(Math.hypot(run.position.x - p.x, run.position.y - p.y)).toBeLessThan(0.006);
    expect(Math.hypot(run.velocity.x - v.x, run.velocity.y - v.y)).toBeLessThan(0.006);
    const now = gravity(stage, run.position, run.time);
    expect(Math.hypot(now.x - pull.x, now.y - pull.y)).toBeLessThan(0.002);
    pull = now;
    const id = influenceBody(stage, run.position, run.time)!.id;
    if (id !== previous) switches++;
    previous = id;
  }
  // The readout's reference may change once; the force never jumps.
  expect(switches).toBe(1);
});
