import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseStage } from '../src/stages/validation';
import { execute } from '../src/world/engine';
import { noseRelative } from '../src/stages/nose-relative';

// 앞선 정거장 따라잡기 with its earlier one-turn, one-short-burn plan (the mission's own
// reference now uses two burns cut on orbit heights).
const single = JSON.parse(readFileSync('tests/fixtures/chase-single-burn-plan.json', 'utf8'));
const chase = parseStage(
  JSON.parse(readFileSync('data/stages/1e0d4c42-347c-45b3-887b-4dee0562498b.json', 'utf8')),
);

describe('older directions restated from the nose', () => {
  it('turns an orbit-frame turn into the angle the hull really turned, flying the same', () => {
    const plan = structuredClone(single);
    const turn = plan.engineCommands!.find((c: { rotate?: number }) => c.rotate !== undefined)!;
    const rotate = turn.rotate!;
    delete turn.rotate;
    turn.heading = { frame: 'retrograde', angle: 0 };
    expect(execute(chase, plan).status).toBe('won');
    const now = noseRelative(chase, plan);
    const back = now.engineCommands!.find((c) => c.id === turn.id)!;
    expect(back.heading).toBeUndefined();
    expect(Math.abs(back.rotate! - rotate)).toBeLessThan(1);
    expect(execute(chase, now).status).toBe('won');
  });

  it('turns a map-fixed push into an angle and keeps its size', () => {
    const plan = {
      launch: { x: 0, y: 0 },
      impulses: [{ id: 'm', time: 1, vector: { x: 0, y: 0.05 } }],
    };
    const now = noseRelative(chase, plan, 'm');
    expect(now.impulses[0].rotate).toBeTypeOf('number');
    expect(now.impulses[0].magnitude).toBeCloseTo(0.05);
  });
});
