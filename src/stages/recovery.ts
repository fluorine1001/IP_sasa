import { landingBounds, lowestAfterPeak } from '../world/landing';
import { plannedChanges } from '../world/plan-preview';
import { execute } from '../world/engine';
import { triggerReading } from '../world/heading';
import type { Vec } from '../physics/vector';
import { length } from '../physics/vector';
import type { RoutePlan, Run, Stage } from '../world/types';
import { earlyKnobs } from './region';
import { goalMiss } from '../world/goal-miss';
import { flightMisses } from '../world/miss';

/**
 * Author-only measure of learnability, not of tolerance: after a human-sized error in an
 * early input, can a player get back to success by changing ONE later control in human
 * steps, steering only by what the flight screen shows — how many goals were met and the
 * closest approach to the next one ("최근접 … · 기준 …")? Counts flights, never reads the
 * reference plan's values for the correction. Shared by audits; never shown to players.
 */
export type LaterKnob = {
  key: string;
  label: string;
  /** A coarse step: what a drag moves deliberately. */
  step: number;
  /** The fine step of "−/+" (hold to repeat), for the last approach. */
  fine?: number;
  min: number;
  max: number;
  value: number;
  set: (plan: RoutePlan, value: number) => void;
};

/** Every later control a player can retune, with the step a person can deliberately tell apart. */
export function laterKnobs(plan: RoutePlan): LaterKnob[] {
  const out: LaterKnob[] = [];
  const commands = plan.engineCommands ?? [];
  const isLength = (c: (typeof commands)[number]) =>
    c.throttle === 0 &&
    c.at === 'after' &&
    commands.some((l) => l.id === c.ref && (l.throttle ?? 0) > 0);
  commands.forEach((c, i) => {
    const at =
      <T>(f: (x: (typeof commands)[number]) => T) =>
      (p: RoutePlan) =>
        f(p.engineCommands![i]);
    // The launch burn's end has no delay control in the game (it is a moment).
    if (c.at === 'after' && c.delay !== undefined && c.ref !== 'launch') {
      const length = isLength(c);
      out.push({
        key: `${c.id}.delay`,
        label: `${c.id} ${length ? '연소 길이' : '간격'}`,
        step: length ? Math.max(0.001, c.delay * 0.02) : 0.1,
        fine: length ? Math.max(0.001, c.delay * 0.005) : 0.02,
        min: 0,
        max: 1e9,
        value: c.delay,
        set: (p, v) => at((x) => (x.delay = Math.round(v * 1000) / 1000))(p),
      });
    } else if (!c.at && !c.separate)
      out.push({
        key: `${c.id}.time`,
        label: `${c.id} 시각`,
        step: 0.1,
        fine: 0.02,
        min: 0,
        max: 1e9,
        value: c.time,
        set: (p, v) => at((x) => (x.time = Math.round(v * 100) / 100))(p),
      });
    if ((c.at === 'apo-height' || c.at === 'peri-height') && c.altitude !== undefined)
      out.push({
        key: `${c.id}.orbit`,
        label: `${c.id} 끌 ${c.at === 'apo-height' ? '원점' : '근점'} 높이`,
        step: 0.05,
        fine: 0.01,
        min: -1e9,
        max: 1e9,
        value: c.altitude,
        set: (p, v) => at((x) => (x.altitude = Math.round(v * 1000) / 1000))(p),
      });
    if (c.at === 'speed' && c.altitude !== undefined)
      out.push({
        key: `${c.id}.speed`,
        label: `${c.id} 끌 속력`,
        step: 0.01,
        fine: 0.002,
        min: 0,
        max: 1e9,
        value: c.altitude,
        set: (p, v) => at((x) => (x.altitude = Math.round(v * 1000) / 1000))(p),
      });
    if ((c.at === 'altitude' || c.at === 'near') && c.altitude !== undefined)
      out.push({
        key: `${c.id}.altitude`,
        label: `${c.id} 높이`,
        step: 0.02,
        fine: 0.01,
        min: 0,
        max: 1e9,
        value: c.altitude,
        set: (p, v) => at((x) => (x.altitude = v))(p),
      });
    // A turn set from where the nose points (the play model since 2026-12-02): the dial.
    if (c.rotate !== undefined)
      out.push({
        key: `${c.id}.rotate`,
        label: `${c.id} 회전`,
        step: 2,
        fine: 0.5,
        min: -180,
        max: 180,
        value: c.rotate,
        set: (p, v) => at((x) => (x.rotate = Math.round(v * 2) / 2))(p),
      });
    // A chip that waits for a target to be this far ahead.
    if (c.at === 'phase' && c.atAngle !== undefined)
      out.push({
        key: `${c.id}.phase`,
        label: `${c.id} 목표 각도`,
        step: 2,
        fine: 0.5,
        min: -180,
        max: 180,
        value: c.atAngle,
        set: (p, v) => at((x) => (x.atAngle = Math.round(v * 2) / 2))(p),
      });
    const h = c.heading ?? c.burn?.heading;
    if (h && h.frame !== 'match')
      out.push({
        key: `${c.id}.angle`,
        label: `${c.id} 방향`,
        step: 2,
        fine: 0.5,
        min: -180,
        max: 180,
        value: h.angle,
        set: (p, v) =>
          at((x) => {
            const y = x.heading ?? x.burn?.heading;
            if (y) y.angle = Math.round(v * 2) / 2;
          })(p),
      });
    if (c.burn)
      out.push({
        key: `${c.id}.dv`,
        label: `${c.id} Δv`,
        step: Math.max(0.001, c.burn.dv * 0.02),
        min: 0,
        max: 1e9,
        value: c.burn.dv,
        set: (p, v) => at((x) => (x.burn!.dv = Math.round(v * 1000) / 1000))(p),
      });
  });
  plan.impulses.forEach((m, i) => {
    const size = m.magnitude ?? length(m.vector);
    if (size > 0 && m.heading)
      out.push({
        key: `${m.id}.size`,
        label: `${m.id} 크기`,
        step: Math.max(0.001, size * 0.02),
        min: 0,
        max: 1e9,
        value: size,
        set: (p, v) => (p.impulses[i].magnitude = Math.round(v * 1000) / 1000),
      });
    if (m.rotate !== undefined)
      out.push({
        key: `${m.id}.rotate`,
        label: `${m.id} 회전`,
        step: 2,
        fine: 0.5,
        min: -180,
        max: 180,
        value: m.rotate,
        set: (p, v) => (p.impulses[i].rotate = Math.round(v * 2) / 2),
      });
    if (m.heading && m.heading.frame !== 'match')
      out.push({
        key: `${m.id}.angle`,
        label: `${m.id} 방향`,
        step: 2,
        fine: 0.5,
        min: -180,
        max: 180,
        value: m.heading.angle,
        set: (p, v) => (p.impulses[i].heading!.angle = Math.round(v * 2) / 2),
      });
    if (m.at === 'after' && m.delay !== undefined && m.ref !== 'launch')
      out.push({
        key: `${m.id}.delay`,
        label: `${m.id} 간격`,
        step: 0.1,
        min: 0,
        max: 1e9,
        value: m.delay,
        set: (p, v) => (p.impulses[i].delay = Math.round(v * 100) / 100),
      });
    else if (!m.at)
      out.push({
        key: `${m.id}.time`,
        label: `${m.id} 시각`,
        step: 0.1,
        fine: 0.02,
        min: 0,
        max: 1e9,
        value: m.time,
        set: (p, v) => (p.impulses[i].time = Math.round(v * 100) / 100),
      });
  });
  return out;
}

