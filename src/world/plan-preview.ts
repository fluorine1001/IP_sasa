import { celestialEphemeris } from './ephemeris';
import { dynamicView } from './dynamics';
import { calculationBoundary } from './calculation-domain';
import { nativeAttraction, nativeRk4 } from '../physics/nonlinear-native';
import { nextPhysicsBoundary } from './physics-clock';
import { craftCenter } from './craft-center';
import { rocketMass, attitudeRate, turnTowards } from './rocket';
import { craftHull } from './hull';
import type { Run } from './types';
/* The orbit calculator's view of planned speed changes (AGENTS.md exception): the
 * previous flight's recorded state at a command's time, plus the planned Δv, as a
 * two-body orbit. An apsis-triggered burn is applied at that orbit's Kepler apsis.
 * One selected body only; finite thrust uses recorded mass and attitude, without drag or contact.
 * This is a calculation the player reads, never a forecast of the real flight. */
import { launchFraction } from './program';
import { add, dot, length, scale, sub, type Vec } from '../physics/vector';
import { bodyPosition, bodyVelocity, objectVelocity } from './celestial';
import { dominantBody } from './conic';
import {
  apsisFrame,
  resolveHeading,
  triggerFired,
  triggerOf,
  triggerReading,
  watched,
  type Apsis,
  type Heading,
  type TriggerSpec,
  referenceBody,
} from './heading';
import { propagate } from './aim';
import type { RoutePlan, Stage } from './types';

export type PreviewState = {
  position: Vec;
  velocity: Vec;
  time: number;
  direction?: Vec;
  mass?: number;
  fuel?: number[];
  partIndex?: number;
  halfHull?: number;
  world?: Stage;
};
export function recordedPreviewState(stage: Stage, run: Run): PreviewState {
  return {
    world: run.bodies || run.objects ? dynamicView(stage, run) : undefined,
    position: craftCenter(stage, run),
    velocity: run.velocity,
    time: run.time,
    direction: run.rocket?.direction ?? run.attitude,
    mass: run.rocket ? rocketMass(stage, run) : undefined,
    fuel: run.rocket?.fuel,
    partIndex: run.rocket?.partIndex,
    halfHull: run.rocket ? craftHull(stage, run).length / 2 : 0,
  };
}
export type PlannedChange = {
  id: string;
  time: number;
  dv: number;
  heading?: Heading;
  /** A map-fixed push (cold gas without a heading). */
  vector?: Vec;
  /** A relative turn (degrees from the facing as the burn begins). */
  rotate?: number;
  /** The turn reservation a burn's `rotate` came from (it acted before the burn). */
  turnId?: string;
  at?: Apsis;
  trigger?: TriggerSpec;
  label: string;
  /** An engine burn of finite length: integrated, not applied at once. */
  burn?: {
    thrust: number;
    mass: number;
    exhaust: number;
    seconds: number;
    fuel?: number;
    /** Cut when the speed reaches this (about `body`, or relative to `target`), not by time. */
    untilSpeed?: { value: number; target?: string; body?: string };
    /** An orbit cut-off: burn until the far or near end of the orbit reaches a height. */
    untilOrbit?: { at: 'apo-height' | 'peri-height'; value: number; body?: string };
  };
};

/** The craft's planned Δv changes in time order (burns of the craft and cold-gas pushes). */
/**
 * A 출력 … 끄기 pair of the craft as one speed change for the calculator: its length is
 * the cut's delay after the light (or the clock gap), its size the rocket equation on
 * the stage then firing (a fuel ledger, overridden by usable recorded state), its direction the turn held
 * before it. Pairs whose length or stage cannot be read are left out.
 */
