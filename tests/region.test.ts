import { expect, it } from 'vitest';
import { blankStage } from '../src/stages/factory';
import { earlyKnobs, planRegion } from '../src/stages/region';
import type { Condition } from '../src/world/conditions';
function fixture() {
  const stage = blankStage();
  stage.rocket = undefined;
  stage.bodies = [];
  stage.objects = [];
  stage.spawn = { position: { x: 0, y: 0 }, velocity: { x: 0, y: 0 } };
  stage.rules.launchLimit = 1;
  stage.rules.maxTime = stage.audit.timeLimit = 0.1;
  const speed = (op: 'gte' | 'lte', v: number): Condition => ({
    kind: 'compare',
    operator: op,
    left: { kind: 'metric', metric: 'speed', targetId: '' },
    right: { kind: 'constant', value: v },
  });
  const band = (lo: number, hi: number): Condition => ({
    kind: 'all',
    children: [speed('gte', lo), speed('lte', hi)],
  });
  stage.goals[0].condition = band(0.4, 0.6);
  stage.goals[0].endTime = 0.1;
  delete stage.goals[0].outcome;
  return { stage, band, plan: { launch: { x: 0.5, y: 0 }, impulses: [] } };
}
it('measures only the connected winning interval, never jumping a failure', () => {
  const { stage, band, plan } = fixture();
  stage.goals[0].condition = { kind: 'any', children: [band(0.4, 0.6), band(0.7, 0.9)] };
  const r = planRegion(stage, plan, { stepShare: 0.01, maxSteps: 40 });
  expect(r.referenceWon).toBe(true);
  const width = r.widths.find((w) => w.key === 'launch.power')!;
  expect(width.low).toBeCloseTo(0.4);
  expect(width.high).toBeCloseTo(0.6);
  expect(width.share).toBeCloseTo(0.2);
  expect(width.passed).toBe(true);
});
it('does not certify an incomplete or failed sample as a successful region', () => {
  const { stage, plan } = fixture();
  const r = planRegion(stage, plan, { maxFlights: 1 });
  expect(r.limited).toBe(true);
  expect(r.widths.every((w) => !w.passed)).toBe(true);
  plan.launch.x = 0.1;
  expect(planRegion(stage, plan).referenceWon).toBe(false);
});
it('omits unavailable launch controls and rejects a zero sampling step', () => {
  const { stage, plan } = fixture();
  stage.rules.launchLimit = 0;
  expect(earlyKnobs(stage, plan)).toEqual([]);
  expect(() => planRegion(stage, plan, { stepShare: 0 })).toThrow();
});

it('publication stops at a proven five-percent lower bound without weakening the threshold', () => {
  const { stage, plan } = fixture();
  const r = planRegion(stage, plan, { stopWhenPassed: true });
  const width = r.widths.find((w) => w.key === 'launch.power')!;
  expect(width.share).toBeCloseTo(0.05);
  expect(width.passed).toBe(true);
  expect(width.censored).toBe(true);
  expect(r.limited).toBe(false);
  expect(r.flights).toBeLessThan(25);
});
