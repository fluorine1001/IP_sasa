import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseStage } from '../src/stages/validation';
import { execute } from '../src/world/engine';
import { previousInOrder } from '../src/world/event-schedule';
import { hasLinks, unchainPlan } from '../src/stages/unchain';

const booster = parseStage(
  JSON.parse(readFileSync('data/stages/828dda53-5ef3-4326-b415-96c2937b8352.json', 'utf8')),
);

// The booster's earlier timed reference (launch Δv, then a turn placed just after it): the
// mission's own reference now cuts on orbit heights, so these order checks keep this copy.
const timed = JSON.parse(readFileSync('tests/fixtures/booster-timed-plan.json', 'utf8'));

describe('the plan runs in timeline order', () => {
  it('names the reservation just ahead on the same craft', () => {
    const plan = timed;
    expect(previousInOrder(plan, 'c1a')).toBe('c0');
    expect(previousInOrder(plan, 'c0')).toBeUndefined();
  });

  it('a placed turn waits for a separation that came late', () => {
    const plan = structuredClone(timed);
    // A longer launch burn: the separation at its end comes after the turn's placed time.
    plan.launchDv = (plan.launchDv ?? 0) * 1.3;
    const run = execute(booster, plan);
    const sep = run.firedAt?.c0;
    expect(sep).toBeGreaterThan(0.5);
    // The turn (placed at 0.5 s) began only once the separation had acted.
    const turnDone = run.firedAt?.c1a;
    expect(turnDone).toBeGreaterThanOrEqual(sep!);
  });

  it('reference plans hold no reservation-to-reservation links and still win', () => {
    for (const plan of booster.referencePlans) {
      expect(hasLinks(plan)).toBe(false);
      expect(execute(booster, plan).status).toBe('won');
    }
  });

  it('turns an older linked plan into placed times that fly the same', () => {
    const plan = structuredClone(booster.referencePlans[0]);
    const turn = plan.engineCommands!.find((c) => c.id === 'c1a')!;
    turn.at = 'after';
    turn.ref = 'c0';
    turn.delay = 0;
    expect(hasLinks(plan)).toBe(true);
    const flat = unchainPlan(booster, plan);
    expect(hasLinks(flat)).toBe(false);
    expect(execute(booster, flat).status).toBe('won');
  });
});