function enginePairs(
  stage: Stage | undefined,
  plan: RoutePlan,
  fired?: Record<string, number>,
): PlannedChange[] {
  const config = stage?.rocket;
  const parts = config?.parts;
  if (!config || !parts) return [];
  const all = plan.engineCommands ?? [];
  const craft = all.filter((c) => c.actorId === 'craft' && !c.burn);
  const order = [...craft].sort((a, b) => a.time - b.time);
  // The fuel ledger of the plan, in the order it runs: what each burn starts with is what
  // the burns before it left (the launch burn, earlier burns, dropped stages and payloads).
  const fuel = parts.map((p) => p.fuelMass);
  let index = 0;
  let released = 0;
  const mass = () =>
    (config.payloadMass ?? 0) +
    (config.payloads ?? []).reduce((m, q) => m + q.mass, 0) -
    released +
    parts.slice(index).reduce((m, p, i) => m + p.dryMass + fuel[index + i], 0);
  const burn = (part: number, used: number) => {
    const before = mass();
    const spent = Math.max(0, Math.min(fuel[part], used));
    fuel[part] -= spent;
    return parts[part].exhaustSpeed * Math.log(before / Math.max(1e-12, before - spent));
  };
  // A cut-off on a speed or an orbit height watches whichever burn of the craft is lit, even
  // one that starts after the cut's place on the timeline (engine.ts fireArmedCommands);
  // each cut ends one burn. Pairing follows the same rule, so the map shows what will fly.
  const used = new Set<string>();
  const event = (x: (typeof order)[number]) =>
    x.at === 'speed' || x.at === 'apo-height' || x.at === 'peri-height';
  // The launch: its Δv when set, otherwise its stage burned until the first cut or empty.
  const power = Math.min(1, launchFraction(stage!, plan));
  if (power > 0) {
    const p = parts[0];
    if (plan.launchDv !== undefined)
      burn(0, mass() * (1 - Math.exp(-plan.launchDv / p.exhaustSpeed)));
    else {
      let firstCut = order.find((c) => c.throttle === 0 && c.at !== 'after');
      // An event cut that the last flight fired after its launch had already ended (the
      // stage burned out first) belonged to a later burn, not to the launch.
      const ended = fired?.launch,
        cutAt = firstCut && event(firstCut) ? fired?.[firstCut.id] : undefined;
      if (cutAt !== undefined && ended !== undefined && cutAt > ended + 1e-6) firstCut = undefined;
      if (firstCut) used.add(firstCut.id);
      // An event cut ends the launch burn when its value is reached: the recorded time of
      // the last flight when there is one, else the stage burns out.
      const seconds = !firstCut
        ? Infinity
        : event(firstCut)
          ? (fired?.[firstCut.id] ?? Infinity)
          : Math.max(0, firstCut.time);
      burn(0, ((p.thrust * power) / p.exhaustSpeed) * seconds);
    }
  }
  const out: PlannedChange[] = [];
  let lights = 0;
  for (const c of order) {
    if (c.separate) {
      index++;
      continue;
    }
    if (c.releasePayload) {
      released += config.payloads?.find((q) => q.id === c.releasePayload)?.mass ?? 0;
      continue;
    }
    if (!((c.throttle ?? 0) > 0)) continue;
    const light = c;
    lights++;
    const cut =
      craft.find((x) => x.throttle === 0 && x.at === 'after' && x.ref === light.id) ??
      order.find(
        (x) =>
          x.throttle === 0 &&
          x.at !== 'after' &&
          !used.has(x.id) &&
          (event(x) || x.time > light.time),
      );
    if (!cut) continue;
    used.add(cut.id);
    // A speed cut-off: burn until the speed reaches its value (capped by the fuel).
    const untilSpeed =
      cut.at === 'speed'
        ? { value: cut.altitude ?? 0, target: cut.phaseTarget, body: cut.body }
        : undefined;
    const untilOrbit =
      cut.at === 'apo-height' || cut.at === 'peri-height'
        ? { at: cut.at, value: cut.altitude ?? 0, body: cut.body }
        : undefined;
    const length =
      untilSpeed || untilOrbit
        ? 1e4
        : cut.at === 'after' && cut.ref === light.id
          ? (cut.delay ?? 0)
          : // A cut at a clock time: the burn runs from when the ignition really acted (it may
            // wait for a flight moment) to the cut's time.
            cut.time - (fired?.[light.id] ?? light.time);
    // The turn it follows: the one it is chained to, else the latest turn before it.
    const turn =
      craft.find(
        (x) => x.id === light.ref && (x.heading || x.direction || x.rotate !== undefined),
      ) ??
      order
        .slice(0, order.indexOf(light))
        .reverse()
        .find((x) => x.heading || x.direction || x.rotate !== undefined);
    const part = parts[index];
    if (!part || length <= 0) continue;
    const startMass = mass();
    const availableFuel = fuel[index];
    const dv = burn(index, ((part.thrust * light.throttle!) / part.exhaustSpeed) * length);
    const seconds = length;
    out.push({
      id: light.id,
      time: light.time,
      dv,
      heading: turn?.heading,
      vector: turn?.heading ? undefined : turn?.direction,
      rotate: turn?.rotate,
      turnId: turn?.rotate !== undefined ? turn.id : undefined,
      at: light.at,
      trigger: triggerOf(light),
      label: `출력 ${lights}`,
      burn: {
        thrust: part.thrust * light.throttle!,
        mass: startMass,
        exhaust: part.exhaustSpeed,
        seconds,
        fuel: availableFuel,
        untilSpeed,
        untilOrbit,
      },
    });
  }
  return out;
}
export function plannedChanges(
  plan: RoutePlan,
  stage?: Stage,
  /** When each reservation acted in the last flight of this plan, when known. */
  fired?: Record<string, number>,
): PlannedChange[] {
  const burns = (plan.engineCommands ?? [])
    .filter((c) => c.burn && c.actorId === 'craft')
    .map((c, i) => ({
      id: c.id,
      time: c.time,
      dv: c.burn!.dv,
      heading: c.burn!.heading,
      at: c.burn!.at,
      trigger: triggerOf(c.burn!),
      label: `연소 ${i + 1}`,
    }));
  const pushes = plan.impulses.map((m, i) => ({
    id: m.id,
    time: m.time,
    dv: m.magnitude ?? length(m.vector),
    heading: m.rotate !== undefined ? undefined : m.heading,
    vector: m.heading || m.rotate !== undefined ? undefined : m.vector,
    rotate: m.rotate,
    at: m.at,
    trigger: triggerOf(m),
    label: `추진 ${i + 1}`,
  }));
  return [...burns, ...enginePairs(stage, plan, fired), ...pushes].sort((a, b) => a.time - b.time);
}