/**
 * What the flight screen shows about progress: goals met, steps met together (a finished
 * step of a goal), then the next goal's closest reading.
 */
export function shownScore(stage: Stage, run: Run): [number, number] {
  const done = stage.goals.filter((g) => run.goals[g.id]?.complete).length;
  const next = stage.goals.find(
    (g) => !run.goals[g.id]?.complete && g.dependsOn.every((d) => run.goals[d]?.complete),
  );
  const steps = next
    ? Object.entries(run.goals[next.id]?.closest ?? {}).filter(
        ([k, v]) => k.endsWith('#joint') && v.distance === 0,
      ).length
    : 0;
  let near = next ? (goalMiss(run.goals[next.id])?.distance ?? Infinity) : 0;
  // A goal with no gauge (pass a gate, reach a body) is read from the result's miss line:
  // how far beyond the target's edge the flight came at its closest.
  if (next && !Number.isFinite(near) && run.frames?.length) {
    const miss = flightMisses(stage, run.goals, run.frames, run.initialPlan ?? run.plan).find(
      (m) => m.goalId === next.id,
    );
    if (miss) near = 1 + miss.gap;
  }
  // A landing goal with no gauge reading: the result screen still prints how it went. A hard
  // touchdown shows how far over the speed limits it came (closer), a flight that never came
  // down shows how low it got after its peak (farther).
  if (next && !Number.isFinite(near) && run.frames?.length && run.status !== 'won') {
    const f = shownSigned(stage, run);
    if (f['land-down'] !== undefined) near = 1 + Math.max(0, f['land-down'], f['land-side'] ?? 0);
    else if (f['land-gap'] !== undefined) near = 2 + Math.max(0, f['land-gap']);
  }
  return [done * 100 + steps, Number.isFinite(near) ? near : Infinity];
}
/**
 * The signed facts the result screen prints for the first missed goal: arrival late (+)
 * or early (−), height and speed above (+) or below (−) the target's, and the offset
 * outward / ahead drawn in the miss figure. A player reasons "late, so earlier" with these.
 */
