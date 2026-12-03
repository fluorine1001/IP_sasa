/* Goals as gauges: every measured condition becomes one scale with its target zone
 * painted and, during and after a flight, a needle at the measured value. "Put the
 * needle in the zone and keep it there" reads without words. Holding conditions add
 * a fill bar for the time kept. Built from the goal's Condition tree with the same
 * node paths the judge uses (src/world/conditions.ts), so needles read real samples. */
import { escape } from '../../app/core';
import { metrics } from '../../world/metrics';
import type { Condition, Expression } from '../../world/conditions';
import type { Goal, GoalProgress, Stage } from '../../world/types';

type GaugeSpec = {
  kind: 'gauge';
  key: string;
  paths: string[];
  icon: string;
  label: string;
  unit: string;
  min?: number;
  max?: number;
  scale: number;
};
type HoldSpec = { kind: 'hold'; path: string; duration: number };
type StepSpec = {
  kind: 'event';
  path: string;
  label: string;
  /** A sign condition ("moving away", "escaping"): judged from the sample's sign. */
  sign?: 1 | -1;
  /** A landing state, by craft id: "landed on X" and "landed safely" merge into one line. */
  landingOf?: string;
};
export type GoalPart = GaugeSpec | HoldSpec | StepSpec;

const unitText = (u?: string) => (u === 'u/t' ? 'u/s' : u === 't' ? '초' : (u ?? ''));
const icons: Record<string, string> = {
  altitude: '<path d="M4 20h16M12 17V5M8 9l4-4 4 4"/>',
  distance: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/>',
  speed: '<path d="M4 16a8 8 0 0 1 16 0M12 16l4-5"/>',
  relativeSpeed: '<path d="M4 9h12l-3-3M20 15H8l3 3"/>',
  radialSpeed: '<path d="M12 12h8M17 9l3 3-3 3"/><circle cx="6" cy="12" r="2"/>',
  time: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>',
  fuel: '<path d="M7 4h7v16H7zM14 8h3v9"/>',
  default: '<path d="M5 12h14M12 5v14"/>',
};
const icon = (name: string) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true" class="gg-icon">${icons[name] ?? icons.default}</svg>`;

function targetName(stage: Stage, id?: string) {
  if (!id || id === 'craft') return '';
  return (
    [...stage.bodies, ...stage.objects, ...(stage.rocket?.parts ?? [])].find((v) => v.id === id)
      ?.name ?? ''
  );
}
function shortLabel(stage: Stage, e: Expression) {
  if (e.kind !== 'metric') return '관측값';
  const t = targetName(stage, e.targetId);
  const name: Record<string, string> = {
    altitude: `${t} 위 높이`,
    distance: `${t}까지 거리`,
    speed: `${t} 대비 속력`,
    relativeSpeed: `${t}와 속도 차`,
    radialSpeed: `${t}에서 멀어지는 속도`,
    time: '비행 시간',
  };
  return name[e.metric] ?? `${t ? t + ' ' : ''}${metrics[e.metric]?.label ?? '관측값'}`;
}