/** The two-body apsis state after `from` (radius and speed from energy and angular momentum). */
export function keplerApsis(
  stage: Stage,
  from: PreviewState,
  at: 'apoapsis' | 'periapsis',
  bodyId?: string,
): PreviewState | undefined {
  const body = referenceBody(stage, from.position, from.time, bodyId);
  if (!body || !(body.mu > 0)) return;
  const frame = apsisFrame(stage, from.position, from.velocity, from.time, at, body.id);
  if (!frame) return;
  const centre = bodyPosition(stage, body, from.time),
    bodyV = bodyVelocity(stage, body, from.time);
  const r = sub(from.position, centre),
    v = sub(from.velocity, bodyV);
  const energy = dot(v, v) / 2 - body.mu / length(r),
    h = Math.abs(r.x * v.y - r.y * v.x);
  if (energy >= 0 && at === 'apoapsis') return; // an open orbit has no highest point
  // r² · 2E + 2μ r − h² = 0 → the two apsis radii.
  const a = 2 * energy,
    b = 2 * body.mu,
    c = -h * h;
  const disc = Math.sqrt(Math.max(0, b * b - 4 * a * c));
  const roots = Math.abs(a) < 1e-12 ? [-c / b] : [(-b + disc) / (2 * a), (-b - disc) / (2 * a)];
  const valid = roots.filter((x) => x > 0 && Number.isFinite(x));
  if (!valid.length) return;
  const radius = at === 'apoapsis' ? Math.max(...valid) : Math.min(...valid);
  const speed = h / radius;
  return {
    position: add(centre, scale(frame.outward, radius)),
    velocity: add(bodyV, scale(frame.prograde, speed)),
    // The moment is unknown without propagating; the calculator needs only the state.
    time: from.time,
  };
}

/** Apply a planned change to a state: the Δv in its heading at that state. */
export function applyChange(
  stage: Stage,
  s: PreviewState,
  change: PlannedChange,
): PreviewState | undefined {
  stage = s.world ?? stage;
  const body = dominantBody(stage, s.position, s.time);
  if (!body || calculationBoundary(stage, s.position, s.time, body.id, s.halfHull))
    return undefined;
  if (change.burn && change.burn.seconds > 0) return finiteBurn(stage, s, change, change.burn);
  // A push along the nose (turned `rotate` degrees from it): the nose the record or the last
  // push left; with neither known, the local vertical the craft holds before its first push.
  const nose = () => {
    const n = s.direction ?? sub(s.position, bodyPosition(stage, body, s.time));
    const a = ((change.rotate ?? 0) * Math.PI) / 180,
      l = Math.max(length(n), 1e-12);
    return {
      x: (n.x * Math.cos(a) - n.y * Math.sin(a)) / l,
      y: (n.x * Math.sin(a) + n.y * Math.cos(a)) / l,
    };
  };
  const direction = change.vector
    ? scale(change.vector, 1 / Math.max(length(change.vector), 1e-12))
    : change.rotate !== undefined
      ? nose()
      : change.heading
        ? resolveHeading(stage, s.position, s.velocity, s.time, change.heading)
        : { x: 0, y: 0 };
  // The craft then faces the way it pushed.
  return {
    ...s,
    velocity: add(s.velocity, scale(direction, change.dv)),
    direction: length(direction) > 1e-9 && !s.mass ? direction : s.direction,
  };
}

