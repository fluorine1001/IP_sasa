import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseStage } from '../src/stages/validation';
import { calculatedControls } from '../src/stages/calculated-controls';
import { nudges, planMargin } from '../src/stages/margin';
const stage = () =>
  parseStage(
    JSON.parse(readFileSync('data/stages/919de805-2d96-41aa-b665-3e5a56e7ffc4.json', 'utf8')),
  );
it('only recorded, accurate vacuum changes qualify for calculator input precision', () => {
  const s = stage(),
    p = s.referencePlans[0],
    good = calculatedControls(s, p);
  expect(good.size).toBeGreaterThan(0);
  const light = p.engineCommands!.find((c) => (c.throttle ?? 0) > 0)!;
  expect(good.has(light.id)).toBe(true);
  const coarse = nudges(s, p),
    fine = nudges(s, p, good);
  expect(fine.filter((c) => c.knob.includes('발사'))).toEqual(
    coarse.filter((c) => c.knob.includes('발사')),
  );
  expect(
    fine.filter((c) => c.knob.includes('연소 길이')).every((c) => c.delta.endsWith('0.001초')),
  ).toBe(true);
  for (const b of s.bodies) b.atmosphere = { height: 100, density: 1, scaleHeight: 10 };
  expect(calculatedControls(s, p).size).toBe(0);
});
it('an exhausted audit reports unverified checks rather than a successful result', () => {
  const s = stage(),
    checks = planMargin(s, s.referencePlans[0], { maxMilliseconds: 0 });
  expect(checks.length).toBeGreaterThan(0);
  expect(checks.every((c) => !c.won && c.timeLimited)).toBe(true);
});
