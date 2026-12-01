import type { RoutePlan, TutorialStep } from '../../app/core';

type EngineCommand = NonNullable<RoutePlan['engineCommands']>[number];

/**
 * What a training step looks for. Pure: the flight screen hands in the plan, the plan the
 * lesson started from, and the controls used and flight events seen so far.
 */
export type LessonFacts = {
  plan: RoutePlan;
  start: RoutePlan;
  /** Controls used on screen and things the flight did ('pause', 'separate', 'landed' …). */
  seen: ReadonlySet<string>;
};

const isNew = (start: RoutePlan, id: string) =>
  !(start.engineCommands ?? []).some((c) => c.id === id) &&
  !start.impulses.some((m) => m.id === id);
const isTurn = (c: EngineCommand) =>
  !!c.heading || c.rotate !== undefined || (!!c.direction && c.throttle === undefined);
const isIgnite = (c: EngineCommand) => !c.separate && !c.releasePayload && (c.throttle ?? 0) > 0;
const isStop = (c: EngineCommand) => c.throttle === 0;
const angleOf = (v: { x: number; y: number }) => Math.atan2(v.y, v.x);

/** Plan features a step can ask for. Only reservations the player added count. */
export function planHas(feature: string, plan: RoutePlan, start: RoutePlan): boolean {
  const added = (plan.engineCommands ?? []).filter((c) => isNew(start, c.id));
  const any = (test: (c: EngineCommand) => boolean) => added.some(test);
  const power = Math.hypot(plan.launch.x, plan.launch.y),
    startPower = Math.hypot(start.launch.x, start.launch.y);
  switch (feature) {
    case 'launch-burn':
      return (plan.launchDv ?? 0) > 0 && plan.launchDv !== start.launchDv;
    case 'launch-power':
      return Math.abs(power - startPower) > 1e-6;
    case 'launch-angle':
      return (
        power > 1e-9 &&
        startPower > 1e-9 &&
        Math.abs(
          Math.atan2(
            Math.sin(angleOf(plan.launch) - angleOf(start.launch)),
            Math.cos(angleOf(plan.launch) - angleOf(start.launch)),
          ),
        ) >
          (0.5 * Math.PI) / 180
      );
    case 'launch-hold':
      return !!plan.launchHold;
    case 'ignite':
      return any(isIgnite);
    case 'stop':
      return any(isStop);
    case 'stop-length':
      return any((c) => isStop(c) && c.at === 'after' && !!c.ref && c.ref !== 'launch');
    case 'stop-speed':
      return any((c) => isStop(c) && c.at === 'speed');
    case 'stop-orbit':
      return any((c) => isStop(c) && (c.at === 'apo-height' || c.at === 'peri-height'));
    case 'turn':
      return any(isTurn);
    case 'turn-self':
      return any((c) => isTurn(c) && c.rotate !== undefined);
    case 'turn-map':
      return any((c) => isTurn(c) && !c.heading && c.rotate === undefined);
    case 'turn-prograde':
    case 'turn-retrograde':
    case 'turn-outward':
    case 'turn-inward':
    case 'turn-match':
      return any((c) => c.heading?.frame === feature.slice(5));
    case 'separate':
      return any((c) => !!c.separate);
    case 'ignite-after-separate': {
      const sep = (plan.engineCommands ?? []).find((c) => c.separate && c.actorId === 'craft');
      return !!sep && any((c) => isIgnite(c) && c.actorId === 'craft' && c.time >= sep.time);
    }
    case 'deploy':
      return any((c) => !!c.releasePayload);
    case 'other-actor':
      return any((c) => c.actorId !== 'craft');
    case 'attach-apoapsis':
    case 'attach-periapsis':
    case 'attach-near':
    case 'attach-altitude':
      return (
        any((c) => c.at === feature.slice(7)) ||
        plan.impulses.some((m) => isNew(start, m.id) && m.at === feature.slice(7))
      );
    case 'attach-launch-end':
      return any((c) => c.at === 'after' && c.ref === 'launch');
    case 'push':
      return plan.impulses.some((m) => isNew(start, m.id));
    case 'push-match':
      return plan.impulses.some((m) => isNew(start, m.id) && m.heading?.frame === 'match');
    case 'removed-start':
      return (start.engineCommands ?? []).some(
        (c) => !(plan.engineCommands ?? []).some((x) => x.id === c.id),
      );
    default:
      return false;
  }
}

export function stepDone(step: TutorialStep, facts: LessonFacts, won: boolean): boolean {
  const check = step.check ?? { action: step.id };
  if ('won' in check) return won;
  if ('plan' in check) return planHas(check.plan, facts.plan, facts.start);
  if ('flight' in check) return facts.seen.has(check.flight);
  return facts.seen.has(check.action);
}