export function shownSigned(stage: Stage, run: Run): Record<string, number> {
  if (run.status === 'won' || !run.frames?.length) return {};
  const m = flightMisses(stage, run.goals, run.frames, run.initialPlan ?? run.plan)[0];
  if (!m) {
    // A hard landing: the result screen shows the touchdown speeds against their limits.
    if (run.touchdownNormalSpeed === undefined) {
      // Never came down: the screen shows how low it got after its highest point.
      const low = lowestAfterPeak(stage, run);
      return low === undefined ? {} : { 'land-gap': low };
    }
    const part = stage.rocket?.parts[run.rocket?.partIndex ?? 0];
    const bounds = landingBounds(stage, part?.maxLandingSpeed ?? 0.18);
    const out: Record<string, number> = {
      'land-down': run.touchdownNormalSpeed - bounds.normal,
    };
    if (run.touchdownTangentialSpeed !== undefined)
      out['land-side'] = run.touchdownTangentialSpeed - bounds.tangent;
    return out;
  }
  const out: Record<string, number> = { outward: m.outward, ahead: m.ahead };
  if (m.late !== undefined) out.late = m.late;
  if (m.craftHeight !== undefined && m.targetHeight !== undefined)
    out.height = m.craftHeight - m.targetHeight;
  if (m.craftSpeed !== undefined && m.targetSpeed !== undefined && m.targetSpeed > 1e-6)
    out.speed = m.craftSpeed - m.targetSpeed;
  return out;
}
type Seen = {
  won: boolean;
  score: [number, number];
  signed: Record<string, number>;
  /** The reservation the result screen points to ("계획 고치기"): the last change before the miss. */
  cause?: string;
};
/** One flight and what its result screen shows. */
function flown(stage: Stage, plan: RoutePlan): Seen {
  const r = execute(stage, plan, true);
  const miss =
    r.status !== 'won' && r.frames?.length
      ? flightMisses(stage, r.goals, r.frames, r.initialPlan ?? r.plan)[0]
      : undefined;
  // The result screen's "그 전 마지막 예약": the last planned change before the closest pass,
  // or before contact when there was no pass to miss.
  const moment =
    r.status === 'won'
      ? undefined
      : (miss?.time ??
        r.frames?.find((f) => f.status === 'impact' || f.status === 'failed')?.time ??
        r.time);
  const last =
    moment === undefined
      ? undefined
      : plannedChanges(r.initialPlan ?? r.plan, stage)
          .filter((c) => c.id !== 'launch' && c.time <= moment + 1e-9)
          .at(-1);
  return {
    won: r.status === 'won',
    score: shownScore(stage, r),
    signed: shownSigned(stage, r),
    cause: last?.id ?? miss?.cause,
  };
}
/** Two result screens that read the same (no shown fact moved). */
function same(a: Seen, b: Seen) {
  if (a.score[0] !== b.score[0] || Math.abs(a.score[1] - b.score[1]) > 1e-6) return false;
  const keys = new Set([...Object.keys(a.signed), ...Object.keys(b.signed)]);
  for (const k of keys)
    if (
      Math.abs((a.signed[k] ?? NaN) - (b.signed[k] ?? NaN)) > 1e-3 ||
      !(k in a.signed) ||
      !(k in b.signed)
    )
      return false;
  return true;
}
const GIVE_UP = Symbol('give up');
const better = (a: [number, number], b: [number, number]) =>
  a[0] > b[0] || (a[0] === b[0] && a[1] < b[1] - 1e-9);

/**
 * A plain observation-guided search along one control: try one step each way, follow the
 * side the screen says is closer, double the stride while it keeps getting closer, then
 * halve back between the last two. Stops at success or after `budget` flights.
 */
