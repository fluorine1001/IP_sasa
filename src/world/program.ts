import { isChained } from './event-schedule';
import { launchWindowTime } from './launch-window';
import { length, scale } from '../physics/vector';
import { apsisNames, headingLabel, type Apsis } from './heading';

import type { Stage, RoutePlan } from './types';
export type ProgramEvent = {
  id: string;
  time: number;
  kind: 'ignite' | 'stop' | 'turn' | 'separate' | 'push' | 'sensor' | 'deploy' | 'burn';
  label: string;
  actorId: string;
};
export function plannedSeparationPart(stage: Stage, plan: RoutePlan, id: string) {
  const commands = [...(plan.engineCommands ?? [])].sort((a, b) => a.time - b.time);
  const at = commands.findIndex((command) => command.id === id);
  const index = commands.slice(0, at).filter((command) => command.separate).length;
  return stage.rocket?.parts[index];
}
export function programEvents(plan: RoutePlan): ProgramEvent[] {
  return [
    {
      id: 'launch',
      time: 0,
      kind: 'ignite' as const,
      label: '0초 · 초기 엔진 출력',
      actorId: 'craft',
    },
    ...(plan.engineCommands ?? []).flatMap((c) => {
      const base = { id: c.id, time: c.time, actorId: c.actorId };
      if (c.releasePayload)
        return [
          { ...base, actorId: c.releasePayload, kind: 'deploy' as const, label: '탑재 위성 분리' },
        ];
      if (c.separate)
        return [
          {
            ...base,
            kind: 'separate' as const,
            label: triggerText(c) + '단 분리 · 다음 엔진은 꺼짐',
          },
        ];
      if (c.burn)
        return [
          {
            ...base,
            kind: 'burn' as const,
            label: `${triggerText(c.burn)}연소 Δv ${formatDv(c.burn.dv)} · ${headingLabel(c.burn.heading)}`,
          },
        ];
      const labels: ProgramEvent[] = [];
      if (c.throttle !== undefined)
        labels.push({
          ...base,
          kind: c.throttle > 0 ? 'ignite' : 'stop',
          label:
            triggerText(c) +
            (c.throttle > 0
              ? '엔진 출력 ' + Math.round(c.throttle * 100) + '%'
              : '엔진 끄기 · 관성 비행'),
        });
      if (c.direction || c.heading || c.rotate !== undefined)
        labels.push({
          ...base,
          id: c.throttle === undefined ? c.id : c.id + ':turn',
          kind: 'turn',
          label:
            triggerText(c) +
            (c.rotate !== undefined
              ? '지금 방향에서 ' + rotateText(c.rotate)
              : c.heading
                ? headingLabel(c.heading) + ' 유지'
                : '방향 전환'),
        });
      return labels;
    }),
    ...plan.impulses.map((c) => ({
      id: c.id,
      time: c.time,
      kind: 'push' as const,
      label:
        '추진 · 속력 변화 ' +
        formatDv(c.magnitude ?? length(c.vector)) +
        (c.rotate !== undefined
          ? ' · 기수 방향' + (Math.abs(c.rotate) > 0.05 ? '에서 ' + rotateText(c.rotate) : '')
          : c.heading
            ? ' · ' + headingLabel(c.heading)
            : '') +
        (c.at ? ' · ' + triggerText(c).trim() : ''),
      actorId: 'craft',
    })),
  ].sort((a, b) => a.time - b.time);
}
export function launchReadout(stage: Stage, plan: RoutePlan) {
  const throttle = launchFraction(stage, plan);
  if (!stage.rocket) return { powered: false as const, speed: length(plan.launch), throttle };
  const part = stage.rocket.parts[0];
  const mass =
    stage.rocket.payloadMass +
    (stage.rocket.payloads ?? []).reduce((m, p) => m + p.mass, 0) +
    stage.rocket.parts.reduce((m, p) => m + p.dryMass + p.fuelMass, 0);

  return {
    powered: true as const,
    throttle,
    thrust: part.thrust * throttle,
    mass,
    acceleration: (part.thrust * throttle) / mass,
    fullAcceleration: part.thrust / mass,
    fuelSeconds:
      part.thrust * throttle > 0
        ? (part.fuelMass * part.exhaustSpeed) / (part.thrust * throttle)
        : Infinity,
  };
}
export function launchFraction(stage: Stage, plan: RoutePlan) {
  return stage.rules.launchLimit > 0 ? length(plan.launch) / stage.rules.launchLimit : 0;
}
export function programWarnings(stage: Stage, plan: RoutePlan): string[] {
  const warnings: string[] = planConstraints(stage, plan);
  if (plan.impulses.reduce((n, c) => n + pushSize(c), 0) > stage.rules.maneuverBudget + 1e-8)
    warnings.push('수정 추진 예약 합계가 장치의 여유를 넘습니다.');
  if (!stage.rocket) return warnings;
  const config = stage.rocket;
  // A held launch lights the engine only at its window: no fuel burns on the pad.
  const lift = (plan.launchHold && launchWindowTime(stage, plan)) || 0;
  let index = 0,
    throttle = Math.min(1, launchFraction(stage, plan)),
    time = lift;
  const fuel = config.parts.map((p) => p.fuelMass),
    ignitions = config.parts.map((_, i) => (i === 0 && throttle > 0 ? 1 : 0));
  const cutoff = launchCutoffTime(stage, plan) + lift;
  // An item armed on an orbital event (원점, 다가갔을 때 …) acts at an unknown later moment,
  // not at the time it was armed: it is read after the clocked and chained ones.
  const armed = (c: { at?: Apsis }) => !!c.at && c.at !== 'after';
  const commands = [
    ...(plan.engineCommands ?? []).filter((c) => c.actorId === 'craft'),
    ...(Number.isFinite(cutoff)
      ? [{ id: 'launch-cutoff', time: cutoff, actorId: 'craft', throttle: 0 }]
      : []),
  ].sort((a, b) => Number(armed(a)) - Number(armed(b)) || a.time - b.time);
  for (const c of commands) {
    const p = config.parts[index];
    const at = armed(c) ? Math.max(time, c.time) : Math.max(lift, c.time);
    if (p)
      fuel[index] = Math.max(0, fuel[index] - ((at - time) * p.thrust * throttle) / p.exhaustSpeed);
    if (p && fuel[index] <= 1e-8) throttle = 0;
    time = at;
    if (c.releasePayload) continue;
    if (c.separate) {
      if (index >= config.parts.length - 1)
        warnings.push(
          c.time.toFixed(1) + '초: 마지막 추진단까지 버립니다. 이후에는 추진할 수 없습니다.',
        );
      index++;
      throttle = 0;
    } else if (c.burn) {
      const p = config.parts[index];
      if (!p || fuel[index] <= 1e-8) {
        warnings.push(c.time.toFixed(1) + '초: 연소할 엔진에 연료가 없습니다.');
        continue;
      }
      if (throttle === 0 && ++ignitions[index] > p.ignitionLimit)
        warnings.push(c.time.toFixed(1) + '초: 엔진 재점화 한도를 넘습니다.');
      const mass =
        config.payloadMass +
        (config.payloads ?? []).reduce((m, q) => m + q.mass, 0) +
        config.parts.slice(index).reduce((m, q, i) => m + q.dryMass + fuel[index + i], 0);
      const spent = mass * (1 - Math.exp(-c.burn.dv / p.exhaustSpeed));
      // A matching burn stops by itself once matched: its Δv is a ceiling, not a need.
      if (spent > fuel[index] + 1e-9 && c.burn.heading.frame !== 'match')
        warnings.push(
          c.time.toFixed(1) +
            '초: 연료가 Δv ' +
            (p.exhaustSpeed * Math.log(mass / (mass - fuel[index]))).toFixed(2) +
            ' u/s만큼만 남습니다.',
        );
      fuel[index] = Math.max(0, fuel[index] - spent);
      // A burn ends with the engine off, after a duration the clock above does not model.
      throttle = 0;
    } else if (c.throttle !== undefined) {
      if (c.throttle > 0 && (!config.parts[index] || fuel[index] <= 1e-8))
        warnings.push(c.time.toFixed(1) + '초: 켜려는 엔진에 연료가 없습니다.');
      if (
        c.throttle > 0 &&
        throttle === 0 &&
        config.parts[index] &&
        ++ignitions[index] > config.parts[index].ignitionLimit
      )
        warnings.push(c.time.toFixed(1) + '초: 엔진 재점화 한도를 넘습니다.');
      throttle = c.throttle;
    }
  }
  return warnings;
}
export function heading(stage: Stage, degrees: number) {
  const angle = (stage.launchAngle ?? 0) + (degrees * Math.PI) / 180;
  return { x: Math.cos(angle), y: Math.sin(angle) };
}
export function launchAt(stage: Stage, degrees: number, percent: number) {
  // JSON v2 retains the old vector carrier; powered flight reads only its magnitude as throttle.
  return scale(
    heading(stage, stage.rocket ? 0 : degrees),
    (stage.rules.launchLimit * percent) / 100,
  );
}

