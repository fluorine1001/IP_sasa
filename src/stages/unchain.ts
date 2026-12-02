/*
 * Reservations do not wait on each other (2026-11-18 decision, measured in
 * docs/common-system-plan.md §9). A reservation acts at its own placed time, at an orbital
 * event first met after that time, or when the launch burn ends (burn-out or cut-off, an
 * event of the flight like an apsis). Nothing else ties one to another: since 2026-12-02
 * not even a cut to its ignition as a burn length (user: no linking of ignition and cut,
 * automatic or by hand). A cut is placed at a time or on an event like any reservation.
 *
 * Older plans (and stored player plans) may still chain one reservation to another. This
 * turns each such link into the clock time it actually acted at in a flight of the same
 * plan, so the plan flies the same and reads as placed.
 */
import { execute } from '../world/engine';
import { chainTime } from '../world/chain';
import type { RoutePlan, Stage } from '../world/types';

type Host = { at?: string; ref?: string; delay?: number };
type Command = NonNullable<RoutePlan['engineCommands']>[number];
/** The flight's fixed step: a reservation that follows another acts one step after it. */
const STEP = 0.01;

/** A cut that ends its engine's own ignition after a set length (older plans only). */
export function isBurnLength(plan: RoutePlan, c: Command) {
  return (
    c.throttle === 0 &&
    c.at === 'after' &&
    (plan.engineCommands ?? []).some(
      (l) => l.id === c.ref && l.actorId === c.actorId && (l.throttle ?? 0) > 0,
    )
  );
}

/** "When the launch burn ends": an event of the flight (burn-out or cut-off), like an apsis. */
export function atLaunchEnd(t: Host) {
  return t.at === 'after' && t.ref === 'launch' && !t.delay;
}

function linked(plan: RoutePlan) {
  const out: { id: string; owner: { time: number }; host: Host }[] = [];
  for (const c of plan.engineCommands ?? []) {
    const host = (c.burn ?? c) as Host;
    if (host.ref && !atLaunchEnd(host)) out.push({ id: c.id, owner: c, host });
  }
  for (const m of plan.impulses)
    if (m.ref && !atLaunchEnd(m as Host)) out.push({ id: m.id, owner: m, host: m as Host });
  return out;
}

export function hasLinks(plan: RoutePlan) {
  return linked(plan).length > 0;
}

/** The same plan with every reservation-to-reservation link replaced by a clock time. */
export function unchainPlan(stage: Stage, plan: RoutePlan): RoutePlan {
  if (!hasLinks(plan)) return plan;
  const p = structuredClone(plan);
  let fired: Record<string, number> = {};
  try {
    fired = execute(stage, plan).firedAt ?? {};
  } catch {
    // An unflyable plan still converts, from the planner's own estimates.
  }
  // A rocket's launch is read at the end of a step (a cold-gas one is done at once), and a reservation still tied (a burn length,
  // the launch's end) runs after the clocked ones of the same instant: what followed
  // either is placed one step later, so it still comes after it.
  const stillTied = (ref: string) => {
    const c = plan.engineCommands?.find((x) => x.id === ref);
    return !!c && atLaunchEnd((c.burn ?? c) as Host);
  };
  const lag = (ref: string) => ((ref === 'launch' && stage.rocket) || stillTied(ref) ? STEP : 0);
  for (const { id, owner, host } of linked(p)) {
    if (host.at === 'after') {
      // "N s after that one": it acted at a moment; that moment is its time now.
      // When it really acted. A follower runs in the same instant its predecessor ends
      // (one step later after the launch, which is read at the end of a step); a turn
      // logs when it finished turning, so a turn takes its predecessor's end instead.
      const o = owner as Command;
      const turn =
        (!!o.heading || o.rotate !== undefined || !!o.direction) &&
        o.throttle === undefined &&
        !o.burn;
      const after = fired[host.ref!];
      const due =
        !turn && fired[id] !== undefined
          ? fired[id]
          : after !== undefined
            ? after + (host.delay ?? 0) + lag(host.ref!)
            : chainTime(plan, id);
      owner.time = Math.round(due * 1000) / 1000;
      host.at = undefined;
      host.delay = undefined;
    } else {
      // "the first apsis after that one finished": wait from when that one finished.
      const ref = host.ref!;
      // Armed when that one ended, as the chain did; a turn that followed the same one keeps
      // its place before it by plan order.
      const from = fired[ref] !== undefined ? fired[ref] + lag(ref) : chainTime(plan, ref);
      owner.time = Math.round(from * 1000) / 1000;
      host.delay = undefined;
    }
    host.ref = undefined;
  }
  // A reservation tied to the launch's end keeps its stored time only as its place in the
  // order: make it the moment it really acted, so the timeline order is the flight's.
  for (const c of p.engineCommands ?? [])
    if (atLaunchEnd((c.burn ?? c) as Host) && fired[c.id] !== undefined)
      c.time = Math.round(fired[c.id] * 1000) / 1000;
  return p;
}

/**
 * Moving the launch moves the flight: every clock-placed reservation shifts by `dt`, so a
 * changed launch hold keeps the plan's "seconds after lift-off" intact. An editing rule the
 * player sees happen on the timeline, not a link the flight resolves later.
 */
export function shiftReservations(plan: RoutePlan, dt: number) {
  if (!dt) return;
  const move = (x: { time: number }) =>
    (x.time = Math.max(0, Math.round((x.time + dt) * 1000) / 1000));
  for (const c of plan.engineCommands ?? []) if (!isBurnLength(plan, c)) move(c);
  for (const m of plan.impulses) move(m);
  for (const d of plan.deployments ?? []) move(d);
}