/**
 * An engine burn as it runs: thrust along the held direction while the stack lightens,
 * under the one body whose sphere the craft is in (the same gravity the flight uses;
 * air is left out). The state at the cut.
 */
function finiteBurn(
  stage: Stage,
  s: PreviewState,
  change: PlannedChange,
  b: NonNullable<PlannedChange['burn']>,
): PreviewState | undefined {
  stage = s.world ?? stage;
  const worldAt = celestialEphemeris(stage, s.time);
  const body = dominantBody(stage, s.position, s.time);
  if (!body) return undefined;
  let p = s.position,
    v = s.velocity,
    t = s.time,
    m = s.mass ?? b.mass;
  const flow = b.thrust / b.exhaust,
    fuel = s.fuel ? [...s.fuel] : undefined;
  const part = s.partIndex ?? 0;
  let remainingFuel = fuel ? fuel[part] : (b.fuel ?? flow * b.seconds);
  let direction =
    s.direction ??
    (change.heading
      ? resolveHeading(stage, p, v, t, change.heading)
      : (change.vector ?? { x: 1, y: 0 }));
  // A relative turn: its target is fixed from where the hull pointed as it began.
  const turned =
    change.rotate !== undefined
      ? (() => {
          const a = (change.rotate! * Math.PI) / 180,
            n = Math.max(Math.hypot(direction.x, direction.y), 1e-12);
          return {
            x: (direction.x * Math.cos(a) - direction.y * Math.sin(a)) / n,
            y: (direction.x * Math.sin(a) + direction.y * Math.cos(a)) / n,
          };
        })()
      : undefined;
  const end = t + b.seconds;
  // The speed a speed cut-off watches: about the body, or relative to its target.
  const speedNow = (pos: Vec, vel: Vec, time: number) => {
    const u = b.untilSpeed!;
    const w = worldAt(time);
    const tb = u.target ? w.bodies.find((q) => q.id === u.target) : undefined,
      to = u.target ? w.objects.find((q) => q.id === u.target) : undefined;
    const ref = tb
      ? bodyVelocity(w, tb, time)
      : to
        ? objectVelocity(w, to, time)
        : bodyVelocity(w, w.bodies.find((q) => q.id === (u.body ?? body.id)) ?? body, time);
    void pos;
    return length(sub(vel, ref));
  };
  const lastSpeed = b.untilSpeed ? speedNow(p, v, t) : 0;
  const orbitNow = (pos: Vec, vel: Vec, time: number) =>
    watched(
      b.untilOrbit!.at,
      triggerReading(worldAt(time), pos, vel, time, undefined, b.untilOrbit!.body ?? body.id),
    ) ?? 0;
  const lastOrbit = b.untilOrbit ? orbitNow(p, v, t) : 0;
  // One burn step of length dt from the current state (the turn, the fuel, the coast).
  const advance = (dt: number) => {
    const base = sub(p, scale(direction, s.halfHull ?? 0));
    const target =
      turned ??
      (change.heading
        ? resolveHeading(worldAt(t), base, v, t, change.heading)
        : (change.vector ?? direction));
    direction = turnTowards(direction, target, attitudeRate(stage, part, fuel) * dt);
    const spent = Math.min(m - 1e-12, remainingFuel, flow * dt);
    remainingFuel = Math.max(0, remainingFuel - spent);
    v = add(v, scale(direction, b.exhaust * Math.log(m / (m - spent))));
    m -= spent;
    if (fuel) fuel[part] -= spent;
    const beforeWorld = worldAt(t),
      beforeBody = beforeWorld.bodies.find((q) => q.id === body.id)!;
    const relativePosition = sub(p, bodyPosition(beforeWorld, beforeBody, t));
    const relativeVelocity = sub(v, bodyVelocity(beforeWorld, beforeBody, t));
    const [r, rv] = nativeRk4(
      (position) => nativeAttraction(position, { x: 0, y: 0 }, body.mu, body.radius * 0.2),
      relativePosition,
      relativeVelocity,
      t,
      dt,
    );
    const afterWorld = worldAt(t + dt),
      afterBody = afterWorld.bodies.find((q) => q.id === body.id)!;
    p = add(bodyPosition(afterWorld, afterBody, t + dt), r);
    v = add(bodyVelocity(afterWorld, afterBody, t + dt), rv);
    t += dt;
  };
  const watch = b.untilSpeed
    ? { now: speedNow, goal: b.untilSpeed.value }
    : b.untilOrbit
      ? { now: orbitNow, goal: b.untilOrbit.value }
      : undefined;
  let last = b.untilSpeed ? lastSpeed : lastOrbit;
  while (t < end - 1e-10) {
    if (watch && remainingFuel <= 1e-12) break;
    if (calculationBoundary(worldAt(t), p, t, body.id, s.halfHull)) return undefined;
    const dt = Math.min(end - t, nextPhysicsBoundary(t) - t);
    const saved = { p, v, t, m, direction, remainingFuel, fuel: fuel ? [...fuel] : undefined };
    advance(dt);
    if (calculationBoundary(worldAt(t), p, t, body.id, s.halfHull)) return undefined;
    if (!watch) continue;
    const now = watch.now(p, v, t);
    if ((last - watch.goal) * (now - watch.goal) <= 0 && last !== now) {
      // The cut falls inside this step: redo it only up to the crossing (as the engine
      // does with its sub-step crossing), so a fast burn does not overshoot by a step. The
      // reading is not linear in time (a "match" burn turns as the relative speed shrinks),
      // so the crossing is found by halving.
      const side = Math.sign(last - watch.goal);
      let lo = 0,
        hi = 1;
      const redo = (share: number) => {
        ({ p, v, t, m, direction, remainingFuel } = saved);
        if (fuel && saved.fuel) fuel.splice(0, fuel.length, ...saved.fuel);
        if (share > 1e-9) advance(dt * share);
        return watch.now(p, v, t);
      };
      for (let i = 0; i < 12; i++) {
        const mid = (lo + hi) / 2;
        if (Math.sign(redo(mid) - watch.goal) === side) lo = mid;
        else hi = mid;
      }
      redo(hi);
      break;
    }
    last = now;
  }
  return {
    ...s,
    position: p,
    velocity: v,
    time: t,
    direction,
    mass: m,
    fuel,
    world:
      stage.bodies.some((b) => b.dynamic) || stage.objects.some((o) => o.dynamic)
        ? worldAt(t)
        : undefined,
  };
}
/**
 * States right after each previewable planned change. `recorded(t)` returns the previous
 * flight's state at time t when the plan up to t is unchanged from that flight, else
 * undefined. A change that follows another planned change can be previewed only when
 * it waits for an apsis (the two-body orbit gives that state without a clock).
 */