export function steer(
  stage: Stage,
  plan: RoutePlan,
  knob: LaterKnob,
  start: Seen,
  budget = 10,
  /** A one-step probe already flown (k = +1), so it is not paid for twice. */
  seed?: Seen,
  /** Give up after this many flights in a row that brought nothing closer (a person moves on). */
  patience = Infinity,
): {
  won: boolean;
  flights: number;
  best: { plan: RoutePlan; seen: Seen; value: number };
} {
  let flights = 0;
  const cache = new Map<number, Seen>();
  let bestK = 0,
    bestSeen = start,
    stale = 0,
    tracked: string | undefined,
    trackedBest = Infinity;
  const result = (won: boolean) => {
    const plan2 = structuredClone(plan);
    if (bestK) knob.set(plan2, knob.value + bestK * knob.step);
    return {
      won,
      flights,
      best: { plan: plan2, seen: bestSeen, value: knob.value + bestK * knob.step },
    };
  };
  const outside: Seen = { won: false, score: [-1, Infinity], signed: {} };
  const fly = (k: number): Seen => {
    if (cache.has(k)) return cache.get(k)!;
    const value = knob.value + k * knob.step;
    if (value < knob.min || value > knob.max) return outside;
    flights++;
    const p = structuredClone(plan);
    knob.set(p, value);
    const out = flown(stage, p);
    if (typeof process !== 'undefined' && process.env?.STEER_LOG)
      console.log(
        `    fly ${knob.label} k=${k} step=${knob.step} won=${out.won} score=${out.score.map((x) => +x.toFixed(4))} ${JSON.stringify(Object.fromEntries(Object.entries(out.signed).map(([a, b]) => [a, +b.toFixed(4)])))}`,
      );
    cache.set(k, out);
    if (better(out.score, bestSeen.score)) {
      bestSeen = out;
      bestK = k;
      stale = 0;
    } else if (
      tracked &&
      out.signed[tracked] !== undefined &&
      Math.abs(out.signed[tracked]) < trackedBest - 1e-12
    ) {
      // The fact being steered got smaller: progress, even if the gauge has not moved yet.
      trackedBest = Math.abs(out.signed[tracked]);
      stale = 0;
    } else stale++;
    if (stale >= patience) throw GIVE_UP;
    return out;
  };
  try {
    return steerInside();
  } catch (e) {
    if (e === GIVE_UP) return result(false);
    throw e;
  }
  function steerInside() {
    cache.set(0, start);
    if (seed) {
      cache.set(1, seed);
      if (better(seed.score, bestSeen.score)) {
        bestSeen = seed;
        bestK = 1;
      }
    }
    const up = fly(1);
    if (up.won) return result(true);

    // 1) A signed fact that answered the probe: drive it to zero ("late → earlier").
    //    Pick the fact that moved most (relative to its size) and has not yet crossed zero.
    const keys = Object.keys(start.signed).filter(
      (f) => up.signed[f] !== undefined && Math.abs(up.signed[f] - start.signed[f]) > 1e-9,
    );
    // The fact a person steers is the one furthest off on the result screen ("0.42 u 높음"
    // before "0.03초 늦음"), among those the probe moved.
    const fact = keys.sort((a, b) => Math.abs(start.signed[b]) - Math.abs(start.signed[a]))[0];
    if (fact) {
      tracked = fact;
      trackedBest = Math.min(Math.abs(start.signed[fact]), Math.abs(up.signed[fact]));
      const f0 = start.signed[fact],
        slope = up.signed[fact] - f0;
      const dir = -Math.sign(f0) * Math.sign(slope) || 1;
      // A person reads proportion: "one step moved it this much, it is that far off", and
      // jumps about that many steps (then corrects from the two nearest readings). Each
      // jump is capped at 4× the last distance so a flat reading does not fling it away.
      if (Math.abs(slope) > 1e-12) {
        let a = { k: 0, f: f0 },
          b = { k: 1, f: up.signed[fact] };
        for (let i = 0; i < 4 && flights < budget - 3; i++) {
          const raw = b.k - (b.f * (b.k - a.k)) / (b.f - a.f || 1e-12);
          const cap = 4 * Math.max(1, Math.abs(b.k - a.k));
          const next = Math.round(Math.max(b.k - cap, Math.min(b.k + cap, raw)));
          if (next === b.k || next === a.k || cache.has(next)) break;
          const r = fly(next);
          if (r.won) return result(true);
          const f = r.signed[fact];
          if (f === undefined) break;
          // Keep the two readings nearest zero.
          if (Math.abs(a.f) > Math.abs(b.f)) a = b;
          b = { k: next, f };
          if (Math.abs(f) < 1e-12) break;
        }
        // Around the best guess: the neighbours either side.
        const centre = Math.abs(a.f) < Math.abs(b.f) ? a.k : b.k;
        for (const k2 of [centre - 1, centre + 1]) {
          if (flights >= budget - 2) break;
          if (fly(k2).won) return result(true);
        }
      }
      // Expand until the fact changes sign (or success), then halve between the two sides.
      let lo = 0,
        hi: number | undefined,
        stride = 1;
      let k = dir === 1 ? 1 : -1;
      const half = budget - 2;
      while (flights < half) {
        const r = k === 1 ? up : fly(k);
        if (r.won) return result(true);
        const f = r.signed[fact];
        if (f === undefined) break;
        if (Math.sign(f) !== Math.sign(f0)) {
          hi = k;
          break;
        }
        lo = k;
        stride *= 2;
        k = lo + dir * stride;
      }
      while (hi !== undefined && Math.abs(hi - lo) > 1 && flights < half) {
        const mid = Math.round((lo + hi) / 2);
        const r = fly(mid);
        if (r.won) return result(true);
        const f = r.signed[fact];
        if (f === undefined) break;
        if (Math.sign(f) === Math.sign(f0)) lo = mid;
        else hi = mid;
      }
      if (hi !== undefined)
        for (const k2 of [lo, hi, lo - dir, hi + dir]) {
          if (flights >= half) break;
          if (fly(k2).won) return result(true);
        }
    }

    // 2) Otherwise (or after): follow the gauge reading toward "closer".
    const down = fly(-1);
    if (down.won) return result(true);
    const dir = better(up.score, down.score) ? 1 : -1;
    const first = dir === 1 ? up : down;
    if (!better(first.score, start.score)) return result(false);
    let climbK = dir,
      best = first.score,
      stride = 1;
    while (flights < budget) {
      stride *= 2;
      const k = climbK + dir * stride;
      const r = fly(k);
      if (r.won) return result(true);
      if (better(r.score, best)) {
        best = r.score;
        climbK = k;
      } else break;
    }
    let half = Math.max(1, Math.floor(stride / 2));
    while (flights < budget && half >= 1) {
      let moved = false;
      for (const k of [climbK + half, climbK - half]) {
        if (flights >= budget) break;
        const r = fly(k);
        if (r.won) return result(true);
        if (better(r.score, best)) {
          best = r.score;
          climbK = k;
          moved = true;
        }
      }
      if (!moved) half = Math.floor(half / 2);
    }
    return result(false);
  }
}

/** The early inputs themselves, retuned in human steps: 1% of a size's range, 2° of an angle. */
export function earlyAsKnobs(stage: Stage, plan: RoutePlan): LaterKnob[] {
  // A rocket that starts in flight with its engine off: nobody lights it by accident.
  const knobs = earlyKnobs(stage, plan).filter(
    (k) => !(k.key === 'launch.power' && stage.rocket && k.value === 0),
  );
  return knobs.map((k) => ({
    key: k.key,
    label: k.label,
    // A drag moves 2° or 1% of the range deliberately; "−/+" then refine by 0.5° or 0.2%.
    step: k.key === 'launch.angle' || k.key === 'launch.window' ? 2 : (k.max - k.min) * 0.01,
    fine: k.key === 'launch.angle' || k.key === 'launch.window' ? 0.5 : (k.max - k.min) * 0.002,
    min: k.min,
    max: k.max,
    value: k.value,
    set: k.set,
  }));
}

