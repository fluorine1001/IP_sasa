import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseStage } from '../src/stages/validation';
import { execute } from '../src/world/engine';
import { recordTrial } from '../src/world/evidence';
import { eventsFromFrames, triggerFor } from '../src/world/flight-events';

const mission = parseStage(
  JSON.parse(readFileSync('data/stages/87a30e7d-7ffe-4c70-8d9a-258882d5e7cc.json', 'utf8')),
);

describe('flight moments', () => {
  it('reads the launch end, the apoapsis and the descent from a flight', () => {
    const plan = { ...structuredClone(mission.referencePlans[0]), engineCommands: [] };
    const trial = recordTrial(execute(mission, plan, true), 1);
    const events = eventsFromFrames(mission, trial.frames, trial.firedAt?.launch);
    expect(events.map((e) => e.kind)).toEqual(
      expect.arrayContaining(['launch-end', 'apoapsis', 'low']),
    );
    const apo = events.find((e) => e.kind === 'apoapsis')!;
    const launchEnd = events.find((e) => e.kind === 'launch-end')!;
    expect(apo.time).toBeGreaterThan(launchEnd.time);
  });

  it('a reservation dropped on a moment acts there in the same flight', () => {
    const base = { ...structuredClone(mission.referencePlans[0]), engineCommands: [] };
    const trial = recordTrial(execute(mission, base, true), 1);
    const events = eventsFromFrames(mission, trial.frames, trial.firedAt?.launch);
    const apo = events.find((e) => e.kind === 'apoapsis')!;
    const t = triggerFor(apo, events);
    expect(t.time).toBeLessThan(apo.time);
    // A turn put on that apoapsis fires at it (the turn does not change the path).
    const { time, ...trigger } = t;
    const plan = structuredClone(base);
    plan.engineCommands = [
      {
        id: 'x',
        time,
        actorId: 'craft',
        heading: { frame: 'prograde', angle: 0 },
        ...trigger,
      } as NonNullable<typeof plan.engineCommands>[number],
    ];
    const fired = execute(mission, plan).firedAt?.x;
    expect(fired).toBeDefined();
    // A turn logs when it finished turning: it began at the apoapsis, so it ends just after.
    expect(fired! - apo.time).toBeGreaterThan(-0.1);
    expect(fired! - apo.time).toBeLessThan(1.5);
  });

  it('the launch end is a moment of its own (burn-out), not a clock time', () => {
    const t = triggerFor({ time: 0.42, kind: 'launch-end', label: '' }, []);
    expect(t).toMatchObject({ at: 'after', ref: 'launch', delay: 0 });
  });
});
