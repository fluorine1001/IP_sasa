import { execute } from '../world/engine';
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
  step: number;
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
    if (c.at === 'after' && c.delay !== undefined) {
      const length = isLength(c);
      out.push({
        key: `${c.id}.delay`,
        label: `${c.id} ${length ? '연소 길이' : '간격'}`,
        step: length ? Math.max(0.001, c.delay * 0.02) : 0.1,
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
        min: 0,
        max: 1e9,
        value: c.time,
        set: (p, v) => at((x) => (x.time = Math.round(v * 100) / 100))(p),
      });
    if ((c.at === 'altitude' || c.at === 'near') && c.altitude !== undefined)
      out.push({
        key: `${c.id}.altitude`,
        label: `${c.id} 높이`,
        step: 0.02,
        min: 0,
        max: 1e9,
        value: c.altitude,
        set: (p, v) => at((x) => (x.altitude = v))(p),
      });
    const h = c.heading ?? c.burn?.heading;
    if (h && h.frame !== 'match')
      out.push({
        key: `${c.id}.angle`,
        label: `${c.id} 방향`,
        step: 2,
        min: -180,
        max: 180,
        value: h.angle,
        set: (p, v) =>
          at((x) => {
            const y = x.heading ?? x.burn?.heading;
            if (y) y.angle = Math.round(v);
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
    if (m.heading && m.heading.frame !== 'match')
      out.push({
        key: `${m.id}.angle`,
        label: `${m.id} 방향`,
        step: 2,
        min: -180,
        max: 180,
        value: m.heading.angle,
        set: (p, v) => (p.impulses[i].heading!.angle = Math.round(v)),
      });
    if (m.at === 'after' && m.delay !== undefined)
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
  if (!m) return {};
  const out: Record<string, number> = { outward: m.outward, ahead: m.ahead };
  if (m.late !== undefined) out.late = m.late;
  if (m.craftHeight !== undefined && m.targetHeight !== undefined)
    out.height = m.craftHeight - m.targetHeight;
  if (m.craftSpeed !== undefined && m.targetSpeed !== undefined && m.targetSpeed > 1e-6)
    out.speed = m.craftSpeed - m.targetSpeed;
  return out;
}
type Seen = { won: boolean; score: [number, number]; signed: Record<string, number> };
/** One flight and what its result screen shows. */
function flown(stage: Stage, plan: RoutePlan): Seen {
  const r = execute(stage, plan, true);
  return { won: r.status === 'won', score: shownScore(stage, r), signed: shownSigned(stage, r) };
}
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
): { won: boolean; flights: number } {
  let flights = 0;
  const cache = new Map<number, Seen>();
  const outside: Seen = { won: false, score: [-1, Infinity], signed: {} };
  const fly = (k: number): Seen => {
    if (cache.has(k)) return cache.get(k)!;
    const value = knob.value + k * knob.step;
    if (value < knob.min || value > knob.max) return outside;
    flights++;
    const p = structuredClone(plan);
    knob.set(p, value);
    const out = flown(stage, p);
    cache.set(k, out);
    return out;
  };
  cache.set(0, start);
  const up = fly(1);
  if (up.won) return { won: true, flights };

  // 1) A signed fact that answered the probe: drive it to zero ("late → earlier").
  //    Pick the fact that moved most (relative to its size) and has not yet crossed zero.
  const keys = Object.keys(start.signed).filter(
    (f) => up.signed[f] !== undefined && Math.abs(up.signed[f] - start.signed[f]) > 1e-9,
  );
  const fact = keys.sort(
    (a, b) =>
      Math.abs(up.signed[b] - start.signed[b]) / (Math.abs(start.signed[b]) + 1e-9) -
      Math.abs(up.signed[a] - start.signed[a]) / (Math.abs(start.signed[a]) + 1e-9),
  )[0];
  if (fact) {
    const f0 = start.signed[fact],
      slope = up.signed[fact] - f0;
    const dir = -Math.sign(f0) * Math.sign(slope) || 1;
    // Expand until the fact changes sign (or success), then halve between the two sides.
    let lo = 0,
      hi: number | undefined,
      stride = 1;
    let k = dir === 1 ? 1 : -1;
    const half = budget - 2;
    while (flights < half) {
      const r = k === 1 ? up : fly(k);
      if (r.won) return { won: true, flights };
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
      if (r.won) return { won: true, flights };
      const f = r.signed[fact];
      if (f === undefined) break;
      if (Math.sign(f) === Math.sign(f0)) lo = mid;
      else hi = mid;
    }
    if (hi !== undefined)
      for (const k2 of [lo, hi, lo - dir, hi + dir]) {
        if (flights >= half) break;
        if (fly(k2).won) return { won: true, flights };
      }
  }

  // 2) Otherwise (or after): follow the gauge reading toward "closer".
  const down = fly(-1);
  if (down.won) return { won: true, flights };
  const dir = better(up.score, down.score) ? 1 : -1;
  const first = dir === 1 ? up : down;
  if (!better(first.score, start.score)) return { won: false, flights };
  let bestK = dir,
    best = first.score,
    stride = 1;
  while (flights < budget) {
    stride *= 2;
    const k = bestK + dir * stride;
    const r = fly(k);
    if (r.won) return { won: true, flights };
    if (better(r.score, best)) {
      best = r.score;
      bestK = k;
    } else break;
  }
  let half = Math.max(1, Math.floor(stride / 2));
  while (flights < budget && half >= 1) {
    let moved = false;
    for (const k of [bestK + half, bestK - half]) {
      if (flights >= budget) break;
      const r = fly(k);
      if (r.won) return { won: true, flights };
      if (better(r.score, best)) {
        best = r.score;
        bestK = k;
        moved = true;
      }
    }
    if (!moved) half = Math.floor(half / 2);
  }
  return { won: false, flights };
}

/** The early inputs themselves, retuned in human steps: 1% of a size's range, 2° of an angle. */
export function earlyAsKnobs(stage: Stage, plan: RoutePlan): LaterKnob[] {
  return earlyKnobs(stage, plan).map((k) => ({
    key: k.key,
    label: k.label,
    step: k.key === 'launch.angle' || k.key === 'launch.window' ? 2 : (k.max - k.min) * 0.01,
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
};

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
  } = {},
): { referenceWon: boolean; cases: RecoveryCase[] } {
  const reference = execute(stage, plan);
  if (reference.status !== 'won') return { referenceWon: false, cases: [] };
  const cases: RecoveryCase[] = [];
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