export type RecoveryCase = {
  knob: string;
  shift: number;
  stillWon: boolean;
  recovered: boolean;
  /** Fewest flights over the later controls that recovered it. */
  flights?: number;
  /** Later controls that recovered it within budget. */
  by: string[];
  /** With `exhaustive`: later controls for which SOME value within ±20 steps wins. */
  exists?: string[];
  /**
   * Human model v2: every flight paid for — one probe step on each control, then the most
   * responsive controls steered in turn, then a second control from the best state reached.
   * Undefined = not recovered within the budget.
   */
  humanFlights?: number;
};

/** The reservation a result screen points to, with its ignition / cut partner. */
function causeSet(plan: RoutePlan, cause?: string) {
  const ids = new Set<string>();
  if (!cause) return ids;
  ids.add(cause);
  const c = plan.engineCommands?.find((x) => x.id === cause);
  if (c?.ref) ids.add(c.ref);
  for (const x of plan.engineCommands ?? []) if (x.ref === cause) ids.add(x.id);
  return ids;
}
/** Human model v2 (see RecoveryCase.humanFlights). */
export function humanRecovery(
  stage: Stage,
  plan: RoutePlan,
  start: Seen,
  cap = 60,
  log?: string[],
  /** Controls that fixed earlier failures of this mission (most recent first): tried first. */
  learned: string[] = [],
): { flights?: number; by?: string } {
  let spent = 0;
  const knobsOf = (p: RoutePlan) => [...earlyAsKnobs(stage, p), ...laterKnobs(p)];
  // Drag first (coarse steps), then "−/+" from the closest value reached (fine steps).
  const refine = (p: RoutePlan, knob: LaterKnob, from: Seen, seed?: Seen) => {
    const r = steer(stage, p, knob, from, 10, seed, 3);
    if (r.won || !knob.fine || knob.fine >= knob.step) return r;
    const fine = { ...knob, step: knob.fine, value: r.best.value };
    const f = steer(stage, r.best.plan, fine, r.best.seen, 8, undefined, 3);
    return {
      won: f.won,
      flights: r.flights + f.flights,
      best: better(f.best.seen.score, r.best.seen.score) ? f.best : r.best,
    };
  };
  const probe = (
    p: RoutePlan,
    from: Seen,
    skip?: string,
    keep?: (k: LaterKnob) => boolean,
    both = false,
  ) => {
    const out: { knob: LaterKnob; seen: Seen }[] = [];
    for (const knob of knobsOf(p)) {
      if (knob.key === skip || (keep && !keep(knob))) continue;
      // The pointed-to reservation is tried both ways; the rest one way.
      for (const sign of both ? [1, -1] : [1]) {
        const value = knob.value + sign * knob.step;
        if (value > knob.max || value < knob.min) continue;
        const q = structuredClone(p);
        knob.set(q, value);
        spent++;
        const seen = flown(stage, q);
        if (seen.won) return { won: true as const, out };
        out.push({ knob, seen });
        // Nothing on the screen changed: the other way is not worth a flight either.
        if (both && same(seen, from)) break;
      }
    }
    // Most responsive first. With a signed fact on the screen, what moved the fact that is
    // furthest off ("0.62초 늦음") the most; otherwise what improved the reading most.
    const main = Object.keys(from.signed).sort(
      (x, y) => Math.abs(from.signed[y]) - Math.abs(from.signed[x]),
    )[0];
    const moved = (q: Seen) =>
      main && q.signed[main] !== undefined ? Math.abs(q.signed[main] - from.signed[main]) : 0;
    if (main && out.some((x) => moved(x.seen) > 1e-6))
      out.sort((a, b) => moved(b.seen) - moved(a.seen));
    else
      out.sort((a, b) =>
        better(a.seen.score, b.seen.score)
          ? -1
          : better(b.seen.score, a.seen.score)
            ? 1
            : Math.abs(b.seen.score[1] - from.score[1]) - Math.abs(a.seen.score[1] - from.score[1]),
      );
    return { won: false as const, out };
  };
  // Experience first: controls that fixed this mission before; then the evidence: the
  // reservation the result screen points to (its own controls, and its ignition's for a cut);
  // then every control probed once.
  let best: { plan: RoutePlan; seen: Seen; key?: string } = { plan, seen: start };
  const causeIds = causeSet(plan, start.cause);
  const ofCause = (k: LaterKnob) => causeIds.has(k.key.slice(0, k.key.lastIndexOf('.')));
  const tried = new Set<string>();
  // The main fact on the screen (furthest off), for judging whether a nudge "did something".
  const mainFact = Object.keys(start.signed).sort(
    (x, y) => Math.abs(start.signed[y]) - Math.abs(start.signed[x]),
  )[0];
  // How strongly a nudge moved what the screen shows (share of the main fact's size).
  const response = (q: Seen) => {
    if (q.score[0] !== start.score[0]) return Infinity;
    if (mainFact && q.signed[mainFact] !== undefined) {
      const was = start.signed[mainFact];
      return Math.abs(q.signed[mainFact] - was) / Math.max(Math.abs(was), 1e-3);
    }
    const a = start.score[1],
      b = q.score[1];
    if (Number.isFinite(a) !== Number.isFinite(b)) return Infinity;
    return Number.isFinite(a) ? Math.abs(b - a) / Math.max(Math.abs(a), 1e-9) : 0;
  };
  const lazyAll = !(typeof process !== 'undefined' && process.env?.EAGER_ALL);
  for (const group of ['learned', 'cause', 'all'] as const) {
    if (group === 'learned' && !learned.length) continue;
    // Every other control, in timeline order, one nudge each: the first one that visibly moves
    // what the screen shows is followed right away (a person does not test all of them first).
    if (group === 'all' && lazyAll) {
      const followed: string[] = [];
      const probed: { knob: LaterKnob; seen: Seen; sign: number }[] = [];
      const follow = (knob: LaterKnob, seen: Seen, sign: number) => {
        const r = refine(plan, knob, start, sign === 1 ? seen : undefined);
        spent += r.flights;
        followed.push(`${knob.label} ${r.flights}${r.won ? ' won' : ''}`);
        if (better(r.best.seen.score, best.seen.score)) best = { ...r.best, key: knob.key };
        return r.won;
      };
      const done = (by?: string) => {
        log?.push(`lazy all: ${followed.join(', ')} → spent ${spent}`);
        return { flights: spent, by };
      };
      // "0.62초 늦음" points a person at the clock first: the launch window and reservation
      // times are tried before the rest when the main fact is a timing one.
      const timing = mainFact === 'late';
      const isClock = (k: LaterKnob) => / 창$| 시각$/.test(k.label);
      const order = knobsOf(plan).sort((a, b) =>
        timing ? Number(isClock(b)) - Number(isClock(a)) : 0,
      );
      for (const knob of order) {
        if (tried.has(knob.key)) continue;
        tried.add(knob.key);
        const sign = knob.value + knob.step <= knob.max ? 1 : -1;
        const q = structuredClone(plan);
        knob.set(q, knob.value + sign * knob.step);
        spent++;
        const seen = flown(stage, q);
        if (seen.won) return done(knob.key);
        probed.push({ knob, seen, sign });
        // A nudge that clearly moves the main reading is followed at once (a clock control
        // for a timing miss already when it moves it a little).
        if (response(seen) < (timing && isClock(knob) ? 0.05 : 0.3)) continue;
        if (spent >= cap) return {};
        if (follow(knob, seen, sign)) return done(knob.key);
        if (followed.length >= 2) break;
      }
      // Nothing obvious: follow what moved it most, as after testing every control.
      if (followed.length < 2)
        for (const x of probed
          .filter((x) => !followed.some((f) => f.startsWith(x.knob.label + ' ')))
          .sort((a, b) => response(b.seen) - response(a.seen))
          .slice(0, 2 - followed.length)) {
          if (spent >= cap || response(x.seen) <= 1e-9) break;
          if (follow(x.knob, x.seen, x.sign)) return done(x.knob.key);
        }
      log?.push(`lazy all: ${followed.join(', ')} → spent ${spent}`);
      continue;
    }
    if (group === 'cause' && !causeIds.size) continue;
    const first = probe(
      plan,
      start,
      undefined,
      (k) =>
        !tried.has(k.key) &&
        (group === 'learned' ? learned.includes(k.key) : group === 'cause' ? ofCause(k) : true),
      group === 'cause',
    );
    first.out.forEach((x) => tried.add(x.knob.key));
    log?.push(`probe ${group}: ${first.out.map((x) => x.knob.label).join(', ')} → spent ${spent}`);
    if (first.won) return { flights: spent };
    if (group === 'learned')
      first.out.sort((a, b) => learned.indexOf(a.knob.key) - learned.indexOf(b.knob.key));
    // The evidence group is followed only where a probe moved the reading the right way.
    if (group === 'cause' && !first.out.some((x) => better(x.seen.score, start.score))) continue;
    for (const { knob, seen } of first.out.slice(0, 2)) {
      if (spent >= cap) return {};
      const r = refine(plan, knob, start, seen);
      spent += r.flights;
      log?.push(`${knob.label}: ${r.flights} ${r.won ? 'won' : ''}`);
      if (r.won) return { flights: spent, by: knob.key };
      if (better(r.best.seen.score, best.seen.score)) best = { ...r.best, key: knob.key };
    }
  }
  if (!best.key || spent >= cap) return {};
  // Second control, from the closest state the first one reached. (Probing the new result's
  // pointed-to reservation first was measured 2026-11-20 and made mission 5 worse: 12 → 22.)
  const second = probe(best.plan, best.seen, best.key);
  if (second.won) return { flights: spent };
  for (const { knob, seen } of second.out.slice(0, 2)) {
    if (spent >= cap) return {};
    const r = refine(best.plan, knob, best.seen, seen);
    spent += r.flights;
    log?.push(`then ${knob.label}: ${r.flights} ${r.won ? 'won' : ''}`);
    if (r.won) return { flights: spent, by: knob.key };
  }
  return {};
}

