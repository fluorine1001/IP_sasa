import { add, dot, length, scale, sub, type Vec } from '../physics/vector.ts';
import { objectPosition, bodyPosition } from './celestial.ts';
import { metrics } from './metrics.ts';
import { expressionValue, calculationLabels, type Expression } from './expressions.ts';
import type { GoalContext, GoalProgress } from './types.ts';
export { metrics } from './metrics.ts';
export { expressionValue, calculationLabels, calculationArity } from './expressions.ts';
export type { Expression, Calculation, WindowMemory, WindowOperation } from './expressions.ts';
export type Condition =
  | { kind: 'reference'; goalId: string }
  | {
      kind: 'compare';
      left: Expression;
      operator: 'lt' | 'lte' | 'gt' | 'gte' | 'eq';
      right: Expression;
    }
  | { kind: 'all' | 'any' | 'sequence'; children: Condition[] }
  | { kind: 'not' | 'once'; child: Condition }
  | { kind: 'hold'; duration: number; child: Condition }
  | { kind: 'capture'; key: string; value: Expression; when: Condition }
  | {
      kind: 'quantify';
      actorIds: string[];
      targetIds?: string[];
      mode: 'all' | 'any' | 'atLeast';
      count?: number;
      excludeSelf?: boolean;
      child: Condition;
    }
  | {
      kind: 'event';
      event: 'collision' | 'gate' | 'deployment' | 'burn' | 'separation';
      targetId: string;
      actorId?: string;
    };
export type ConditionMemory = Record<
  string,
  {
    hold: number;
    index: number;
    latched: boolean;
    lastAngle?: number;
    travel?: number;
    position?: Vec;
  }