export type CommandKind = 'burn' | 'ignite' | 'stop' | 'turn' | 'separate' | 'push' | 'deploy';
export const commandNames: Record<CommandKind, string> = {
  burn: '연소',
  ignite: '엔진 출력',
  stop: '엔진 끄기',
  turn: '방향 회전',
  separate: '단 분리',
  push: '수정 추진',
  deploy: '탑재체 분리',
};
export function timelineDuration(stage: Stage) {
  return stage.rules.timelineDuration ?? stage.rules.maxTime;
}
export function missionTimeLimit(stage: Stage) {
  return stage.rules.maxTimeUnlimited ? Infinity : stage.rules.maxTime;
}
/** The latest time a reservation may take: the mission's own limit (user, 2026-12-02: every
 *  time within the mission can be reserved; the timeline is a window that pans across it, its
 *  `timelineDuration` only the window's width). */
export function planningTimeLimit(stage: Stage) {
  return missionTimeLimit(stage);
}
export function commandUsage(plan: RoutePlan): Record<CommandKind, number> {
  const count = {
    burn: 0,
    ignite: 0,
    stop: 0,
    turn: 0,
    separate: 0,
    push: plan.impulses.length,
    deploy: 0,
  };
  for (const c of plan.engineCommands ?? []) {
    if (c.releasePayload) count.deploy++;
    else if (c.separate) count.separate++;
    else if (c.burn) count.burn++;
    else {
      if (c.throttle !== undefined) count[c.throttle > 0 ? 'ignite' : 'stop']++;
      if (c.direction || c.heading || c.rotate !== undefined) count.turn++;
    }
  }
  return count;
}
export function canAddCommand(stage: Stage, plan: RoutePlan, kind: CommandKind) {
  if (
    kind === 'deploy' &&
    !stage.rocket?.payloads?.some(
      (p) => !(plan.engineCommands ?? []).some((c) => c.releasePayload === p.id),
    )
  )
    return false;
  if (kind === 'push' && stage.rules.maneuverBudget <= 0) return false;
  if (kind === 'push' ? !!stage.rocket : !stage.rocket) return false;
  if (kind === 'separate' && commandUsage(plan).separate >= (stage.rocket?.parts.length ?? 0))
    return false;
  if (kind === 'burn' && !stage.rocket) return false;
  const limit = burnAwareLimit(stage, kind);
  return limit === undefined || commandUsage(plan)[kind] < limit;
}
export function planConstraints(stage: Stage, plan: RoutePlan): string[] {
  const out: string[] = [];
  const releases = (plan.engineCommands ?? []).filter((c) => c.releasePayload);
  if (
    new Set(releases.map((c) => c.releasePayload)).size !== releases.length ||
    releases.some(
      (c) =>
        !stage.rocket?.payloads?.some((p) => p.id === c.releasePayload) ||
        c.actorId !== 'craft' ||
        c.separate ||
        c.throttle !== undefined ||
        c.direction,
    )
  )
    out.push('탑재체는 하나씩 한 번만 독립적으로 분리할 수 있습니다.');
  if (stage.rocket && plan.impulses.length)
    out.push('연료 로켓은 순간 속도 변경을 사용할 수 없습니다. 점화·회전·정지를 예약하세요.');
  const usage = commandUsage(plan);
  for (const kind of Object.keys(usage) as CommandKind[]) {
    const limit = burnAwareLimit(stage, kind);
    if (limit !== undefined && usage[kind] > limit)
      out.push(commandNames[kind] + ' 예약 한도 ' + limit + '회를 넘습니다.');
  }
  if (
    [...plan.impulses, ...(plan.engineCommands ?? [])].some(
      (c) =>
        !Number.isFinite(c.time) ||
        c.time < 0 ||
        // A chained reservation's time is only an estimate for drawing; it runs on its chain.
        (c.time > planningTimeLimit(stage) && !isChained(c)),
    )
  )
    out.push('조작 시각은 0초부터 임무 시간 ' + planningTimeLimit(stage) + '초 안에 지정하세요.');
  return out;
}

