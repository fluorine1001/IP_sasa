import { seeded } from '../audit';
import { execute } from '../../world/engine';
import { syncLaunch } from '../../world/launch';
import { planConstraints, programEvents } from '../../world/program';
import { parseStage } from '../../stages/validation';
import { objectPosition } from '../../world/celestial';
import type { Condition, Expression } from '../../world/conditions';
import type { Stage, RoutePlan } from '../../world/types';
import { savedBases } from './saved-bases';
import { controlSamples } from './control-samples';
import { assessDifficulty } from './assessment';
import {
  methodSkills,
  methodTitle,
  usesRoundControls,
  exploreMethods,
  type VerifiedMethod,
} from './solutions';
import { missionFamily } from './mission-facts';
import type { Recipe } from './templates';
import type { Candidate, GenerationRequest, GenerationReport } from './protocol';

export type SavedBasis = {
  id: string;
  title: string;
  description: string;
  order: number;
  changes: string[];
  originalScore: number;
};
const rotate = (v: { x: number; y: number }, a: number) => ({
  x: v.x * Math.cos(a) - v.y * Math.sin(a),
  y: v.x * Math.sin(a) + v.y * Math.cos(a),
});
const distanceMetrics = new Set(['distance', 'altitude']);
const toleranceMetrics = new Set([
  ...distanceMetrics,
  'speed',
  'touchdownSpeed',
  'touchdownNormalSpeed',
  'touchdownTangentialSpeed',
  'touchdownTilt',
  'eccentricity',
]);

