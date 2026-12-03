import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseStage } from '../src/stages/validation';
import { execute } from '../src/world/engine';

const load = (id: string) => parseStage(JSON.parse(readFileSync(`data/stages/${id}.json`, 'utf8')));

// User, 2026-12-03: chips do not wait for the one ahead of them.
it('사건을 기다리는 칩 뒤의 칩도 제 시각에 실행된다', () => {
  const s = load('1e0d4c42-347c-45b3-887b-4dee0562498b');
  const run = execute(s, {
    launch: { x: 0, y: 0 },
    impulses: [],
    engineCommands: [
      // Waits for a pass this close to the station, which never comes.
      {
        id: 'later',
        time: 0.1,
        actorId: 'craft',
        throttle: 1,
        at: 'near',
        altitude: 0.001,
        phaseTarget: 'a3d5fadc-89c0-5395-8bc5-4577127d3bc8',
      },
      { id: 'cut', time: 0.2, actorId: 'craft', throttle: 0, at: 'speed', altitude: 0.1 },
      { id: 'turn', time: 1, actorId: 'craft', rotate: 30 },
    ],
  });
  expect(run.firedAt?.later).toBeUndefined();
  expect(run.firedAt?.turn).toBeLessThan(2);
});

it('속력으로 끄는 칩은 엔진이 켜진 뒤에만 값을 본다', () => {
  // 연료를 남긴 착륙: the cut sits before its ignition and the fall passes its speed first.
  const s = load('919de805-2d96-41aa-b665-3e5a56e7ffc4');
  const plan = structuredClone(s.referencePlans[0]);
  const cut = plan.engineCommands!.find((c) => c.throttle === 0 && c.at === 'speed')!;
  cut.altitude = 0.08;
  const run = execute(s, plan);
  const light = plan.engineCommands!.find((c) => c.throttle === 1)!;
  expect(run.firedAt![cut.id]).toBeGreaterThan(run.firedAt![light.id]);
});