/** The parts of one goal, in reading order. */
export function goalParts(stage: Stage, goal: Goal): GoalPart[] {
  const out: GoalPart[] = [];
  const gauges = new Map<string, GaugeSpec>();
  const walk = (c: Condition, path: string, depth: number) => {
    if (depth > 6) return;
    if (c.kind === 'compare') {
      if (c.right.kind !== 'constant') return;
      // Engine off: a state, not a scale.
      if (c.left.kind === 'metric' && c.left.metric === 'throttle' && c.right.value <= 1e-9) {
        out.push({ kind: 'event', path, label: '엔진 끈 채로' });
        return;
      }
      // Observed over a stretch (a lap, some seconds): say the stretch, not the statistic.
      if (c.left.kind === 'window') {
        const w = c.left.width.kind === 'constant' ? c.left.width.value : NaN;
        const d = c.left.domain.kind === 'metric' ? c.left.domain.metric : '';
        const period =
          d === 'angularTravel'
            ? `${Number((w / (2 * Math.PI)).toFixed(2))}바퀴`
            : d === 'orbitTurns'
              ? `${w}바퀴`
              : d === 'time'
                ? `${w}초`
                : '구간';
        if (!out.some((x) => x.kind === 'event' && x.label.startsWith(period)))
          out.push({
            kind: 'event',
            path,
            label:
              c.left.operation === 'coverage' ? `${period} 끝까지 돌기` : `${period} 내내 유지`,
          });
        return;
      }
      // A change since a recorded moment ("energy gained since entering the moon's
      // neighbourhood") is a goal line too: no condition may be judged but not shown.
      if (
        c.left.kind === 'calculate' &&
        c.left.operation === 'subtract' &&
        c.left.args[0]?.kind === 'metric' &&
        c.left.args[1]?.kind === 'recorded'
      ) {
        const m = c.left.args[0];
        const where = m.targetId ? targetName(stage, m.targetId) + ' 기준 ' : '';
        const label =
          m.metric === 'thrustUsed'
            ? '그동안 추진하지 않음'
            : m.metric === 'energy'
              ? `${where}에너지가 ${c.operator === 'gt' || c.operator === 'gte' ? '늘어남' : '줄어듦'}`
              : `${where}${metrics[m.metric]?.label ?? m.metric}이(가) ${c.operator === 'gt' || c.operator === 'gte' ? '늘어남' : '줄어듦'}`;
        out.push({ kind: 'event', path, label });
        return;
      }
      if (c.left.kind !== 'metric') return;
      // Landing is a state judged by the craft's own limits, not a 0-or-1 scale.
      if (
        (c.left.metric === 'landed' || c.left.metric === 'touchdownSafe') &&
        (c.operator === 'gte' || c.operator === 'gt')
      ) {
        const who =
          c.left.actorId && c.left.actorId !== 'craft'
            ? targetName(stage, c.left.actorId) + ' · '
            : '';
        const where = c.left.metric === 'landed' ? targetName(stage, c.left.targetId) : '';
        out.push({
          kind: 'event',
          path,
          label: `${who}${where ? where + '에 ' : ''}안전하게 착륙`,
          landingOf: c.left.actorId ?? 'craft',
        });
        return;
      }
      // Sign conditions read as a state, not a scale.
      if (
        c.left.kind === 'metric' &&
        ['energy', 'radialSpeed'].includes(c.left.metric) &&
        Math.abs(c.right.value) < 1e-12
      ) {
        const up = c.operator === 'gt' || c.operator === 'gte';
        const t = targetName(stage, c.left.targetId);
        out.push({
          kind: 'event',
          path,
          sign: up ? 1 : -1,
          label:
            c.left.metric === 'energy'
              ? up
                ? `${t} 중력에서 벗어남`
                : `${t} 중력에 붙잡힘`
              : up
                ? `${t}에서 멀어지는 중`
                : `${t}에 다가가는 중`,
        });
        return;
      }
      const key = JSON.stringify(c.left);
      let g = gauges.get(key);
      if (!g) {
        const metric = c.left.kind === 'metric' ? c.left.metric : '';
        g = {
          kind: 'gauge',
          key,
          paths: [],
          icon: metric,
          label: shortLabel(stage, c.left),
          unit: unitText(metrics[metric]?.unit),
          scale: 0,
        };
        gauges.set(key, g);
        out.push(g);
      }
      g.paths.push(path);
      const v = c.right.value;
      if (c.operator === 'gte' || c.operator === 'gt') g.min = Math.max(g.min ?? -Infinity, v);
      else if (c.operator === 'lte' || c.operator === 'lt') g.max = Math.min(g.max ?? Infinity, v);
      else {
        g.min = v;
        g.max = v;
      }
      return;
    }
    if (c.kind === 'all' || c.kind === 'any' || c.kind === 'sequence')
      return c.children.forEach((child, i) => walk(child, `${path}.${i}`, depth + 1));
    if (c.kind === 'hold') {
      // The hold comes after the rows it holds, so its label points up at them and at the
      // goal's title (user, 2026-12-03).
      walk(c.child, `${path}.child`, depth + 1);
      out.push({ kind: 'hold', path, duration: c.duration });
      return;
    }
    if (c.kind === 'once' || c.kind === 'not') return walk(c.child, `${path}.child`, depth + 1);
    if (c.kind === 'reference') {
      const g = stage.goals.find((x) => x.id === c.goalId);
      if (g) walk(g.condition, `${path}.ref:${g.id}`, depth + 1);
      return;
    }
    if (c.kind === 'event' && (c.event === 'gate' || c.event === 'collision'))
      out.push({
        kind: 'event',
        path,
        label: `${targetName(stage, c.targetId)} ${c.event === 'gate' ? '통과' : '닿기'}`,
      });
  };
  walk(goal.condition, 'root', 0);
  // "Landed on X" and "landed safely" of the same craft read as one line.
  for (let i = out.length - 1; i >= 0; i--) {
    const a = out[i];
    if (a.kind === 'event' && a.landingOf && !a.label.includes('에 안전하게'))
      if (out.some((b, j) => j !== i && b.kind === 'event' && b.landingOf === a.landingOf))
        out.splice(i, 1);
  }
  for (const g of gauges.values()) {
    const top = Math.max(
      Number.isFinite(g.max ?? NaN) ? g.max! : 0,
      Number.isFinite(g.min ?? NaN) ? g.min! : 0,
    );
    // Room on both sides of the zone so a needle outside it still shows.
    g.scale = g.max !== undefined && g.min === undefined ? g.max * 3 : top * 1.6 || 1;
  }
  return out;
}