/** Δv burns share the ignition allowance when a stage sets no separate burn limit. */
function burnAwareLimit(stage: Stage, kind: CommandKind) {
  const limits = stage.rules.commandLimits as Partial<Record<CommandKind, number>> | undefined;
  return kind === 'burn' ? (limits?.burn ?? limits?.ignite) : limits?.[kind];
}
/** Speed change of a cold-gas push, fixed or relative. */
export function pushSize(c: { vector: { x: number; y: number }; magnitude?: number }) {
  return c.magnitude ?? length(c.vector);
}
/** Seconds until a powered launch with a Δv cutoff stops (Infinity without one). */
export function launchCutoffTime(stage: Stage, plan: RoutePlan) {
  const config = stage.rocket,
    throttle = Math.min(1, launchFraction(stage, plan));
  if (!config || plan.launchDv === undefined || throttle <= 0) return Infinity;
  const p = config.parts[0];
  const mass =
    config.payloadMass +
    (config.payloads ?? []).reduce((m, q) => m + q.mass, 0) +
    config.parts.reduce((m, q) => m + q.dryMass + q.fuelMass, 0);
  const spent = Math.min(p.fuelMass, mass * (1 - Math.exp(-plan.launchDv / p.exhaustSpeed)));
  return spent / ((p.thrust * throttle) / p.exhaustSpeed);
}

