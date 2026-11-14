import { expect, it } from 'vitest';
import { blankStage } from '../src/stages/factory';
import { influenceBody } from '../src/world/celestial';
import { triggerFired, triggerReading, resolveHeading } from '../src/world/heading';
it('an unnamed reading is taken around the body the craft is around at that point', () => {
  const stage = blankStage(),
    p = stage.bodies[0];
  Object.assign(p, { id: 'planet', mu: 1, radius: 1, position: { x: 0, y: 0 } });
  stage.bodies.push({
    ...p,
    id: 'moon',
    mu: 0.01,
    radius: 0.1,
    position: { x: 10, y: 0 },
    motion: { parentId: p.id, radius: 10, phase: 0 },
  });
  const before = triggerReading(stage, { x: 2, y: 0 }, { x: 0.1, y: 0 }, 0);
  const position = { x: 10.2, y: 0 },
    velocity = { x: -0.1, y: 0 };
  const now = triggerReading(stage, position, velocity, 0);
  expect(before.body).toBe('planet');
  expect(now.body).toBe('moon');
  expect(now.height).toBeCloseTo(0.1, 12);
  expect(triggerFired({ at: 'altitude', altitude: 0.2 }, before, now)).toBe(true);
  expect(influenceBody(stage, position, 0)?.id).toBe(now.body);
  expect(resolveHeading(stage, position, velocity, 0, { frame: 'outward', angle: 0 })).toEqual({
    x: 1,
    y: 0,
  });
});