/** Early errors of ±shift (share of the input's range), each corrected with one later control. */
export function recovery(
  stage: Stage,
  plan: RoutePlan,
  options: {
    shifts?: number[];
    budget?: number;
    exhaustive?: number;
    /** Also let the player retune the early inputs (as players do), not only later ones. */
    early?: boolean;
    /** Also run human model v2 (implies `early`). */
    human?: boolean;
  } = {},
): { referenceWon: boolean; cases: RecoveryCase[] } {
  const reference = execute(stage, plan);
  if (reference.status !== 'won') return { referenceWon: false, cases: [] };
  const cases: RecoveryCase[] = [];
  const learned: string[] = [];
  for (const knob of earlyKnobs(stage, plan))
    // Off the human grid on purpose, so stepping back never lands exactly on the original.
    for (const share of options.shifts ?? (options.early ? [0.023, 0.053] : [0.02, 0.05]))
      for (const sign of [-1, 1]) {
        const shift = sign * share;
        const value = knob.value + shift * (knob.max - knob.min);
        if (value < knob.min || value > knob.max) continue;
        const p = structuredClone(plan);
        knob.set(p, value);
        const r = flown(stage, p);
        const c: RecoveryCase = {
          knob: knob.label,
          shift,
          stillWon: false,
          recovered: false,
          by: [],
        };
        if (r.won) {
          c.stillWon = c.recovered = true;
          c.flights = 0;
          cases.push(c);
          continue;
        }
        const start = r;
        if (options.human) {
          const humanLog: string[] = [];
          const h = humanRecovery(stage, p, start, 60, humanLog, learned);
          if (typeof process !== 'undefined' && process.env?.HUMAN_LOG)
            console.log(
              `[${stage.order}] ${knob.label} ${shift} cause=${start.cause ?? '-'}\n  ` +
                humanLog.join('\n  ') +
                `\n  → ${h.flights ?? 'fail'}`,
            );
          c.humanFlights = h.flights;
          if (h.by) learned.splice(0, learned.length, h.by, ...learned.filter((k) => k !== h.by));
        }
        for (const later of [...(options.early ? earlyAsKnobs(stage, p) : []), ...laterKnobs(p)]) {
          const s = steer(stage, p, later, start, options.budget ?? 10);
          if (s.won) {
            c.recovered = true;
            c.by.push(later.label);
            c.flights = Math.min(c.flights ?? Infinity, s.flights);
          }
          if (options.exhaustive) {
            const n = options.exhaustive;
            for (let k = -n; k <= n; k++) {
              const v = later.value + k * later.step;
              if (!k || v < later.min || v > later.max) continue;
              const q = structuredClone(p);
              later.set(q, v);
              if (execute(stage, q).status === 'won') {
                (c.exists ??= []).push(later.label);
                break;
              }
            }
          }
        }
        cases.push(c);
      }
  return { referenceWon: true, cases };
}

