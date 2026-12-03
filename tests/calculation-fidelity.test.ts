import { it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { parseStage } from '../src/stages/validation';
import { execute } from '../src/world/engine';
import {
  previewStates,
  recordedPreviewState,
  plannedChanges,
  applyChange,
} from '../src/world/plan-preview';
import { replayAt } from '../src/world/replay';
import { segmentLength } from '../src/world/hull';
import { conicOf } from '../src/world/conic';
import { blankStage } from '../src/stages/factory';
import { twoBodyPath } from '../src/world/aim';

const stages = readdirSync('data/stages')
  .map((f) => parseStage(JSON.parse(readFileSync('data/stages/' + f, 'utf8'))))
  .filter((s) => s.track !== 'tutorial');
// Same tolerance for every mission; required counts prevent an empty calculator from passing.
const required: Record<number, number> = {
  2: 1,
  4: 2,
  5: 1,
  8: 1,
  9: 1,
  10: 1,
  12: 1,
  13: 1,
  14: 2,
};
for (const stage of stages)
  it(
    'mission ' + stage.order + ' vacuum changes agree within 1% or 0.01 u',
    () => {
      const plan = stage.referencePlans[0];
      if (!plan) return;
      const run = execute(stage, plan, true);
      const at = (t: number) => {
        const r = replayAt(run.frames!, t, run.plan, segmentLength(stage));
        return r ? recordedPreviewState(stage, r) : undefined;
      };
      const entries = previewStates(
        stage,
        plan,
        (t) => (t <= run.time ? at(Math.max(0, t - 1e-6)) : undefined),
        undefined,
        Object.fromEntries(Object.entries(run.blackbox ?? {}).map(([id, e]) => [id, e.time])),
      );
      let checked = 0;
      for (const entry of entries) {
        // Its cut: tied to the light by `ref`, or (a speed / orbit-height cut) the next one.
        // A cut may sit before its ignition on the timeline (it watches that burn once lit),
        // so the next one is the first cut that actually fired after this change did.
        const lit = run.firedAt?.[entry.change.id];
        const actor = plan.engineCommands?.find((x) => x.id === entry.change.id)?.actorId;
        const cut =
          plan.engineCommands?.find((c) => c.ref === entry.change.id && c.throttle === 0) ??
          plan.engineCommands
            ?.filter(
              (c) =>
                c.throttle === 0 &&
                c.at !== 'after' &&
                c.actorId === actor &&
                lit !== undefined &&
                (run.firedAt?.[c.id] ?? -1) >= lit,
            )
            .sort((a, b) => run.firedAt![a.id]! - run.firedAt![b.id]!)[0];
        const done = run.firedAt?.[cut?.id ?? entry.change.id];
        if (done === undefined) continue;
        const actual = at(done)!;
        const a = conicOf(stage, entry.state.position, entry.state.velocity, entry.state.time)!;
        const b = conicOf(stage, actual.position, actual.velocity, actual.time)!;
        expect(a.body.id).toBe(b.body.id);
        for (const key of ['periapsis', 'apoapsis'] as const) {
          if (!Number.isFinite(a[key]) || !Number.isFinite(b[key])) expect(a[key]).toBe(b[key]);
          else
            expect(Math.abs(a[key] - b[key]), entry.change.label + ' ' + key).toBeLessThanOrEqual(
              Math.max(0.01, Math.abs(b[key] - b.body.radius) * 0.01),
            );
        }
        checked++;
      }
      expect(checked).toBeGreaterThanOrEqual(required[stage.order] ?? 0);
    },
    20000,
  );
it('equal display times do not let a future turn aim an earlier burn', () => {
  const s = blankStage();
  const plan = {
    launch: { x: 0, y: 0 },
    impulses: [],
    engineCommands: [
      { id: 'aim1', time: 1, actorId: 'craft', heading: { frame: 'outward' as const, angle: 0 } },
      { id: 'light1', time: 1, actorId: 'craft', throttle: 1 },
      {
        id: 'stop1',
        time: 1,
        actorId: 'craft',
        throttle: 0,
        at: 'after' as const,
        ref: 'light1',
        delay: 0.1,
      },
      {
        id: 'aim2',
        time: 1,
        actorId: 'craft',
        heading: { frame: 'retrograde' as const, angle: 0 },
      },
      { id: 'light2', time: 1, actorId: 'craft', throttle: 1 },
      {
        id: 'stop2',
        time: 1,
        actorId: 'craft',
        throttle: 0,
        at: 'after' as const,
        ref: 'light2',
        delay: 0.1,
      },
    ],
  };
  expect(plannedChanges(plan, s).map((c) => c.heading?.frame)).toEqual(['outward', 'retrograde']);
});
it('air and contact terminate the same one-body calculation domain', () => {
  const s = blankStage(),
    b = s.bodies[0];
  Object.assign(b, {
    mu: 1,
    radius: 0.1,
    position: { x: 0, y: 0 },
    atmosphere: { height: 0.3, density: 1, scaleHeight: 0.1 },
  });
  const from = { position: { x: 1, y: 0 }, velocity: { x: -0.1, y: 0 }, time: 0 };
  const path = twoBodyPath(s, from, 10)!;
  expect(path.boundary).toBe('atmosphere');
  expect(Math.hypot(path.at(10).position.x, path.at(10).position.y)).toBeCloseTo(0.4, 7);
  expect(
    applyChange(
      s,
      { ...from, position: { x: 0.2, y: 0 } },
      { id: 'x', time: 0, dv: 0.1, vector: { x: 1, y: 0 }, label: 'test' },
    ),
  ).toBeUndefined();
  delete b.atmosphere;
  expect(twoBodyPath(s, from, 10)?.boundary).toBe('contact');
});