const pct = (v: number, s: number) => Math.max(0, Math.min(100, (v / s) * 100));
const num = (v: number) =>
  Math.abs(v) >= 10 ? v.toFixed(1) : Math.abs(v) >= 1 ? v.toFixed(2) : v.toFixed(3);

/**
 * One goal drawn as gauges. `p` (progress) adds needles: the latest sample while
 * flying (`live`), the best sample after a flight.
 */
export function goalGaugesHtml(
  stage: Stage,
  goal: Goal,
  p?: GoalProgress,
  mode: 'brief' | 'live' | 'best' = 'brief',
) {
  const parts = goalParts(stage, goal);
  if (!parts.length) return '';
  return `<div class="goal-gauges">${parts
    .filter((part) => !(part.kind === 'event' && part.label.trim() === goal.title.trim()))
    .filter(
      (part, i, all) =>
        part.kind !== 'event' ||
        all.findIndex((x) => x.kind === 'event' && x.label === part.label) === i,
    )
    .map((part) => {
      if (part.kind === 'event') {
        const last = p?.series?.[part.path]?.v.at(-1);
        const done =
          !!p?.complete ||
          !!p?.conditionMemory?.[part.path]?.latched ||
          (part.sign !== undefined && last !== undefined && last * part.sign > 0) ||
          (part.landingOf !== undefined && last !== undefined && last >= 1);
        return `<div class="gg-row gg-event ${done ? 'ok' : ''}">${icon(part.sign ? 'radialSpeed' : part.label.startsWith('엔진') ? 'fuel' : part.label.includes('바퀴') ? 'speed' : 'distance')}<span class="gg-label">${escape(part.label)}</span><b>${done ? '✓' : ''}</b></div>`;
      }
      if (part.kind === 'hold') {
        const held = p?.complete ? part.duration : (p?.conditionMemory?.[part.path]?.hold ?? 0);
        // The same row in every mode (an empty track before a flight), so the goal panel
        // keeps its height from planning to flight.
        if (mode === 'brief')
          return `<div class="gg-row gg-hold">${icon('time')}<span class="gg-label">위 상태로 버티기</span><b class="gg-target">${part.duration.toFixed(1)}<small>초</small></b><div class="gg-track"><i class="gg-fill" style="width:0%"></i></div></div>`;
        return `<div class="gg-row gg-hold">${icon('time')}<span class="gg-label">버티기</span><b class="gg-target">${Math.min(held, part.duration).toFixed(1)} / ${part.duration.toFixed(1)}<small>초</small></b><div class="gg-track"><i class="gg-fill" style="width:${pct(held, part.duration)}%"></i></div></div>`;
      }
      const lo = part.min ?? 0,
        hi = part.max ?? part.scale;
      let value: number | undefined;
      if (p && mode === 'live')
        value = part.paths
          .map((x) => p.series?.[x]?.v.at(-1))
          .find((v): v is number => v !== undefined);
      // The joint reading, when one holds this part: every needle at the same moment.
      const together =
        p && mode === 'best'
          ? Object.entries(p.closest ?? {})
              .filter(([k, v]) => k.endsWith('#joint') && v.parts && v.distance > 0)
              .map(([, v]) => v)
              .sort((a, b) => a.distance - b.distance)
              .flatMap((v) => v.parts!)
              .find((x) => part.paths.includes(x.path))
          : undefined;
      if (together) value = together.value;
      else if (p && mode === 'best') {
        const c = part.paths
          .map((x) => p.closest?.[x])
          .filter((x) => !!x)
          .sort((a, b) => b!.distance - a!.distance)[0];
        value = c?.value;
      }
      const inside = value !== undefined && value >= lo - 1e-9 && value <= hi + 1e-9;
      const target =
        part.min !== undefined && part.max !== undefined
          ? `${num(part.min)}–${num(part.max)}`
          : part.min !== undefined
            ? `≥ ${num(part.min)}`
            : `≤ ${num(part.max!)}`;
      return `<div class="gg-row">${icon(part.icon)}<span class="gg-label">${escape(part.label)}</span><b class="gg-target">${target}<small>${escape(part.unit)}</small></b><div class="gg-track"><i class="gg-zone" style="left:${pct(lo, part.scale)}%;width:${pct(hi, part.scale) - pct(lo, part.scale)}%"></i>${
        value !== undefined
          ? `<i class="gg-needle ${inside ? 'ok' : 'off'}" style="left:${pct(value, part.scale)}%"><span>${num(value)}</span></i>`
          : ''
      }</div></div>`;
    })
    .join('')}</div>`;
}