/**
 * Experiment (event-link measurement): the same plan with every reservation that waits on
 * an event or on another reservation pinned to the clock time it acted in the reference
 * flight. A stop that ends its own ignition ("연소 길이") stays tied to it: that is a length,
 * not a dependency. Answers whether runtime links help or hurt recovery.
 */
export function flattenPlan(
  stage: Stage,
  plan: RoutePlan,
  only: 'all' | 'after' | 'events' = 'all',
): RoutePlan | undefined {
  const pick = (at: unknown) =>
    only === 'all' || (only === 'after' ? at === 'after' : at !== 'after');
  const run = execute(stage, plan);
  const fired = run.firedAt ?? {};
  const p = structuredClone(plan);
  const commands = p.engineCommands ?? [];
  const isLength = (c: (typeof commands)[number]) =>
    c.throttle === 0 &&
    c.at === 'after' &&
    commands.some((l) => l.id === c.ref && (l.throttle ?? 0) > 0);
  const strip = (t: Record<string, unknown>) => {
    for (const k of ['at', 'ref', 'delay', 'altitude', 'atAngle', 'phaseTarget', 'body'])
      delete t[k];
  };
  for (const c of commands) {
    const host = (c.burn ?? c) as unknown as Record<string, unknown>;
    if (!host.at || isLength(c) || !pick(host.at)) continue;
    if (fired[c.id] === undefined) return undefined;
    strip(host);
    c.time = fired[c.id];
  }
  for (const m of p.impulses) {
    if (!m.at || !pick(m.at)) continue;
    if (fired[m.id] === undefined) return undefined;
    strip(m as unknown as Record<string, unknown>);
    m.time = fired[m.id];
  }
  return p;
}

/**
 * Experiment (speed cut-off): every burn-length cut turned into "cut when the speed reaches
 * what it was at that cut" in the reference flight (relative to the target when the burn
 * matched one). Same flight; answers whether cutting on speed makes plans recoverable.
 */
