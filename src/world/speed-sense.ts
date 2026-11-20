import type { Vec } from '../physics/vector';
import { length, sub } from '../physics/vector';
import { bodyPosition, bodyVelocity } from './celestial';
import { referenceBody } from './heading';
import type { Stage } from './types';

/**
 * "u" and "u/s" mean nothing on their own. Two yardsticks the player can see do:
 * - a speed against what this body asks for right here: circling speed (a circle at this
 *   height) and leaving speed (never coming back), both facts of the moment, not forecasts;
 * - a height against the body's own radius, which is drawn on the map.
 */
export type SpeedSense = {
  bodyName: string;
  /** Speed relative to the body. */
  speed: number;
  /** Circling speed at this distance from the centre. */
  circle: number;
  /** Leaving speed at this distance (√2 × circling). */
  escape: number;
  /** Speed as a share of circling speed. */
  share: number;
  /** Height above the surface in body radii. */
  radii: number;
};

export function speedSense(
  stage: Stage,
  position: Vec,
  velocity: Vec,
  time: number,
  bodyId?: string,
): SpeedSense | undefined {
  const body = referenceBody(stage, position, time, bodyId);
  if (!body || !(body.mu > 0) || !(body.radius > 0)) return undefined;
  const r = length(sub(position, bodyPosition(stage, body, time)));
  if (!(r > 0)) return undefined;
  const speed = length(sub(velocity, bodyVelocity(stage, body, time)));
  const circle = Math.sqrt(body.mu / r);
  return {
    bodyName: body.name,
    speed,
    circle,
    escape: circle * Math.SQRT2,
    share: speed / circle,
    radii: Math.max(0, r - body.radius) / body.radius,
  };
}

/** "원궤도 92%" — the share read at a glance, with the yardstick named. */
export function shareText(s: SpeedSense) {
  if (s.share >= Math.SQRT2 - 1e-9) return '탈출 속력 넘음';
  return '원궤도 ' + Math.round(s.share * 100) + '%';
}

/** "반지름 ×0.62" — height in the body's own size. */
export function radiiText(s: SpeedSense) {
  return '반지름 ×' + (s.radii < 10 ? s.radii.toFixed(2) : s.radii.toFixed(1));
}
