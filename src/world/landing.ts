import { bodyPosition, surfaceVelocity } from './celestial';
export { surfaceVelocity } from './celestial';
import { dot, length, scale, sub, type Vec } from '../physics/vector';
import type { Stage, Body, Run } from './types';
import type { Condition, Expression } from './conditions';
export const LANDING_EPSILON = 1e-8;
/**
 * How far a rocket may lean from upright at touchdown before it tips over (rad, ≈34°: plainly leaning).
 * One judge for landing (user, 2026-12-01): the craft's own limits decide whether a
 * touchdown is a landing or a crash, and a landing goal accepts exactly the safe landings
 * — never a craft that settles on the ground and then fails a stricter hidden number.
 */
export const LANDING_TILT = 0.6;
export function landingSpeedCondition(stage: Stage, speed: number, actorId?: string): Condition {
  if (stage.rules.landingMode !== 'precision') return safeTouchdownCondition(actorId);
  const metric = (name: string): Expression => ({
    kind: 'metric',
    metric: name,
    targetId: '',
    ...(actorId ? { actorId } : {}),
  });
  const constant = (value: number): Expression => ({ kind: 'constant', value });
  if (stage.rules.landingMode === 'precision')
    return {
      kind: 'compare',
      left: metric('touchdownSpeed'),
      operator: 'lte',
      right: constant(speed * (1 + LANDING_EPSILON)),
    };
  const bounds = landingBounds(stage, speed);
  const square = (name: string, limit: number): Expression => {
    const v: Expression = {
      kind: 'calculate',
      operation: 'divide',
      args: [metric(name), constant(limit)],
    };
    return { kind: 'calculate', operation: 'multiply', args: [v, structuredClone(v)] };
  };
  return {
    kind: 'compare',
    operator: 'lte',
    left: {
      kind: 'calculate',
      operation: 'add',
      args: [
        square('touchdownNormalSpeed', bounds.normal),
        square('touchdownTangentialSpeed', bounds.tangent),
      ],
    },
    right: constant((1 + LANDING_EPSILON) ** 2),
  };
}
/** "Landed safely by the craft's own limits" — the goal side of the one landing judge. */
export function safeTouchdownCondition(actorId?: string): Condition {
  return {
    kind: 'compare',
    left: {
      kind: 'metric',
      metric: 'touchdownSafe',
      targetId: '',
      ...(actorId ? { actorId } : {}),
    },
    operator: 'gte',
    right: { kind: 'constant', value: 1 },
  };
}
export function landingBounds(stage: Stage, limit = 0.18) {
  const strict = stage.rules.landingMode === 'precision';
  return { normal: limit * (strict ? 1 : 1.5), tangent: limit * (strict ? 1 : 3) };
}
export function landingReading(
  stage: Stage,
  body: Body,
  position: Vec,
  velocity: Vec,
  heading: Vec,
  time: number,
  limit = 0.18,
  /** Rockets tip over past this lean; unset: lean is not judged (cold-gas craft). */
  tiltLimit?: number,
) {
  const d = sub(position, bodyPosition(stage, body, time)),
    normal = scale(d, 1 / Math.max(length(d), 1e-9));
  const relative = sub(velocity, surfaceVelocity(stage, body, position, time));
  const normalSpeed = Math.abs(dot(relative, normal));
  const tangentSpeed = Math.abs(relative.x * normal.y - relative.y * normal.x);
  const bounds = landingBounds(stage, limit),
    load = Math.hypot(normalSpeed / bounds.normal, tangentSpeed / bounds.tangent);
  const tilt = Math.acos(
    Math.max(-1, Math.min(1, dot(scale(heading, 1 / Math.max(length(heading), 1e-9)), normal))),
  );
  return {
    normalSpeed,
    tangentSpeed,
    speed: length(relative),
    tilt,
    load,
    bounds,
    tiltLimit,
    tipped: tiltLimit !== undefined && tilt > tiltLimit + LANDING_EPSILON,
    safe:
      ['planet', 'moon'].includes(body.kind) &&
      Number.isFinite(load) &&
      load <= 1 + LANDING_EPSILON &&
      !(tiltLimit !== undefined && tilt > tiltLimit + LANDING_EPSILON),
  };
}

/** Height above the launch body at the lowest point after the flight's highest point. */
export function lowestAfterPeak(stage: Stage, run: Run): number | undefined {
  // The body it lands on: the launch body, else the heaviest one (a landing from orbit).
  const body =
    stage.bodies.find((b) => b.id === stage.launchBodyId) ??
    [...stage.bodies].sort((a, b) => b.mu - a.mu)[0];
  if (!body || !run.frames?.length) return undefined;
  const heights = run.frames.map(
    (f) => Math.hypot(f.position.x - body.position.x, f.position.y - body.position.y) - body.radius,
  );
  let peak = 0;
  heights.forEach((h, i) => {
    if (h > heights[peak]) peak = i;
  });
  if (peak >= heights.length - 1) return heights[peak];
  return Math.min(...heights.slice(peak));
}
