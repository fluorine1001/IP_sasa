import { dynamicView } from '../world/dynamics';
import { execute } from '../world/engine';
import { length } from '../physics/vector';
import type { RoutePlan, Stage, Run } from '../world/types';
import { bodyPosition, objectPosition } from '../world/celestial';
export const REGION_MIN_WIDTH = 0.05;
export type RegionKnob = {
  key: string;
  label: string;
  min: number;
  max: number;
  value: number;
  set: (plan: RoutePlan, value: number) => void;
};
export function earlyKnobs(stage: Stage, plan: RoutePlan): RegionKnob[] {
  const power = length(plan.launch),
    angle = Math.atan2(plan.launch.y, plan.launch.x);
  const out: RegionKnob[] = [
    {
      key: 'launch.power',
      label: '발사 세기',
      min: 0,
      max: stage.rules.launchLimit,
      value: power,
      set: (p, v) => {
        p.launch = { x: Math.cos(angle) * v, y: Math.sin(angle) * v };
      },
    },
  ];
  if (!stage.rocket && stage.rules.launchLimit > 0)
    out.push({
      key: 'launch.angle',
      label: '발사 방향',
      min: -180,
      max: 180,
      value: (angle * 180) / Math.PI,
      set: (p, v) => {
        p.launch = {
          x: Math.cos((v * Math.PI) / 180) * power,
          y: Math.sin((v * Math.PI) / 180) * power,
        };
      },
    });
  if (plan.launchDv !== undefined && stage.rocket) {
    const r = stage.rocket,
      b = r.parts[0],
      m =
        r.payloadMass +
        (r.payloads ?? []).reduce((s, p) => s + p.mass, 0) +
        r.parts.reduce((s, p) => s + p.dryMass + p.fuelMass, 0);
    out.push({
      key: 'launch.dv',
      label: '발사 Δv',
      min: 0,
      max: Math.floor(b.exhaustSpeed * Math.log(m / (m - b.fuelMass)) * 100) / 100,
      value: plan.launchDv,
      set: (p, v) => {
        p.launchDv = v > 0 ? v : undefined;
      },
    });
  }
  if (plan.launchHold)
    out.push({
      key: 'launch.window',
      label: '발사 창',
      min: -180,
      max: 180,
      value: plan.launchHold.atAngle,
      set: (p, v) => {
        p.launchHold!.atAngle = v;
      },
    });
  return out.filter((k) => k.max > k.min);
}
export type RegionWidth = {
  key: string;
  label: string;
  low: number;
  high: number;
  share: number;
  censored: boolean;
  passed: boolean;
  observations?: string[];
};
export type RegionReport = {
  referenceWon: boolean;
  widths: RegionWidth[];
  flights: number;
  limited: boolean;
  warnings: string[];
};
/** Sample a connected interval; never jump over failed samples or claim an exhaustive proof. */
export function planRegion(
  stage: Stage,
  plan: RoutePlan,
  options: {
    maxFlights?: number;
    timeMs?: number;
    stepShare?: number;
    maxSteps?: number;
    stopWhenPassed?: boolean;
  } = {},
): RegionReport {
  if (
    (options.stepShare !== undefined && (!(options.stepShare > 0) || options.stepShare > 1)) ||
    (options.maxSteps !== undefined &&
      (!Number.isInteger(options.maxSteps) || options.maxSteps < 1))
  )
    throw new Error('Invalid region sampling budget');
  const begin = performance.now(),
    maxFlights = options.maxFlights ?? 240,
    deadline = begin + (options.timeMs ?? 30000);
  const result: RegionReport = {
    referenceWon: false,
    widths: [],
    flights: 0,
    limited: false,
    warnings: [],
  };
  const run = (p: RoutePlan): Run | undefined => {
    if (result.flights >= maxFlights || performance.now() > deadline) {
      result.limited = true;
      return;
    }
    result.flights++;
    return execute(stage, p);
  };
  const baseline = run(plan);
  if (!baseline || baseline.status !== 'won') return result;
  result.referenceWon = true;
  for (const knob of earlyKnobs(stage, plan)) {
    const step = (knob.max - knob.min) * (options.stepShare ?? 0.005),
      maxSteps = options.maxSteps ?? 20;
    const limits = [knob.value, knob.value];
    let censored = false;
    scan: for (const [side, sign] of [-1, 1].entries()) {
      for (let i = 1; i <= maxSteps; i++) {
        const value = Math.max(knob.min, Math.min(knob.max, knob.value + sign * step * i));
        if (value === limits[side]) break;
        const p = structuredClone(plan);
        knob.set(p, value);
        const r = run(p);
        if (!r) {
          censored = true;
          break;
        }
        if (r.status !== 'won') break;
        limits[side] = value;
        if (
          options.stopWhenPassed &&
          (limits[1] - limits[0]) / (knob.max - knob.min) + 1e-9 >= REGION_MIN_WIDTH
        ) {
          censored = true;
          break scan;
        }
        if (i === maxSteps && value > knob.min && value < knob.max) censored = true;
      }
    }
    const share = (limits[1] - limits[0]) / (knob.max - knob.min);
    result.widths.push({
      key: knob.key,
      label: knob.label,
      low: limits[0],
      high: limits[1],
      share,
      censored,
      passed: share + 1e-9 >= REGION_MIN_WIDTH,
    });
  }
  return result;
}
/** Creator-only coupling warning from two actual perturbation flights per front control. */
export function orthogonalityWarnings(stage: Stage, plan: RoutePlan): string[] {
  const ids = new Set<string>();
  const walk = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') {
      const o = v as Record<string, unknown>;
      if (typeof o.targetId === 'string' && o.targetId) ids.add(o.targetId);
      Object.values(o).forEach(walk);
    }
  };
  stage.goals.forEach((g) => walk(g.condition));
  const targets = [
    ...stage.bodies.map((b) => ({
      id: b.id,
      position: (t: number, view: Stage) =>
        bodyPosition(
          view,
          view.bodies.find((q) => q.id === b.id)!,
          t,
        ),
    })),
    ...stage.objects.map((o) => ({
      id: o.id,
      position: (t: number, view: Stage) =>
        objectPosition(
          view,
          view.objects.find((q) => q.id === o.id)!,
          t,
        ),
    })),
  ].filter((t) => ids.has(t.id));
  const measurements = (p: RoutePlan) => {
    const r = execute(stage, p, true);
    return targets.map((target) => {
      let gap = Infinity,
        time = 0;
      for (const f of r.frames ?? []) {
        const q = target.position(f.time, dynamicView(stage, f)),
          d = Math.hypot(f.position.x - q.x, f.position.y - q.y);
        if (d < gap) {
          gap = d;
          time = f.time;
        }
      }
      return { gap, time };
    });
  };
  const warnings: string[] = [];
  for (const k of earlyKnobs(stage, plan)) {
    const delta = (k.max - k.min) * 0.02,
      p = structuredClone(plan),
      q = structuredClone(plan);
    k.set(p, Math.max(k.min, k.value - delta));
    k.set(q, Math.min(k.max, k.value + delta));
    const a = measurements(p),
      b = measurements(q);
    if (
      a.some(
        (v, i) =>
          Math.abs(v.gap - b[i].gap) > Math.max(0.02, 0.05 * Math.max(v.gap, b[i].gap)) &&
          Math.abs(v.time - b[i].time) > 0.1,
      )
    )
      warnings.push(
        k.label +
          '가 접근 거리와 도착 시각을 함께 바꿉니다. 발사 창·사건 조건으로 시각을 분리하세요.',
      );
  }
  return warnings;
}
