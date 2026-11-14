import { length, sub, type Vec } from '../physics/vector';
import { bodyPosition, influenceBody, objectPosition } from './celestial';
import { physicalRadius } from './contact';
import type { Stage } from './types';

/** Validity of one-body calculation, never a forecast through a different regime. */
export function calculationBoundary(
  stage: Stage,
  position: Vec,
  time: number,
  bodyId: string,
  clearance = 0,
): 'influence' | 'atmosphere' | 'contact' | undefined {
  if (!Number.isFinite(position.x) || !Number.isFinite(position.y)) return 'influence';
  if (influenceBody(stage, position, time)?.id !== bodyId) return 'influence';
  for (const body of stage.bodies) {
    const distance = length(sub(position, bodyPosition(stage, body, time)));
    if (distance <= body.radius + clearance) return 'contact';
    if (
      body.atmosphere &&
      body.atmosphere.density > 0 &&
      distance <= body.radius + body.atmosphere.height + clearance
    )
      return 'atmosphere';
  }
  for (const object of stage.objects) {
    const radius = physicalRadius(object);
    if (
      radius > 0 &&
      length(sub(position, objectPosition(stage, object, time))) <= radius + clearance
    )
      return 'contact';
  }
  return undefined;
}