export function previewStates(
  stage: Stage,
  plan: RoutePlan,
  recorded: (time: number) => PreviewState | undefined,
  /** State right after launch when no flight is recorded yet (the launch approximation). */
  start?: PreviewState,
  /** When each reservation acted in the recorded flight (its black box). */
  fired?: Record<string, number>,
): { change: PlannedChange; state: PreviewState; before: PreviewState }[] {
  const out: { change: PlannedChange; state: PreviewState; before: PreviewState }[] = [];
  let chain: PreviewState | undefined = recorded(0) ? undefined : start;
  let previous: PlannedChange | undefined;
  for (const planned of plannedChanges(plan, stage, fired)) {
    // A burn after a relative turn that the record saw act: the recorded state it starts
    // from already faces the turned way, so it pushes along that facing (turning it again
    // would count the turn twice, and a facing read mid-turn from the record is coarse).
    let change = planned;
    const turnedAt = planned.turnId ? fired?.[planned.turnId] : undefined;
    if (turnedAt !== undefined && planned.rotate !== undefined && recorded(turnedAt))
      change = { ...planned, rotate: undefined, vector: undefined };
    const prior = previous;
    previous = change;
    let before: PreviewState | undefined;
    // The flight on record already went through this moment with the same plan up to it:
    // the state it really had then is exact (air, contact and all), so the change is
    // added to that, not to a two-body guess of when its event would come.
    const seen = fired?.[change.id];
    const met = seen !== undefined ? recorded(seen) : undefined;
    if (met) {
      const after = applyChange(stage, met, change);
      if (!after) {
        chain = undefined;
        continue;
      }
      out.push({ change, state: after, before: met });
      chain = after;
      continue;
    }
    if (change.at === 'apoapsis' || change.at === 'periapsis') {
      const from = chain ?? recorded(change.time);
      before =
        from &&
        coastUntil(
          stage,
          from,
          { at: change.at },
          undefined,
          change.trigger?.ref ? undefined : change.time,
        );
    } else if (
      change.trigger &&
      (change.at === 'after' ||
        change.at === 'angle' ||
        change.at === 'phase' ||
        change.at === 'near')
    ) {
      // Coast on the two-body orbit until the trigger: from the state right after the
      // previous change ('after' measures from it), or from the record at the arming time.
      const from =
        change.at === 'after'
          ? (prior && change.trigger.ref === prior.id) ||
            (!prior && change.trigger.ref === 'launch')
            ? chain
            : undefined
          : (chain ?? recorded(change.time));
      // A trigger armed by its own time (not chained) only starts waiting then.
      const armedAt = change.trigger.ref ? undefined : change.time;
      before = from && coastUntil(stage, from, change.trigger, prior?.id, armedAt);
    } else if (!chain && change.at !== 'altitude') before = recorded(change.time);
    if (!before) {
      chain = undefined;
      continue;
    }
    const after = applyChange(stage, before, change);
    if (!after) {
      chain = undefined;
      continue;
    }
    out.push({ change, state: after, before });
    chain = after;
  }
  return out;
}