/** Transform authored thresholds before any trial. Never move a goal to a flight's endpoint. */
export function varySavedBase(base: Stage, seed: number, index: number) {
  const stage = structuredClone(base),
    random = seeded((seed ^ Math.imul(index + 1, 2654435761)) >>> 0);
  const sign = random() < 0.5 ? -1 : 1,
    angle = (sign * (1 + random() * 4) * Math.PI) / 180,
    targetFactor = [0.92, 1.1, 1.2, 1.3][Math.floor(random() * 4)],
    holdFactor = [0.8, 1, 1.2, 1.4][Math.floor(random() * 4)];
  const changes: string[] = [];
  stage.id = crypto.randomUUID();
  stage.published = false;
  stage.randomization = undefined;
  stage.learning = undefined;
  stage.chapter = undefined;
  stage.track = 'campaign';
  stage.order = 1000 + index;
  stage.title = `${base.title} · 변형 ${index + 1}`;
  if (stage.launchBodyId && stage.rocket) {
    stage.launchAngle = (stage.launchAngle ?? 0) + angle;
    syncLaunch(stage);
    changes.push(
      `표면 출발 위치 ${Math.abs((angle * 180) / Math.PI).toFixed(1)}° ${sign > 0 ? '반시계' : '시계'} 이동`,
    );
  } else {
    changes.push('원본의 우주 출발 위치·속도 유지');
  }
  const expression = (e: Expression): void => {
    if (e.kind === 'calculate') {
      if (e.operation === 'subtract' && e.args.length === 2) {
        const metric = e.args.find((a) => a.kind === 'metric'),
          constant = e.args.find((a) => a.kind === 'constant');
        if (
          metric?.kind === 'metric' &&
          constant?.kind === 'constant' &&
          toleranceMetrics.has(metric.metric) &&
          constant.value > 0
        )
          constant.value *= e.args[0] === metric ? 1 / targetFactor : targetFactor;
      }
      e.args.forEach(expression);
    }
    if (e.kind === 'window') {
      expression(e.value);
      expression(e.domain);
      expression(e.width);
    }
  };
  const condition = (c: Condition): void => {
    if (c.kind === 'compare') {
      if (
        c.left.kind === 'metric' &&
        c.right.kind === 'constant' &&
        toleranceMetrics.has(c.left.metric) &&
        c.right.value > 0 &&
        c.operator !== 'eq'
      )
        c.right.value *=
          c.operator === 'gte' || c.operator === 'gt' ? 1 / targetFactor : targetFactor;
      expression(c.left);
      expression(c.right);
    }
    if (c.kind === 'hold') c.duration *= holdFactor;
    if ('children' in c) c.children.forEach(condition);
    if ('child' in c) condition(c.child);
    if ('when' in c) condition(c.when);
  };
  let changedGoals = false;
  for (const goal of stage.goals) {
    const before = JSON.stringify(goal.condition);
    condition(goal.condition);
    changedGoals ||= before !== JSON.stringify(goal.condition);
    if (goal.display) {
      const altitude = JSON.stringify(base.goals.find((g) => g.id === goal.id)?.condition).includes(
        '"altitude"',
      );
      const radius = altitude
        ? (stage.bodies.find((b) => b.id === goal.display!.targetId)?.radius ?? 0)
        : 0;
      goal.display.min = radius + (goal.display.min - radius) / targetFactor;
      goal.display.max = radius + (goal.display.max - radius) * targetFactor;
    }
    if (goal.outcome) {
      for (const field of ['min', 'max', 'speed', 'tilt'] as const)
        if (field in goal.outcome)
          (goal.outcome as unknown as Record<string, number>)[field] *=
            field === 'min' ? 1 / targetFactor : targetFactor;
      if ('duration' in goal.outcome) goal.outcome.duration *= holdFactor;
    }
    if (before !== JSON.stringify(goal.condition)) {
      // Edited trees remain the runtime contract; discard stale editor compilation stamps.
      goal.intent = undefined;
      goal.sketch = undefined;
      goal.marker = undefined;
    }
  }
  if (changedGoals)
    changes.push(
      `목표 허용 폭 ${targetFactor > 1 ? '확대' : '축소'} · 경계 배율 ${targetFactor.toFixed(2)} · 유지 시간 ${Math.round(holdFactor * 100)}%`,
    );
  for (const path of stage.objects.filter((o) => o.kind === 'path' && o.points?.length)) {
    const goal = stage.goals.find((g) => g.display),
      original = base.goals.find((g) => g.id === goal?.id);
    const body = stage.bodies.find((b) => b.id === goal?.display?.targetId);
    if (!goal?.display || !original?.display || !body) continue;
    const oldCenter = (original.display.min + original.display.max) / 2,
      newCenter = (goal.display.min + goal.display.max) / 2;
    if (oldCenter <= 0 || original.display.max <= original.display.min) continue;
    path.points = path.points!.map((p) => ({
      x: body.position.x + ((p.x - body.position.x) * newCenter) / oldCenter,
      y: body.position.y + ((p.y - body.position.y) * newCenter) / oldCenter,
    }));
    path.radius *=
      (goal.display.max - goal.display.min) / (original.display.max - original.display.min);
  }
  const moving = stage.objects.find((o) => o.motion);
  if (moving?.motion) {
    moving.motion.phase += angle * 1.5;
    moving.position = objectPosition(stage, moving, 0);
    changes.push(`${moving.name}의 출발 위상 변경`);
  } else if (stage.objects.some((o) => o.kind === 'gate')) {
    for (const object of stage.objects.filter((o) => o.kind === 'gate')) {
      const home = stage.bodies[0].position;
      const point = rotate(
        { x: object.position.x - home.x, y: object.position.y - home.y },
        angle / 2,
      );
      object.position = { x: home.x + point.x, y: home.y + point.y };
      object.radius *= 1.1 + random() * 0.25;
    }
    changes.push('이탈 항로의 상대 방향과 통과 폭 변경');
  }
  if (!changedGoals && !moving && !stage.objects.some((o) => o.kind === 'gate')) return undefined;
  stage.referencePlans = base.referencePlans.map((plan) => {
    const p = structuredClone(plan);
    const padAngle = stage.launchBodyId ? angle : 0;
    p.launch = rotate(p.launch, padAngle);
    p.impulses.forEach((c) => (c.vector = rotate(c.vector, padAngle)));
    p.engineCommands?.forEach((c) => {
      if (c.direction) c.direction = rotate(c.direction, padAngle);
    });
    return p;
  });
  stage.description = `기준 임무: ${base.title}. ${changes.join(' / ')}.\n${base.description}`;
  // Geometry/conditions, not UUID, color or a rigid world rotation, define a distinct variant.
  const fingerprint = JSON.stringify([
    base.id,
    stage.goals.map((g) => g.condition),
    stage.objects.map((o) => [o.kind, o.radius, o.motion?.phase, o.position]),
    stage.bodies.length > 1 || stage.objects.some((o) => o.kind !== 'path')
      ? stage.launchAngle
      : undefined,
  ]);
  return { stage, changes, fingerprint };
}