/** "이후 첫 원점에서 ", "높이 0.30 u까지 내려오면 ", or "" for a timed command. */
export function triggerText(t: {
  at?: Apsis;
  altitude?: number;
  delay?: number;
  atAngle?: number;
  ref?: string;
}) {
  if (!t.at) return '';
  if (t.at === 'after' && t.ref === 'launch' && !t.delay) return '발사 연소가 끝나면 ';
  if (t.at === 'altitude') return `높이 ${(t.altitude ?? 0).toFixed(2)} u까지 내려오면 `;
  // The only other 'after' is a cut's burn length after its own ignition.
  if (t.at === 'after') return `점화 ${(t.delay ?? 0).toFixed(2)}초 뒤 `;
  if (t.at === 'angle') return `위치각 ${Math.round(t.atAngle ?? 0)}°에서 `;
  if (t.at === 'phase') return `목표 각도 ${Math.round(t.atAngle ?? 0)}°에서 `;
  if (t.at === 'near') return `목표 ${(t.altitude ?? 0).toFixed(2)} u 안에 들면 `;
  if (t.at === 'speed') return `속력 ${(t.altitude ?? 0).toFixed(2)} u/s에서 `;
  if (t.at === 'apo-height') return `먼 끝 높이 ${(t.altitude ?? 0).toFixed(2)} u에서 `;
  if (t.at === 'peri-height') return `가까운 끝 높이 ${(t.altitude ?? 0).toFixed(2)} u에서 `;
  return `이후 첫 ${apsisNames[t.at]}에서 `;
}
/** "반시계 30°" / "시계 15.5°" / "0°": a relative turn in the map's own sense words. */
export function rotateText(deg: number) {
  const a = Math.abs(deg),
    n = Number.isInteger(a) ? String(a) : a.toFixed(1);
  return a < 0.05 ? '0°' : (deg > 0 ? '반시계 ' : '시계 ') + n + '°';
}
/** Δv as players type it: three decimals for small burns, two for large ones. */
export function formatDv(v: number) {
  return Math.abs(v) < 0.1 ? v.toFixed(3) : v.toFixed(2);
}
