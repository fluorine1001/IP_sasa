import { expect, it } from 'vitest';
import { blankStage } from '../src/stages/factory';
import { reservationDefaults } from '../src/screens/flight/reservation-defaults';
import { firstChangeTime } from '../src/world/first-change';
import type { RoutePlan } from '../src/world/types';
it('new ignition waits for an apsis and its cut keeps a separate duration', () => {
  const s = blankStage(),
    p: RoutePlan = {
      launch: { x: 1, y: 0 },
      impulses: [],
      engineCommands: [
        { id: 'light', actorId: 'craft', time: 2, throttle: 1 },
        { id: 'cut', actorId: 'craft', time: 2.3, throttle: 0 },
      ],
    };
  reservationDefaults(s, p, 'light', 'ignite');
  reservationDefaults(s, p, 'cut', 'stop');
  expect(p.engineCommands![0].at).toBe('apoapsis');
  expect(p.engineCommands![1].ref).toBe('light');
  expect(p.engineCommands![1].delay).toBeGreaterThanOrEqual(0);
});
it('a launch window edit invalidates the record from launch', () => {
  const a: RoutePlan = {
    launch: { x: 1, y: 0 },
    impulses: [],
    launchHold: { at: 'phase', atAngle: 20, phaseTarget: 'moon' },
  };
  expect(firstChangeTime(a, { ...a, launchHold: { ...a.launchHold!, atAngle: 21 } })).toBe(0);
});
it('event display times do not certify state beyond a changed predecessor', () => {
  const a: RoutePlan = {
    launch: { x: 1, y: 0 },
    impulses: [{ id: 'p', time: 1, vector: { x: 1, y: 0 }, at: 'after', ref: 'launch', delay: 2 }],
  };
  const b = structuredClone(a);
  b.impulses[0].vector.x = 2;
  expect(firstChangeTime(a, b, { launch: 8 })).toBe(10);
  const unchanged = structuredClone(a);
  unchanged.impulses[0].time = 100;
  expect(firstChangeTime(a, unchanged, { launch: 8 })).toBeUndefined();
});

it('an open orbit observed in a moving frame chooses a target event', () => {
  const s = blankStage();
  const target = s.bodies[0];
  s.goals[0].condition = {
    kind: 'compare',
    left: { kind: 'metric', metric: 'distance', targetId: target.id },
    operator: 'lte',
    right: { kind: 'constant', value: 1 },
  };
  const p: RoutePlan = {
    launch: { x: 0, y: 0 },
    impulses: [],
    engineCommands: [{ id: 'light', actorId: 'craft', time: 1, throttle: 1 }],
  };
  reservationDefaults(s, p, 'light', 'ignite', { launch: { time: 0, bound: false } });
  expect(p.engineCommands![0].at).toBe('near');
  expect(p.engineCommands![0].phaseTarget).toBe(target.id);
});

it('a standalone turn keeps the explicitly chosen time when no ignition follows', () => {
  const s = blankStage(),
    p: RoutePlan = {
      launch: { x: 1, y: 0 },
      impulses: [],
      engineCommands: [
        { id: 'turn', actorId: 'craft', time: 6, heading: { frame: 'prograde', angle: 0 } },
      ],
    };
  reservationDefaults(s, p, 'turn', 'turn');
  expect(p.engineCommands![0].time).toBe(6);
  expect(p.engineCommands![0].at).toBeUndefined();
});