>;
/** One part of a goal as it stood at one moment (for "everything at once" readings). */
export type JointPart = {
  path: string;
  metric: string;
  targetId: string;
  operator: string;
  target: number;
  value: number;
  met: boolean;
};
/** This step's reading of each compare/event, so an `all` can read its parts together. */
const now = new WeakMap<GoalProgress, Map<string, { distance: number; part: JointPart }>>();
const reading = (p: GoalProgress) => {
  let m = now.get(p);
  if (!m) now.set(p, (m = new Map()));
  return m;
};
export function evaluateCondition(
  node: Condition,
  c: GoalContext,
  p: GoalProgress,
  path = 'root',
): boolean {
  return evaluateNode(node, c, p, path) === true;
}
function evaluateNode(
  node: Condition,
  c: GoalContext,
  p: GoalProgress,
  path: string,
): boolean | undefined {
  p.conditionMemory ??= {};
  const memory = (p.conditionMemory[path] ??= { hold: 0, index: 0, latched: false });
  if (node.kind === 'reference') {
    if (c.references?.includes(node.goalId)) return undefined;
    const goal = c.stage.goals.find((g) => g.id === node.goalId);
    if (
      !goal ||
      goal.dependsOn.some((id) => !c.run.goals[id]?.complete) ||
      c.run.time < goal.startTime - 1e-9 ||
      (!goal.endTimeUnlimited && c.run.time > goal.endTime + 1e-9)
    )
      return false;
    const scope = `${path}.ref:${goal.id}`;
    const previousTime = Math.max(
      c.previousTime,
      goal.startTime,
      ...goal.dependsOn.map((id) => c.run.goals[id]?.completedAt ?? c.previousTime),
    );
    return evaluateNode(
      goal.condition,
      {
        ...c,
        previousTime,
        dt: Math.max(0, c.run.time - previousTime),
        references: [...(c.references ?? []), goal.id],
        bindings: { ...c.bindings, scope },
      },
      p,
      scope,
    );
  }
  if (node.kind === 'quantify') {
    const values: (boolean | undefined)[] = [];
    for (const actorId of node.actorIds)
      for (const targetId of node.targetIds ?? [c.bindings?.targetId ?? '']) {
        if (node.excludeSelf && actorId === targetId) continue;
        const scope = `${path}.${actorId}.${targetId}`;
        values.push(
          evaluateNode(node.child, { ...c, bindings: { actorId, targetId, scope } }, p, scope),
        );
      }
    if (!values.length) return undefined;
    const passed = values.filter((v) => v === true).length;
    p.ratio = passed / values.length;
    const needed =
      node.mode === 'all' ? values.length : node.mode === 'any' ? 1 : (node.count ?? 1);
    return passed >= needed
      ? true
      : passed + values.filter((v) => v === undefined).length < needed
        ? false
        : undefined;
  }
  if (node.kind === 'compare') {
    const a = expressionValue(node.left, c, p, `${path}.left`),
      b = expressionValue(node.right, c, p, `${path}.right`);
    if (!Number.isFinite(a) || !Number.isFinite(b)) {
      reading(p).delete(path);
      return undefined;
    }
    {
      const missing =
        node.operator === 'gte' || node.operator === 'gt'
          ? Math.max(0, b - a)
          : node.operator === 'lte' || node.operator === 'lt'
            ? Math.max(0, a - b)
            : Math.abs(a - b);
      const distance = missing / Math.max(Math.abs(b), 1e-9);
      if (c.run.recordSeries) recordSample(p, path, node, a, b, c.run.time);
      // A reading over a window (a lap's coverage, a running minimum) already sums up many
      // moments: it is shown on its own, never mixed into an "at once" reading.
      if (node.left.kind === 'window' || node.right.kind === 'window') reading(p).delete(path);
      else
        reading(p).set(path, {
          // Against a zero target there is no scale: the shortfall itself is the distance.
          distance: Math.abs(b) > 1e-6 ? distance : missing,
          part: {
            path,
            metric: node.left.kind === 'metric' ? node.left.metric : '관측값',
            targetId: node.left.kind === 'metric' ? (node.left.targetId ?? '') : '',
            operator: node.operator,
            target: b,
            value: a,
            met: distance === 0,
          },
        });
      p.closest ??= {};
      if (!p.closest[path] || distance < p.closest[path].distance)
        p.closest[path] = {
          metric: node.left.kind === 'metric' ? node.left.metric : '관측값',
          targetId: node.left.kind === 'metric' ? node.left.targetId : '',
          operator: node.operator,
          target: b,
          value: a,
          time: c.run.time,
          distance,
        };
    }
    switch (node.operator) {
      case 'lt':
        return a < b;
      case 'lte':
        return a <= b;
      case 'gt':
        return a > b;
      case 'gte':
        return a >= b;
      case 'eq':
        return Math.abs(a - b) <= 1e-6;
    }
  }
  if (node.kind === 'all' || node.kind === 'any') {
    const values = node.children.map((child, i) => evaluateNode(child, c, p, `${path}.${i}`));
    // Everything at once: how far the worst part was at this moment, and the moment it was
    // least far. Parts read at different moments can each look met while the goal never
    // was; this is the one reading that tells a player whether a change brought it closer.
    if (node.kind === 'all') {
      const r = reading(p);
      const parts: { distance: number; part: JointPart }[] = [];
      node.children.forEach((child, i) => {
        const key = `${path}.${i}`;
        if (child.kind === 'compare') {
          const x = r.get(key);
          if (x) parts.push(x);
        } else if (child.kind === 'hold') {
          const held = p.conditionMemory?.[key]?.hold ?? 0;
          const ratio = child.duration > 0 ? Math.min(1, held / child.duration) : 0;
          parts.push({
            distance: 1 - ratio,
            part: {
              path: key,
              metric: 'hold',
              targetId: '',
              operator: 'gte',
              target: child.duration,
              value: Math.min(held, child.duration),
              met: ratio >= 1 - 1e-9,
            },
          });
        } else if (child.kind === 'event')
          parts.push({
            distance: values[i] === true ? 0 : 1,
            part: {
              path: key,
              metric: 'event:' + child.event,
              targetId: child.targetId,
              operator: 'eq',
              target: 1,
              value: values[i] === true ? 1 : 0,
              met: values[i] === true,
            },
          });
      });
      // Parts that are themselves timed (a hold, a nested group) keep their own readings.
      const direct = node.children.filter(
        (x) => x.kind === 'compare' || x.kind === 'event' || x.kind === 'hold',
      );
      if (parts.length >= 2 && parts.length === direct.length) {
        const distance = Math.max(...parts.map((x) => x.distance));
        p.closest ??= {};
        const key = `${path}#joint`;
        if (!p.closest[key] || distance < p.closest[key].distance)
          p.closest[key] = {
            metric: '함께',
            targetId: '',
            operator: 'all',
            target: 0,
            value: distance,
            time: c.run.time,
            distance,
            parts: parts.map((x) => x.part),
          };
      }
    }
    const done =
      node.kind === 'all'
        ? values.includes(false)
          ? false
          : values.includes(undefined)
            ? undefined
            : true
        : values.includes(true)
          ? true
          : values.includes(undefined)
            ? undefined
            : false;
    if (path === 'root') p.ratio = values.filter(Boolean).length / Math.max(1, values.length);
    return done;
  }
  if (node.kind === 'sequence') {
    if (memory.index >= node.children.length) return true;
    const active = evaluateNode(node.children[memory.index], c, p, `${path}.${memory.index}`);
    if (active === true) memory.index++;
    p.ratio = memory.index / node.children.length;
    return active === undefined ? undefined : memory.index >= node.children.length;
  }
  if (node.kind === 'not') {
    const value = evaluateNode(node.child, c, p, `${path}.child`);
    return value === undefined ? undefined : !value;
  }
  if (node.kind === 'once') {
    if (memory.latched) return true;
    const value = evaluateNode(node.child, c, p, `${path}.child`);
    if (value === true) memory.latched = true;
    return value;
  }
  if (node.kind === 'hold') {
    const active = evaluateNode(node.child, c, p, `${path}.child`);
    memory.hold = active ? memory.hold + c.dt : 0;
    p.ratio =
      node.duration > 0 ? Math.min(1, memory.hold / node.duration) : Number(active === true);
    return active === undefined ? undefined : active && memory.hold + 1e-8 >= node.duration;
  }
  if (node.kind === 'capture') {
    p.checkpoints ??= {};
    const key = c.bindings ? c.bindings.scope + ':' + node.key : node.key;
    if (Object.hasOwn(p.checkpoints, key)) return true;
    const ready = evaluateNode(node.when, c, p, `${path}.when`);
    if (ready !== true) return ready;
    const value = expressionValue(node.value, c, p, `${path}.value`);
    if (!Number.isFinite(value)) return undefined;
    p.checkpoints[key] = { value, time: c.run.time };
    return true;
  }
  if (node.kind === 'event') {
    if (
      (node.actorId === '$actor' && !c.bindings?.actorId) ||
      (node.targetId === '$target' && !c.bindings?.targetId)
    )
      return undefined;
    const eventNode = {
      ...node,
      actorId: node.actorId === '$actor' ? c.bindings?.actorId : node.actorId,
      targetId: node.targetId === '$target' ? (c.bindings?.targetId ?? '') : node.targetId,
    };
    if (eventNode.event === 'separation')
      return (
        Math.abs((c.run.rocket?.separatedAt[eventNode.targetId] ?? -Infinity) - c.previousTime) <
        1e-8
      );
    if (eventNode.event === 'collision') {
      if (eventNode.actorId && eventNode.actorId !== 'craft') {
        const actor = c.run.detached.find((a) => a.id === eventNode.actorId);
        if (!actor) return undefined;
        return ['landed', 'crashed'].includes(actor.status) && actor.bodyId === eventNode.targetId;
      }
      return (
        c.collisionBodyId === eventNode.targetId || c.run.landed?.bodyId === eventNode.targetId
      );
    }
    if (eventNode.event === 'deployment')
      return (c.run.plan.deployments ?? []).some(
        (b) => Math.abs(b.time - c.previousTime) < 1e-8 && c.run.applied.has(b.id),
      );
    if (eventNode.event === 'burn')
      return (
        ((!eventNode.actorId || eventNode.actorId === 'craft') &&
          c.previousTime === 0 &&
          length(c.run.initialPlan?.launch ?? c.run.plan.launch) > 1e-9) ||
        ((!eventNode.actorId || eventNode.actorId === 'craft') &&
          c.run.plan.impulses.some(
            (b) =>
              Math.abs(b.time - c.previousTime) < 1e-8 &&
              length(b.vector) > 1e-9 &&
              c.run.applied.has(b.id),
          )) ||
        (c.run.plan.engineCommands ?? []).some(
          (b) =>
            Math.abs(b.time - c.previousTime) < 1e-8 &&
            (!eventNode.actorId || (b.actorId ?? 'craft') === eventNode.actorId) &&
            (b.throttle ?? 0) > 0 &&
            c.run.applied.has(b.id),
        )
      );
    const object = c.stage.objects.find((o) => o.id === eventNode.targetId && o.kind === 'gate');
    if (!object) return false;
    const actor =
        eventNode.actorId && eventNode.actorId !== 'craft'
          ? c.run.detached.find((a) => a.id === eventNode.actorId)
          : undefined,
      body =
        eventNode.actorId && eventNode.actorId !== 'craft'
          ? c.stage.bodies.find((b) => b.id === eventNode.actorId)
          : undefined;
    if (
      eventNode.actorId &&
      eventNode.actorId !== 'craft' &&
      ((!actor && !body) || actor?.status === 'crashed' || !c.beforeActors?.[eventNode.actorId])
    )
      return undefined;
    const normal = { x: Math.cos(object.angle), y: Math.sin(object.angle) },
      before = sub(
        eventNode.actorId && eventNode.actorId !== 'craft'
          ? c.beforeActors![eventNode.actorId]
          : c.before,
        objectPosition(c.stage, object, c.previousTime),
      ),
      after = sub(
        body ? bodyPosition(c.stage, body, c.run.time) : actor ? actor.position : c.run.position,
        objectPosition(c.stage, object, c.run.time),
      ),
      a = dot(before, normal),
      b = dot(after, normal);
    if (a * b > 0 || Math.abs(a - b) < 1e-10) return false;
    return length(add(before, scale(sub(after, before), a / (a - b)))) <= object.radius;
  }
  return false;
}
export const comparison = (
  metric = 'altitude',
  targetId = '',
  value = 1,
): Extract<Condition, { kind: 'compare' }> => ({
  kind: 'compare',
  left: { kind: 'metric', metric, targetId },
  operator: 'lte',
  right: { kind: 'constant', value },
});
export function conditionIssues(node: unknown, ids: Set<string>): string[] {
  const out: string[] = [],
    captures = new Set<string>(),
    references = new Set<string>();
  let nodes = 0,
    bound = false;
  const key = (value: unknown) =>
    typeof value === 'string' &&
    /^[A-Za-z][A-Za-z0-9_-]{0,47}$/.test(value) &&
    !['constructor', 'prototype', '__proto__'].includes(value);
  const expression = (x: unknown, depth: number): void => {
    if (depth > 16 || ++nodes > 512) {
      out.push('수식이 너무 복잡합니다 (깊이 16, 전체 노드 512 이내).');
      return;
    }
    if (!x || typeof x !== 'object') {
      out.push('수식 블록이 필요합니다.');
      return;
    }
    const e = x as Expression;
    if (e.kind === 'constant') {
      if (!Number.isFinite(e.value)) out.push('수식 상수를 확인하세요.');
    } else if (e.kind === 'metric') {
      if (
        !Object.hasOwn(metrics, e.metric) ||
        typeof e.targetId !== 'string' ||
        (e.targetId &&
          e.targetId !== 'craft' &&
          !ids.has(e.targetId) &&
          !(bound && e.targetId === '$target')) ||
        (e.actorId &&
          e.actorId !== 'craft' &&
          !ids.has(e.actorId) &&
          !(bound && e.actorId === '$actor'))
      )
        out.push('물리량·비행체·기준 대상을 확인하세요.');
    } else if (e.kind === 'recorded') {
      if (!key(e.key))
        out.push('기록 이름은 영문으로 시작하는 영문·숫자·밑줄·하이픈 1~48자입니다.');
      else references.add(e.key);
    } else if (e.kind === 'window') {
      if (
        ![
          'mean',
          'rms',
          'min',
          'max',
          'integral',
          'change',
          'coverage',
          'fractionPositive',
        ].includes(e.operation)
      )
        out.push('구간 통계 연산을 확인하세요.');
      expression(e.value, depth + 1);
      expression(e.domain, depth + 1);
      expression(e.width, depth + 1);
      if (e.width?.kind === 'constant' && e.width.value <= 0)
        out.push('통계 구간의 길이는 양수여야 합니다.');
    } else if (e.kind === 'calculate') {
      if (
        !Object.hasOwn(calculationLabels, e.operation) ||
        !Array.isArray(e.args) ||
        e.args.length < 1 ||
        e.args.length > 8 ||
        (['subtract', 'divide', 'power', 'atan2'].includes(e.operation) && e.args.length !== 2) ||
        (e.operation === 'ellipseDistance' && e.args.length !== 4) ||
        (['abs', 'sqrt', 'sin', 'cos'].includes(e.operation) && e.args.length !== 1)
      )
        out.push('수식 연산과 입력 개수를 확인하세요.');
      else e.args.forEach((v) => expression(v, depth + 1));
    } else out.push('알 수 없는 수식 블록입니다.');
  };
  const walk = (x: unknown, depth: number): void => {
    if (depth > 12 || ++nodes > 512) {
      out.push('조건 블록은 깊이 12, 전체 노드 512 이내여야 합니다.');
      return;
    }
    if (!x || typeof x !== 'object') {
      out.push('조건 블록이 필요합니다.');
      return;
    }
    const n = x as Condition;
    if (n.kind === 'reference') {
      if (!ids.has(n.goalId)) out.push('연결할 판정 오브젝트가 없습니다.');
    } else if (n.kind === 'compare') {
      if (!['lt', 'lte', 'gt', 'gte', 'eq'].includes(n.operator))
        out.push('비교 기호를 확인하세요.');
      expression(n.left, 0);
      expression(n.right, 0);
    } else if (n.kind === 'all' || n.kind === 'any' || n.kind === 'sequence') {
      if (!Array.isArray(n.children) || !n.children.length || n.children.length > 32)
        out.push('조합에 조건을 하나 이상 넣으세요 (최대 32).');
      else n.children.forEach((v) => walk(v, depth + 1));
    } else if (n.kind === 'not' || n.kind === 'once' || n.kind === 'hold') {
      if (n.kind === 'hold' && (!Number.isFinite(n.duration) || n.duration < 0))
        out.push('유지 시간을 확인하세요.');
      walk(n.child, depth + 1);
    } else if (n.kind === 'quantify') {
      if (
        !Array.isArray(n.actorIds) ||
        !n.actorIds.length ||
        n.actorIds.length > 128 ||
        n.actorIds.some((id) => id !== 'craft' && !ids.has(id)) ||
        new Set(n.actorIds).size !== n.actorIds.length ||
        (n.targetIds &&
          (!n.targetIds.length ||
            n.targetIds.length > 128 ||
            n.targetIds.some((id) => id !== 'craft' && !ids.has(id)))) ||
        !['all', 'any', 'atLeast'].includes(n.mode) ||
        (n.mode === 'atLeast' &&
          (!Number.isInteger(n.count) ||
            n.count! < 1 ||
            n.count! > n.actorIds.length * (n.targetIds?.length ?? 1)))
      )
        out.push('대상 집합과 필요한 달성 수를 확인하세요.');
      const previous = bound;
      bound = true;
      walk(n.child, depth + 1);
      bound = previous;
    } else if (n.kind === 'capture') {
      if (!key(n.key) || captures.has(n.key)) out.push('기록 이름의 형식과 중복을 확인하세요.');
      else captures.add(n.key);
      expression(n.value, 0);
      walk(n.when, depth + 1);
    } else if (n.kind === 'event') {
      if (
        !['collision', 'gate', 'deployment', 'burn', 'separation'].includes(n.event) ||
        (['collision', 'gate', 'separation'].includes(n.event) &&
          !ids.has(n.targetId) &&
          !(bound && n.targetId === '$target')) ||
        (n.actorId &&
          n.actorId !== 'craft' &&
          !ids.has(n.actorId) &&
          !(bound && n.actorId === '$actor'))
      )
        out.push('사건과 대상을 확인하세요.');
    } else out.push('알 수 없는 조건 블록입니다.');
  };
  walk(node, 0);
  for (const name of references)
    if (!captures.has(name)) out.push(`‘${name}’ 기록을 만드는 블록이 없습니다.`);
  return [...new Set(out)];
}
/** Structural work bound accounts for nested sets and DAG references, not mission labels. */
export function conditionCost(
  node: unknown,
  reference: (id: string) => number = () => 0,
  depth = 0,
): number {
  if (depth > 20 || !node || typeof node !== 'object') return 32769;
  const n = node as Record<string, unknown>,
    recurse = (v: unknown) => conditionCost(v, reference, depth + 1);
  if (n.kind === 'reference') return Math.min(32769, 1 + reference(String(n.goalId)));
  if (n.kind === 'quantify')
    return Math.min(
      32769,
      1 +
        (Array.isArray(n.actorIds) ? n.actorIds.length : 129) *
          (Array.isArray(n.targetIds) ? n.targetIds.length : 1) *
          recurse(n.child),
    );
  if (Array.isArray(n.children))
    return Math.min(32769, 1 + n.children.reduce((sum, v) => sum + recurse(v), 0));
  if (n.child) return 1 + recurse(n.child);
  if (n.kind === 'compare') return 1 + recurse(n.left) + recurse(n.right);
  if (Array.isArray(n.args)) return 1 + n.args.reduce((sum, v) => sum + recurse(v), 0);
  if (n.kind === 'window') return 1 + recurse(n.value) + recurse(n.domain) + recurse(n.width);
  if (n.when) return 1 + recurse(n.when) + recurse(n.value);
  return 1;
}

const SERIES_STEP = 0.05,
  SERIES_LIMIT = 4000;
/** Passive record of what the judge compared, for the flight log graph. Never read by judgement. */
function recordSample(
  p: GoalProgress,
  path: string,
  node: Extract<Condition, { kind: 'compare' }>,
  value: number,
  target: number,
  time: number,
) {
  p.series ??= {};
  const series = (p.series[path] ??= {
    metric: node.left.kind === 'metric' ? node.left.metric : '관측값',
    targetId: node.left.kind === 'metric' ? node.left.targetId : '',
    operator: node.operator,
    target,
    t: [],
    v: [],
  });
  series.target = target;
  const last = series.t.at(-1);
  if (last !== undefined && time - last < SERIES_STEP - 1e-9) {
    if (Math.abs(last - time) < 1e-9) series.v[series.v.length - 1] = value;
    return;
  }
  series.t.push(time);
  series.v.push(value);
  if (series.t.length > SERIES_LIMIT) {
    series.t = series.t.filter((_, i) => i % 2 === 0);
    series.v = series.v.filter((_, i) => i % 2 === 0);
  }
}
