import { expect, it } from 'vitest';
import { blankStage } from '../src/stages/factory';
import {
  bodyAcceleration,
  bodyPosition,
  gravity,
  influenceBody,
  influenceField,
} from '../src/world/celestial';
import { nativeAttraction } from '../src/physics/nonlinear-native';
import { triggerFired, triggerReading } from '../src/world/heading';
const system = (mass = 1e-5) => {
  const stage = blankStage(),
    primary = stage.bodies[0];
  Object.assign(primary, { id: 'primary', mu: 1, radius: 0.01, position: { x: 0, y: 0 } });
  const secondary = {
    ...primary,
    id: 'secondary',
    mu: mass,
    radius: 0.00001,
    motion: { parentId: primary.id, radius: 10, phase: 0 },
  };
  stage.bodies = [primary, secondary];
  return stage;
};
it('every representation sums all pulls; the reference choice ignores listing order', () => {
  for (const mode of ['fixed', 'rails', 'dynamic'] as const) {
    const stage = system(0.2);
    if (mode === 'fixed') {
      stage.bodies[1].position = { x: 10, y: 0 };
      delete stage.bodies[1].motion;
    }
    if (mode === 'dynamic')
      for (const b of stage.bodies) {
        b.position = bodyPosition(stage, b, 0);
        delete b.motion;
        b.dynamic = { velocity: { x: 0, y: 0.1 } };
      }
    for (const position of [
      { x: 2, y: 3 },
      { x: 9.8, y: 0.2 },
      { x: 15, y: -3 },
    ]) {
      const body = influenceBody(stage, position, 0)!;
      const actual = gravity(stage, position, 0);
      const sum = stage.bodies.reduce(
        (s, b) => {
          const f = nativeAttraction(position, bodyPosition(stage, b, 0), b.mu, b.radius * 0.2);
          return { x: s.x + f.x, y: s.y + f.y };
        },
        { x: 0, y: 0 },
      );
      expect(actual.x).toBeCloseTo(sum.x, 12);
      expect(actual.y).toBeCloseTo(sum.y, 12);
      expect(
        influenceBody({ ...stage, bodies: [...stage.bodies].reverse() }, position, 0)?.id,
      ).toBe(body.id);
    }
  }
});
it('small secondaries recover the Laplace exponent without a layout branch', () => {
  const distances = [1e-5, 1e-8].map((mass) => {
    const stage = system(mass),
      field = influenceField(stage, 0);
    let lo = 0.00002,
      hi = 2;
    for (let i = 0; i < 55; i++) {
      const mid = (lo + hi) / 2;
      if (field({ x: 10 + mid, y: 0 })?.body.id === 'secondary') lo = mid;
      else hi = mid;
    }
    const radius = (lo + hi) / 2;
    expect(radius / (10 * mass ** 0.4)).toBeGreaterThan(0.8);
    expect(radius / (10 * mass ** 0.4)).toBeLessThan(1.1);
    return radius;
  });
  expect(Math.log(distances[1] / distances[0]) / Math.log(1e-8 / 1e-5)).toBeCloseTo(0.4, 2);
});
it('an influence crossing does not invent an apsis or an angular event', () => {
  const before = { body: 'a', time: 0, radial: 1, height: 2, angle: -1 };
  const now = { body: 'b', time: 0.01, radial: -1, height: 0.1, angle: 1 };
  expect(triggerFired({ at: 'apoapsis' }, before, now)).toBe(false);
  expect(triggerFired({ at: 'angle', atAngle: 0 }, before, now)).toBe(false);
  expect(triggerFired({ at: 'altitude', altitude: 0.2 }, before, now)).toBe(true);
});
it('height readings follow the shared selector on both sides', () => {
  const stage = system();
  for (const position of [
    { x: 2, y: 0 },
    { x: 10.01, y: 0 },
  ]) {
    const body = influenceBody(stage, position, 0)!;
    const reading = triggerReading(stage, position, { x: -0.1, y: 0 }, 0),
      centre = bodyPosition(stage, body, 0);
    expect(reading.body).toBe(body.id);
    expect(reading.height).toBeCloseTo(
      Math.hypot(position.x - centre.x, position.y - centre.y) - body.radius,
      12,
    );
  }
});