export function speedCutPlan(stage: Stage, plan: RoutePlan): RoutePlan | undefined {
  const run = execute(stage, plan, true);
  const box = run.blackbox ?? {};
  const p = structuredClone(plan);
  const cs = p.engineCommands ?? [];
  for (const c of cs) {
    const light = cs.find((l) => l.id === c.ref && (l.throttle ?? 0) > 0);
    if (!(c.throttle === 0 && c.at === 'after' && light)) continue;
    const e = box[c.id];
    if (!e) return undefined;
    // A burn steered at a target is cut on the speed relative to it.
    const turn = cs.find(
      (t) => t.heading?.frame === 'match' && t.heading.targetId && t.time <= light.time + 1e-6,
    );
    const target = turn?.heading?.targetId;
    const speed = target ? e.relSpeed : e.speed;
    if (speed === undefined) return undefined;
    c.at = 'speed';
    c.altitude = Math.round(speed * 1000) / 1000;
    c.phaseTarget = target;
    // Read about the body it was read about then (a lander's moon, not the planet).
    c.body = target ? undefined : e.body;
    c.ref = undefined;
    c.delay = undefined;
    // Placed just after its ignition (the plan runs in order, so it waits for that one).
    c.time = Math.round((light.time + 0.01) * 100) / 100;
  }
  return p;
}

/**
 * Experiment (orbit cut-off): every burn-length cut becomes "cut when the orbit's far (or
 * near) point reaches the height it had at that cut" in the reference flight — the point
 * that moved most in the burn; a cut near the ground (a landing) cuts on speed instead.
 */
export function orbitCutPlan(stage: Stage, plan: RoutePlan): RoutePlan | undefined {
  const run = execute(stage, plan, true);
  const box = run.blackbox ?? {};
  const p = structuredClone(plan);
  const cs = p.engineCommands ?? [];
  for (const c of cs) {
    const light = cs.find((l) => l.id === c.ref && (l.throttle ?? 0) > 0);
    if (!(c.throttle === 0 && c.at === 'after' && light)) continue;
    const e = box[c.id],
      e0 = box[light.id];
    if (!e?.position || !e.velocity || !e0?.position || !e0.velocity || !e.body) return undefined;
    const body = stage.bodies.find((b) => b.id === e.body);
    if (!body) return undefined;
    const reading = (q: { position?: Vec; origin?: Vec; velocity?: Vec; time: number }) =>
      triggerReading(stage, q.origin ?? q.position!, q.velocity!, q.time, undefined, body.id);
    const r1 = reading(e),
      r0 = reading(e0);
    const turn = cs.find(
      (t) => t.heading?.frame === 'match' && t.heading.targetId && t.time <= light.time + 1e-6,
    );
    if ((e.height ?? Infinity) < 0.6 || turn) {
      const target = turn?.heading?.targetId;
      const speed = target ? e.relSpeed : e.speed;
      if (speed === undefined) return undefined;
      Object.assign(c, {
        at: 'speed',
        altitude: Math.round(speed * 1e5) / 1e5,
        phaseTarget: target,
        body: target ? undefined : e.body,
      });
    } else {
      // Watch the far side of the orbit: a burn moves the apsis opposite to where it happens.
      // Near the craft the nearer apsis barely moves, and it can swap names mid-burn.
      const h = e.height ?? 0;
      const apoGap = Math.abs(Math.min(1e3, r1.apoHeight ?? 1e3) - h),
        periGap = Math.abs((r1.periHeight ?? 0) - h);
      void r0;
      const apo = apoGap > periGap && (r1.apoHeight ?? 1e9) < 1e8;
      const v = apo ? r1.apoHeight! : r1.periHeight!;
      Object.assign(c, {
        at: apo ? 'apo-height' : 'peri-height',
        altitude: Math.round(v * 1e5) / 1e5,
        body: body.id,
      });
    }
    c.ref = undefined;
    c.delay = undefined;
    c.time = Math.round((light.time + 0.01) * 100) / 100;
  }
  return calibrate(stage, p, run.firedAt ?? {}, plan);
}

/**
 * A different step split changes the integrated path by a hair, and knife-edge missions feel
 * it; so each converted cut, in order, gets the value at which it fires when the reference did.
 */
function calibrate(stage: Stage, p: RoutePlan, want: Record<string, number>, original: RoutePlan) {
  const cuts = (p.engineCommands ?? [])
    .filter((c) => (c.at === 'speed' || c.at?.endsWith('-height')) && want[c.id] !== undefined)
    .sort((a, b) => want[a.id]! - want[b.id]!);
  for (const c of cuts) {
    const at = (v: number) => {
      c.altitude = v;
      return execute(stage, p, false).firedAt?.[c.id] ?? Infinity;
    };
    const v0 = c.altitude!,
      goal = want[c.id]!;
    // Bracket, then bisect: the fire time moves monotonically with the value near the reference.
    const rising = at(v0 * 0.999) < at(v0 * 1.001);
    let lo = v0,
      hi = v0;
    // Widen until the reference time is inside: lo fires earlier, hi later.
    for (let k = 1.002; k < 1.2 && at(lo) >= goal; k *= 1.5) lo = rising ? v0 / k : v0 * k;
    for (let k = 1.002; k < 1.2 && at(hi) < goal; k *= 1.5) hi = rising ? v0 * k : v0 / k;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (at(mid) < goal) lo = mid;
      else hi = mid;
    }
    c.altitude = (lo + hi) / 2;
    const best = c.altitude;
    // Where the integrator's step split makes the fire time jump past the reference, the cut
    // keeps its clock form: the comparison is then about the other cuts only.
    if (Math.abs(at(best) - goal) > 1e-5) {
      const old = original.engineCommands?.find((o) => o.id === c.id);
      if (old)
        Object.assign(c, { altitude: undefined, phaseTarget: undefined, body: undefined }, old);
    } else c.altitude = best;
  }
  return p;
}
