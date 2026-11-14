import type { Stage, RoutePlan } from '../../world/types';
import type { Blackbox } from '../../world/blackbox';
import { conicOf } from '../../world/conic';
import { aimTargets } from '../../world/aim';
import { previousOf, chainTime } from '../../world/chain';
/** Defaults choose an event category; no answer search or automatic burn size. */
export function reservationDefaults(
  stage: Stage,
  plan: RoutePlan,
  id: string,
  kind: string,
  record?: Blackbox,
) {
  const c = plan.engineCommands?.find((c) => c.id === id);
  if (!c) return;
  const prior = previousOf(plan, id);
  if (kind === 'ignite') {
    c.ref = prior;
    c.at = 'apoapsis';
    delete c.delay;
    const sample = record?.[prior];
    const orbit =
      sample?.position && sample.velocity
        ? conicOf(stage, sample.position, sample.velocity, sample.time)
        : undefined;
    if ((sample?.bound ?? orbit?.bound) === false) {
      const target = aimTargets(stage)[0];
      if (target) {
        c.at = 'near';
        c.phaseTarget = target.id;
        c.altitude = target.radius + 0.5;
      }
    }
  } else if (kind === 'stop') {
    const before = (plan.engineCommands ?? [])
      .filter(
        (v) => v.id !== id && v.actorId === c.actorId && v.time <= c.time && (v.throttle ?? 0) > 0,
      )
      .at(-1);
    c.at = 'after';
    c.ref = before?.id ?? 'launch';
    c.delay = Math.max(0, Math.round((c.time - chainTime(plan, c.ref)) * 1000) / 1000);
  } else if (kind === 'turn') {
    const next = (plan.engineCommands ?? []).find(
      (v) => v.id !== id && v.actorId === c.actorId && v.time >= c.time && (v.throttle ?? 0) > 0,
    );
    if (!next) return;
    c.at = 'after';
    c.ref = next.ref ?? prior;
    c.delay = 0;
    if (c.ref === next?.id) c.ref = 'launch';
    if (next) {
      next.ref = id;
      next.at = next.at ?? 'after';
      if (next.at === 'after') next.delay = 0;
    }
  }
}
