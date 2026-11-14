import { selectInfluence } from '../physics/influence';
import { hybridFloat } from '../physics/hybrid-kernel';
import { add, sub, scale, type Vec } from '../physics/vector.ts';
import type { Body, Stage, WorldObject } from './types.ts';
import { nativeGravity, nativeAttraction } from '../physics/nonlinear-native';
export function bodyPosition(stage: Stage, body: Body, time: number): Vec {
  if (body.dynamic)
    return add(body.position, scale(body.dynamic.velocity, time - (body.dynamic.epoch ?? 0)));
  if (!body.motion) return body.position;
  const parent = stage.bodies.find((b) => b.id === body.motion!.parentId)!;
  const angle =
    body.motion.phase +
    (body.motion.angularSpeed ?? Math.sqrt(parent.mu / body.motion.radius ** 3)) * time;
  return add(bodyPosition(stage, parent, time), {
    x: Math.cos(angle) * body.motion.radius,
    y: Math.sin(angle) * body.motion.radius,
  });
}
export function bodyVelocity(stage: Stage, body: Body, time: number): Vec {
  if (body.dynamic) return body.dynamic.velocity;
  if (!body.motion) return { x: 0, y: 0 };
  const parent = stage.bodies.find((b) => b.id === body.motion!.parentId)!,
    omega = body.motion.angularSpeed ?? Math.sqrt(parent.mu / body.motion.radius ** 3),
    angle = body.motion.phase + omega * time;
  return add(bodyVelocity(stage, parent, time), {
    x: -Math.sin(angle) * omega * body.motion.radius,
    y: Math.cos(angle) * omega * body.motion.radius,
  });
}
/** A body's acceleration along its rails (its parent's, plus turning on its circle). */
export function bodyAcceleration(stage: Stage, body: Body, time: number): Vec {
  if (body.dynamic)
    return nativeGravity(
      stage,
      stage.bodies.filter((b) => b.id !== body.id && b.mu > 0),
      bodyPosition(stage, body, time),
      time,
      bodyPosition,
    );
  if (!body.motion) return { x: 0, y: 0 };
  const parent = stage.bodies.find((b) => b.id === body.motion!.parentId)!,
    omega = body.motion.angularSpeed ?? Math.sqrt(parent.mu / body.motion.radius ** 3),
    angle = body.motion.phase + omega * time;
  return add(bodyAcceleration(stage, parent, time), {
    x: -Math.cos(angle) * omega * omega * body.motion.radius,
    y: -Math.sin(angle) * omega * omega * body.motion.radius,
  });
}
/**
 * Which body a craft is "around": the one whose accelerating frame leaves the smallest
 * perturbation, |G - A_b - g_b| / |g_b|. This only names a reference (for readouts, the
 * one-body calculator and the first choice of a reservation's frame); it never changes
 * the force. Build once when sampling many positions at the same celestial instant.
 */
export function influenceField(stage: Stage, time: number) {
  const candidates = stage.bodies
    .filter((b) => b.mu > 0)
    .map((body) => ({
      body,
      centre: bodyPosition(stage, body, time),
      acceleration: bodyAcceleration(stage, body, time),
    }))
    .sort((a, b) => a.body.id.localeCompare(b.body.id));
  return (position: Vec) => {
    const result = selectInfluence(
      hybridFloat,
      candidates.map(({ body, centre, acceleration }) => ({
        force: nativeAttraction(position, centre, body.mu, body.radius * 0.2),
        acceleration,
      })),
    );
    return result.index < 0 ? undefined : { ...result, body: candidates[result.index].body };
  };
}
export function influenceBody(stage: Stage, position: Vec, time: number): Body | undefined {
  return influenceField(stage, time)(position)?.body;
}
export const calculatorBody = influenceBody;
/** Every body pulls, everywhere: one continuous rule, no boundaries in the force. */
export function gravity(stage: Stage, position: Vec, time: number): Vec {
  return nativeGravity(stage, stage.bodies, position, time, bodyPosition);
}
export function previewStage(stage: Stage, estimates: Record<string, number>): Stage {
  return {
    ...stage,
    bodies: stage.bodies.map((body) => ({
      ...body,
      mu: body.hiddenGravity ? (estimates[body.id] ?? body.estimateMu) : body.mu,
    })),
  };
}
export const objectPosition = (stage: Stage, object: WorldObject, time: number): Vec =>
  object.surface
    ? (() => {
        const body = stage.bodies.find((b) => b.id === object.surface!.bodyId)!;
        const angle = object.surface!.angle + (body.spin ?? 0) * time;
        return add(bodyPosition(stage, body, time), {
          x: Math.cos(angle) * body.radius,
          y: Math.sin(angle) * body.radius,
        });
      })()
    : object.dynamic
      ? add(object.position, scale(object.dynamic.velocity, time - (object.dynamic.epoch ?? 0)))
      : object.motion
        ? bodyPosition(
            stage,
            { ...object, kind: 'moon', mu: 0, color: '', hiddenGravity: false, estimateMu: 1 },
            time,
          )
        : object.position;
export const objectVelocity = (stage: Stage, object: WorldObject, time: number): Vec =>
  object.surface
    ? (() => {
        const body = stage.bodies.find((b) => b.id === object.surface!.bodyId)!;
        const d = sub(objectPosition(stage, object, time), bodyPosition(stage, body, time));
        return add(bodyVelocity(stage, body, time), scale({ x: -d.y, y: d.x }, body.spin ?? 0));
      })()
    : object.dynamic
      ? object.dynamic.velocity
      : object.motion
        ? bodyVelocity(
            stage,
            { ...object, kind: 'moon', mu: 0, color: '', hiddenGravity: false, estimateMu: 1 },
            time,
          )
        : { x: 0, y: 0 };
/** Velocity of a rotating physical surface at the contact point. */
export function surfaceVelocity(
  stage: Stage,
  body: import('./types').Body,
  position: Vec,
  time: number,
): Vec {
  const relative = sub(position, bodyPosition(stage, body, time));
  return add(
    bodyVelocity(stage, body, time),
    scale({ x: -relative.y, y: relative.x }, body.spin ?? 0),
  );
}