function samples(stage: Stage, plan: RoutePlan) {
  const result = controlSamples(stage, plan);
  if (!stage.rocket) {
    for (const sign of [-1, 1]) {
      const p = structuredClone(plan);
      p.launch.x *= 1 + sign * 0.05;
      p.launch.y *= 1 + sign * 0.05;
      result.push(p);
      for (const impulse of plan.impulses) {
        const p = structuredClone(plan),
          c = p.impulses.find((c) => c.id === impulse.id)!;
        c.vector.x *= 1 + sign * 0.05;
        c.vector.y *= 1 + sign * 0.05;
        result.push(p);
      }
    }
  }
  const seen = new Set([JSON.stringify(plan)]);
  return result
    .filter((p) => {
      const key = JSON.stringify(p);
      if (seen.has(key) || planConstraints(stage, p).length) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 16);
}
function recipeFor(stage: Stage): Recipe {
  const body = stage.bodies.find((b) => b.id === stage.launchBodyId) ?? stage.bodies[0],
    family = missionFamily(stage),
    kind = family === 'observation' ? 'survey' : family;
  return {
    kind,
    difficulty: 'normal',
    margin: 'wide',
    radius: body.radius,
    clock: Math.sqrt(body.radius ** 3 / Math.max(body.mu, 1e-8)),
    launchAngle: stage.launchAngle ?? 0,
    targetAngle: 0,
    targetRadius: stage.goals[0]?.display ? stage.goals[0].display.max / body.radius : 1.5,
    planetCount: stage.bodies.length,
    planets: [],
    environment: stage.bodies.some((b) => b.kind === 'black-hole')
      ? 'black-hole'
      : stage.bodies.some((b) => b.kind === 'star')
        ? 'stellar'
        : stage.bodies.some((b) => b.kind === 'moon')
          ? 'moon'
          : 'planetary',
  };
}
function* plans(stage: Stage) {
  for (const plan of stage.referencePlans) {
    yield structuredClone(plan);
    for (const time of [0.98, 1.02, 0.95, 1.05])
      for (const power of [1, 0.97, 1.03]) {
        const p = structuredClone(plan);
        p.launch.x *= power;
        p.launch.y *= power;
        p.engineCommands?.forEach((c) => {
          c.time *= time;
          if (c.throttle) c.throttle = Math.min(1, c.throttle * power);
        });
        p.impulses.forEach((c) => {
          c.time *= time;
          c.vector.x *= power;
          c.vector.y *= power;
        });
        yield p;
      }
  }
}

/** Diversity across saved mission structures comes before a target score. Originals are never edited. */
export function* generateSavedVariants(request: GenerationRequest): Generator<GenerationReport> {
  const sources = (request.basisStages ?? savedBases).filter(
    (b) =>
      b.referencePlans.length > 0 &&
      b.track !== 'tutorial' &&
      (!request.baseId || request.baseId === 'all' || b.id === request.baseId),
  );
  if (!sources.length) throw Error('기준 임무를 다시 선택하세요.');
  const random = seeded(request.seed),
    recent = new Set(request.recentBases ?? []);
  const ordered = sources
    .map((base) => ({ base, key: random() + (recent.has(base.id) ? 2 : 0) }))
    .sort((a, b) => a.key - b.key)
    .map((v) => v.base);
  const report: GenerationReport = {
    candidates: [],
    seed: request.seed,
    attempted: 0,
    checked: 0,
    rejected: {
      duplicate: 0,
      witness: 0,
      omission: 0,
      random: 0,
      invalid: 0,
      margin: 0,
      difficulty: 0,
      gravity: 0,
    },
    phase: '저장된 기본 임무의 서로 다른 목표 준비',
    done: false,
    limited: false,
  };
  const started = performance.now(),
    used = new Set<string>(),
    seen = new Set(request.recentFingerprints ?? []);
  const originalScores = new Map<string, number>();
  yield report;
  for (
    let i = 0;
    i < Math.max(request.count * 8, ordered.length * 3) && report.candidates.length < request.count;
    i++
  ) {
    if (performance.now() - started > 120000) {
      report.limited = true;
      break;
    }
    const base = ordered[i % ordered.length];
    if (ordered.length > 1 && used.has(base.id)) continue;
    report.attempted++;
    const variant = varySavedBase(base, request.seed, i);
    if (!variant) {
      report.rejected.invalid++;
      yield report;
      continue;
    }
    const { stage, fingerprint, changes } = variant;
    if (seen.has(fingerprint)) {
      report.rejected.duplicate++;
      yield report;
      continue;
    }
    try {
      parseStage(stage);
    } catch {
      report.rejected.invalid++;
      yield report;
      continue;
    }
    report.phase = `${base.title} · 원본 조작을 바탕으로 변형 비행 검사`;
    yield report;
    let winner: RoutePlan | undefined;
    for (const p of plans(stage)) {
      if (planConstraints(stage, p).length) continue;
      report.checked++;
      const run = execute(stage, p);
      if (run.status === 'won') {
        winner = p;
        winner.engineCommands = winner.engineCommands?.filter((c) => run.applied.has(c.id));
        winner.impulses = winner.impulses.filter((c) => run.applied.has(c.id));
        break;
      }
      yield report;
    }
    if (!winner) {
      report.rejected.witness++;
      yield report;
      continue;
    }
    // Prevent a naturally completed / idle source from becoming an automatic success exercise.
    report.checked++;
    if (execute(stage, { launch: { x: 0, y: 0 }, impulses: [] }).status === 'won') {
      report.rejected.omission++;
      yield report;
      continue;
    }
    const run = execute(stage, winner, true);
    report.checked++;
    if (run.status !== 'won') {
      report.rejected.witness++;
      yield report;
      continue;
    }
    const controls = samples(stage, winner);
    let wins = 0;
    for (const p of controls) {
      report.checked++;
      if (execute(stage, p).status === 'won') wins++;
      yield report;
    }
    const recipe = recipeFor(stage),
      assessment = assessDifficulty(stage, recipe, run, wins, controls.length);
    recipe.difficulty =
      assessment.score <= 30 ? 'easy' : assessment.score <= 55 ? 'normal' : 'challenge';
    if (!originalScores.has(base.id)) {
      const original = execute(base, base.referencePlans[0], true);
      report.checked++;
      if (original.status !== 'won') {
        report.rejected.witness++;
        yield report;
        continue;
      }
      const originalControls = samples(base, base.referencePlans[0]);
      let originalWins = 0;
      for (const p of originalControls) {
        report.checked++;
        if (execute(base, p).status === 'won') originalWins++;
        yield report;
      }
      originalScores.set(
        base.id,
        assessDifficulty(base, recipeFor(base), original, originalWins, originalControls.length)
          .score,
      );
    }
    const method: VerifiedMethod = {
      kind: 'baseline',
      label: `원본에서 조정한 비행 · ${methodTitle(winner)}`,
      plan: winner,
      actions: programEvents(winner).length,
      coarse: usesRoundControls(stage, winner),
      nearbyWins: wins,
      nearbyTotal: controls.length,
      necessary: [],
      skills: methodSkills(winner),
      time: run.time,
      fuelUsed:
        stage.rocket && run.rocket
          ? stage.rocket.parts.reduce(
              (n, part, i) =>
                n +
                part.fuelMass -
                (i < run.rocket!.partIndex
                  ? (run.detached.find((d) => d.id === part.id)?.fuel ?? 0)
                  : run.rocket!.fuel[i]),
              0,
            )
          : run.used,
    };
    const methods = [method];
    // Keep the existing stricter strategy search for compatible single-stage surface rockets.
    if (
      stage.rocket?.parts.length === 1 &&
      winner.engineCommands?.some((c) => c.time === 0 && c.direction)
    ) {
      let checked = 0;
      for (const step of exploreMethods(stage, [winner], 32)) {
        report.checked += step.checked - checked;
        checked = step.checked;
        for (const m of step.methods)
          if (!methods.some((old) => JSON.stringify(old.plan) === JSON.stringify(m.plan)))
            methods.push(m);
        yield report;
      }
    }
    stage.referencePlans = methods.map((m) => m.plan);
    stage.description += `\n제작용 난이도 비교: 원본 ${originalScores.get(base.id)} → 변형 ${assessment.score}점.`;
    const candidate: Candidate = {
      stage,
      recipe,
      index: i + 1,
      seed: request.seed,
      fingerprint,
      assessment,
      nearbyWins: wins,
      nearbyTotal: controls.length,
      randomWins: 0,
      randomTotal: 0,
      omissions: 1,
      methods,
      basis: {
        id: base.id,
        title: base.title,
        description: base.description,
        order: base.order,
        changes,
        originalScore: originalScores.get(base.id)!,
      },
      warnings: [
        '원본 임무의 목표와 기체 구성을 우선합니다. 난이도는 실제 비행 주변의 비교 추정이며 선택한 점수로 강제하지 않습니다.',
        '원본 검증 비행의 모든 명령이 필수라는 주장은 하지 않습니다. 원본 다단·위성·우주 출발 임무는 순서 선별에서 직접 검토가 필요할 수 있습니다.',
      ],
    };
    used.add(base.id);
    seen.add(fingerprint);
    report.candidates.push(candidate);
    yield report;
  }
  report.done = true;
  report.phase =
    report.candidates.length >= request.count
      ? '후보 생성 완료 · 기본 임무의 서로 다른 변형'
      : '한도 안에서 성공한 기본 임무 변형만 남겼습니다';
  yield report;
}