/**
 * Coast a state on the two-body orbit of the body pulling hardest until an event
 * trigger fires ('after': the delay from `from`, which is when `refId` finished;
 * 'angle'/'phase': the angle crossing). Undefined if it does not fire within 600 s.
 */
export function coastUntil(
  stage: Stage,
  from: PreviewState,
  trigger: TriggerSpec,
  refId?: string,
  /** Start waiting only from this time (an item armed by its own clock time). */
  armedAt?: number,
): PreviewState | undefined {
  stage = from.world ?? stage;
  const worldAt = celestialEphemeris(stage, from.time);
  const body = referenceBody(stage, from.position, from.time);
  if (!body || !(body.mu > 0)) return;
  const c0 = bodyPosition(stage, body, from.time),
    w0 = bodyVelocity(stage, body, from.time);
  const r0 = sub(from.position, c0),
    v0 = sub(from.velocity, w0);
  const at = (dt: number): PreviewState => {
    const s = propagate(body.mu, r0, v0, dt);
    const t = from.time + dt;
    const world = worldAt(t),
      currentBody = world.bodies.find((q) => q.id === body.id)!;
    return {
      ...from,
      world: world === stage ? undefined : world,
      position: add(bodyPosition(world, currentBody, t), s.r),
      velocity: add(bodyVelocity(world, currentBody, t), s.v),
      time: t,
    };
  };
  const safe = (s: PreviewState) =>
    !calculationBoundary(worldAt(s.time), s.position, s.time, body.id, from.halfHull);
  if (!safe(from)) return undefined;
  if (trigger.at === 'after') {
    const duration = Math.max(0, trigger.delay ?? 0);
    for (let dt = 0; dt < duration; dt += 0.05) if (!safe(at(dt))) return undefined;
    const result = at(duration);
    return safe(result) ? result : undefined;
  }
  const fired = (a: PreviewState, b: PreviewState) =>
    triggerFired(
      trigger,
      triggerReading(worldAt(a.time), a.position, a.velocity, a.time, trigger.phaseTarget, body.id),
      triggerReading(worldAt(b.time), b.position, b.velocity, b.time, trigger.phaseTarget, body.id),
      refId ? { [refId]: from.time } : undefined,
    );
  const step = 0.05;
  const first = Math.max(0, (armedAt ?? from.time) - from.time);
  // Nothing after the mission ends can be planned for: search no further than its clock.
  const limit = typeof stage.rules.maxTime === 'number' ? stage.rules.maxTime : from.time + 600;
  const horizon = Math.min(first + 600, Math.max(first, limit - from.time));
  for (let dt = 0; dt < first; dt += 0.05) if (!safe(at(dt))) return undefined;
  let prev = at(first);
  if (!safe(prev)) return undefined;
  for (let dt = first + step; dt <= horizon; dt += step) {
    const next = at(dt);
    if (!safe(next)) return undefined;
    if (fired(prev, next)) {
      let lo = dt - step,
        hi = dt;
      for (let i = 0; i < 30; i++) {
        const m = (lo + hi) / 2;
        if (fired(at(lo), at(m))) hi = m;
        else lo = m;
      }
      return at(hi);
    }
    prev = next;
  }
  return undefined;
}
