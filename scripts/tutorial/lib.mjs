// Building blocks for the training lessons (scripts/tutorial/build.mjs).
import { createHash } from 'node:crypto';

/** Stable UUID from a name, so rebuilding a lesson keeps its ids (and saved progress). */
export function uid(name) {
  const h = createHash('sha1')
    .update('apollo-training:' + name)
    .digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${((parseInt(h[16], 16) & 3) | 8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
export const C = (value) => ({ kind: 'constant', value });
export const M = (metric, targetId = '', extra = {}) => ({
  kind: 'metric',
  metric,
  targetId,
  ...extra,
});
export const cmp = (left, operator, value) => ({
  kind: 'compare',
  left,
  operator,
  right: C(value),
});
export const all = (...children) => ({ kind: 'all', children });
export const hold = (duration, child) => ({ kind: 'hold', duration, child });
export const seq = (...children) => ({ kind: 'sequence', children });
export const band = (metric, target, lo, hi) =>
  all(cmp(M(metric, target), 'gte', lo), cmp(M(metric, target), 'lte', hi));

export function planet(key, name, radius, mu, color, extra = {}) {
  return {
    id: uid(key),
    name,
    kind: 'planet',
    position: { x: 0, y: 0 },
    radius,
    mu,
    color,
    hiddenGravity: false,
    estimateMu: mu,
    ...extra,
  };
}
export function part(key, name, p) {
  return {
    id: uid(key),
    name,
    area: 0.02,
    maxQ: 2,
    maxHeat: 2,
    ignitionLimit: 4,
    turnRate: 2.4,
    ...p,
  };
}
export function goal(key, title, condition, extra = {}) {
  return {
    id: uid(key),
    title,
    position: { x: 0, y: 0 },
    startTime: 0,
    endTime: extra.endTime ?? null,
    dependsOn: [],
    condition,
    ...extra,
  };
}
export function lesson(spec) {
  const id = uid('lesson-' + spec.key);
  return {
    version: 2,
    track: 'tutorial',
    id,
    title: spec.title,
    description: spec.description,
    order: 100 + spec.lesson,
    theme: 'training',
    bodies: spec.bodies,
    objects: spec.objects ?? [],
    goals: spec.goals.map((g) => ({ ...g, endTime: g.endTime ?? spec.rules?.maxTime ?? 40 })),
    goalMode: 'all',
    spawn: spec.spawn,
    ...(spec.rocket ? { rocket: spec.rocket } : {}),
    rules: {
      launchLimit: 1,
      maneuverBudget: 0,
      maxTime: 40,
      worldRadius: 10,
      sensorSlots: 0,
      attempts: 20,
      ...spec.rules,
    },
    camera: spec.camera,
    referencePlans: [spec.reference],
    audit: { samples: 16, maxPassRate: 1, seed: spec.lesson, timeLimit: spec.rules?.maxTime ?? 40 },
    published: true,
    ...(spec.launchBodyId ? { launchBodyId: spec.launchBodyId } : {}),
    launchAngle: spec.launchAngle ?? 0,
    tutorial: {
      lesson: spec.lesson,
      objective: spec.objective,
      steps: spec.steps,
      summary: spec.summary,
      ...(spec.startPlan ? { startPlan: spec.startPlan } : {}),
    },
    learning: { briefing: spec.briefing, instruments: spec.instruments ?? [], cues: [] },
  };
}
