import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseStage } from '../src/stages/validation';
import { execute } from '../src/world/engine';
import { length } from '../src/physics/vector';

const load = (id: string) => parseStage(JSON.parse(readFileSync(`data/stages/${id}.json`, 'utf8')));

// User, 2026-12-03 (human check of 기다렸다 만나기): both cut-offs set to the station's height
// (2.0) used to burn on for ever: the near point stalled short of 2.0 and the craft left the
// map. The burn now stops where the near point stops rising.
it('닿을 수 없는 근점 높이 끄기는 근점이 더 오르지 않는 곳에서 엔진을 끈다', () => {
  const s = load('cc8c1ab8-b6a3-43fd-9165-04b2422abe8d');
  const plan = structuredClone(s.referencePlans[0]);
  for (const c of plan.engineCommands ?? [])
    if (c.id === 'cut' || c.id === 'cut2') (c as { altitude?: number }).altitude = 2;
  const run = execute(s, plan);
  expect(run.status).not.toBe('failed');
  expect(run.firedAt?.cut2).toBeDefined();
  const planet = s.bodies[0];
  const r = length({
    x: run.position.x - planet.position.x,
    y: run.position.y - planet.position.y,
  });
  // Still in a closed orbit near the planet, not thrown out of the map (radius 64).
  expect(r).toBeLessThan(8);
});
