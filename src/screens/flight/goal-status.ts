import type { Goal, Run } from '../../world/types';
import { metrics } from '../../world/metrics';
import { withUnit } from '../../app/units';
import { goalMiss } from '../../world/goal-miss';
import type { JointPart } from '../../world/conditions';
export function goalStatus(goal: Goal, run?: Run): string {
  if (!run) return '시작 전';
  const progress = run.goals[goal.id];
  if (progress?.complete) return '완료';
  if (goal.dependsOn.some((id) => !run.goals[id]?.complete)) return '잠김';
  if (run.time < goal.startTime) return '시작 전';
  if (!goal.endTimeUnlimited && run.time > goal.endTime + 1e-9) return '놓침';
  if (goal.condition.kind === 'hold') {
    const held = progress?.conditionMemory?.root?.hold ?? 0;
    if (held > 0) return `유지 중 ${held.toFixed(1)}/${goal.condition.duration.toFixed(1)}초`;
  }
  return '진행 중';
}

const EVENT_LABEL: Record<string, string> = {
  'event:collision': '닿기',
  'event:gate': '통과',
  'event:deployment': '전개',
  'event:burn': '연소',
  'event:separation': '분리',
};
const side = (op: string) =>
  ['gte', 'gt'].includes(op) ? '≥ ' : ['lte', 'lt'].includes(op) ? '≤ ' : '';
/** One part of a goal as measured: "상대속력 0.31 u/s (≤ 0.06 u/s)". */
export function partText(x: JointPart) {
  if (x.metric.startsWith('event:'))
    return `${EVENT_LABEL[x.metric] ?? '사건'} ${x.met ? '있음' : '없음'}`;
  if (x.metric === 'hold')
    return `버틴 시간 ${x.value.toFixed(1)}초 (${x.target.toFixed(1)}초 필요)`;
  const m = metrics[x.metric];
  return `${m?.label ?? x.metric} ${withUnit(x.value.toFixed(2), m?.unit)} (${side(x.operator)}${withUnit(x.target.toFixed(2), m?.unit)})`;
}
/**
 * Closest approach so far to an unmet goal. A goal that needs several things at once is
 * read at the one moment they were together least far from it, every part at that same
 * moment ("12.4초 · 거리 0.15 u (≤ 0.20 u) · 상대속력 0.31 u/s (≤ 0.06 u/s)"); never the
 * best of each part taken at different moments.
 */
export function goalNearest(progress: Run['goals'][string] | undefined) {
  if (!progress || progress.complete) return '';
  const near = goalMiss(progress);
  if (!near) return '';
  if (near.parts)
    return `함께 가장 가까웠던 ${near.time.toFixed(1)}초 · ${near.parts.map(partText).join(' · ')}`;
  const m = metrics[near.metric];
  return `${m?.label ?? near.metric} 최근접 ${withUnit(near.value.toFixed(2), m?.unit)} · 기준 ${side(near.operator)}${withUnit(near.target.toFixed(2), m?.unit)}`;
}
