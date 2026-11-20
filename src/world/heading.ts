import { add, dot, length, scale, sub, type Vec } from '../physics/vector';
import { bodyPosition, bodyVelocity, objectVelocity, objectPosition } from './celestial';
import { conicAround, dominantBody } from './conic';
import type { Stage } from './types';

/**
 * Directions read from what the player sees: "진행" is the craft's actual motion
 * relative to the reference body, "바깥" points straight away from that body's centre.
 * The reference body is fixed when the reservation is armed (see settleBody).
 */
export type HeadingFrame = 'prograde' | 'retrograde' | 'outward' | 'inward' | 'match';
export type Heading = {
  frame: HeadingFrame;
  /** For 'match': the object or body whose relative motion the burn cancels. */
  targetId?: string;
  /** Degrees turned from the frame's direction on the map: + counter-clockwise, − clockwise. */
  angle: number;
  /**
   * The body the frame is read around. Unset: chosen when the turn begins (or its
   * reservation is armed), then kept for as long as it holds — it never switches.
   */
  body?: string;
};
/**
 * Where an armed command waits after its time: the next highest or lowest point of the
 * current orbit, or the moment it comes down to a set height above the surface.
 */
/**
 * When an armed reservation fires. Event triggers keep a reservation tied to a place
 * on the orbit (or to the reservation before it) rather than to a clock time, so
 * changing an earlier reservation does not move where a later one acts.
 */
export type Apsis =
  | 'apoapsis'
  | 'periapsis'
  | 'altitude'
  | 'after'
  | 'angle'
  | 'phase'
  | 'near'
  /** The speed reaching a set value (in `altitude`), about the body or relative to `phaseTarget`. */
  | 'speed'
  /** The orbit's far / near point reaching a set height (in `altitude`) above the body:
   * the cut-off a launch uses to stop on the orbit it wants (orbit insertion). */
  | 'apo-height'
  | 'peri-height';
export const apsisNames: Record<Apsis, string> = {
  apoapsis: '원점',
  periapsis: '근점',
  altitude: '높이',
  // 'after' remains only for the launch burn's end and a cut's burn length.
  after: '발사 연소 끝',
  angle: '위치각',
  phase: '목표 각도',
  near: '목표 접근',
  speed: '속력',
  'apo-height': '원점 높이',
  'peri-height': '근점 높이',
};
/** Everything a trigger needs; stored on the reservation. */
export type TriggerSpec = {
  at: Apsis;
  altitude?: number;
  /** after: seconds after `ref` finished. */
  delay?: number;
  ref?: string;
  /** angle: craft's angle around the body; phase: target's angle minus the craft's (degrees). */
  atAngle?: number;
  phaseTarget?: string;
  /** The body height, apsis and angle are read around. Unset: fixed when armed. */
  body?: string;
};
export type TriggerReading = {
  body?: string;
  radial: number;
  height: number;
  time: number;
  /** Degrees, counter-clockwise from the map's +x, around the body pulling hardest. */
  angle: number;
  phase?: number;
  /** Distance to the phase/near target. */
  gap?: number;
  /** Speed about the reference body, or relative to the phase/near target when one is set. */
  speed?: number;
  /** The osculating orbit's far and near points as heights above the body (far: 1e9 when it escapes). */
  apoHeight?: number;
  periHeight?: number;
};
function objectPositionOf(stage: Stage, o: Stage['objects'][number], time: number) {
  return objectPosition(stage, o, time);
}
/** A named reference body, or (unset or unknown) the body the craft is around here and now. */
export function referenceBody(stage: Stage, position: Vec, time: number, bodyId?: string) {
  const named = bodyId ? stage.bodies.find((b) => b.id === bodyId && b.mu > 0) : undefined;
  return named ?? dominantBody(stage, position, time);
}
/** Fix an unnamed reference body to the one the craft is around now (it then never switches). */
export function settleBody<T extends { body?: string }>(
  stage: Stage,
  x: T,
  position: Vec,
  time: number,
): T {
  if (x.body) return x;
  const body = dominantBody(stage, position, time);
  return body ? { ...x, body: body.id } : x;
}
const wrap180 = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;
/** Radial speed and height above the reference body's surface at a state. */
export function triggerReading(
  stage: Stage,
  position: Vec,
  velocity: Vec,
  time: number,
  phaseTarget?: string,
  bodyId?: string,
): TriggerReading {
  const f = orbitFrame(stage, position, velocity, time, undefined, bodyId);
  const centre = f.body ? bodyPosition(stage, f.body, time) : { x: 0, y: 0 };
  const r = sub(position, centre);
  const height = f.body ? length(r) - f.body.radius : Infinity;
  const angle = (Math.atan2(r.y, r.x) * 180) / Math.PI;
  let phase: number | undefined, gap: number | undefined;
  let speed = length(sub(velocity, f.body ? bodyVelocity(stage, f.body, time) : { x: 0, y: 0 }));
  if (phaseTarget) {
    const b = stage.bodies.find((x) => x.id === phaseTarget);
    const o = stage.objects.find((x) => x.id === phaseTarget);
    const p = b ? bodyPosition(stage, b, time) : o ? objectPositionOf(stage, o, time) : undefined;
    if (p) {
      const q = sub(p, centre);
      phase = wrap180((Math.atan2(q.y, q.x) * 180) / Math.PI - angle);
      gap = length(sub(position, p));
      const v = b ? bodyVelocity(stage, b, time) : objectVelocity(stage, o!, time);
      speed = length(sub(velocity, v));
    }
  }
  let apoHeight: number | undefined, periHeight: number | undefined;
  if (f.body) {
    const c = conicAround(f.body, centre, bodyVelocity(stage, f.body, time), position, velocity);
    apoHeight = Number.isFinite(c.apoapsis) ? c.apoapsis - f.body.radius : 1e9;
    periHeight = c.periapsis - f.body.radius;
  }
  return {
    body: f.body?.id,
    radial: f.radialSpeed,
    height,
    time,
    angle,
    phase,
    gap,
    speed,
    apoHeight,
    periHeight,
  };
}
/** The value a value-reaching trigger watches. */
export function watched(at: Apsis, r: TriggerReading): number | undefined {
  return at === 'speed'
    ? r.speed
    : at === 'apo-height'
      ? r.apoHeight
      : at === 'peri-height'
        ? r.periHeight
        : undefined;
}
/** True when an armed trigger fires between the previous reading and this one. */
export function triggerFired(
  t: TriggerSpec,
  before: TriggerReading | undefined,
  now: TriggerReading,
  firedAt?: Record<string, number>,
) {
  if (t.at === 'altitude') return now.radial < 0 && now.height <= (t.altitude ?? 0);
  // Coming within a set distance of the target (centre to centre).
  if (t.at === 'near') return now.gap !== undefined && now.gap <= (t.altitude ?? 0);
  if (t.at === 'after') {
    const done = t.ref ? firedAt?.[t.ref] : undefined;
    return done !== undefined && now.time >= done + (t.delay ?? 0) - 1e-9;
  }
  // The speed reaching a set value: crossing it either way (a burn speeding up or braking).
  if (t.at === 'speed' || t.at === 'apo-height' || t.at === 'peri-height') {
    const a = before && watched(t.at, before),
      b = watched(t.at, now);
    if (a === undefined || b === undefined) return false;
    const v = t.altitude ?? 0;
    return (a - v) * (b - v) <= 0 && a !== b;
  }
  if (!before || before.body !== now.body) return false;
  if (t.at === 'angle' || t.at === 'phase') {
    const a = t.at === 'angle' ? before.angle : before.phase,
      b = t.at === 'angle' ? now.angle : now.phase;
    if (a === undefined || b === undefined) return false;
    const da = wrap180(a - (t.atAngle ?? 0)),
      db = wrap180(b - (t.atAngle ?? 0));
    // A crossing of the set angle (in either direction of travel), not the wrap-around.
    return Math.abs(da) < 90 && Math.abs(db) < 90 && (da === 0 || Math.sign(da) !== Math.sign(db));
  }
  return t.at === 'apoapsis'
    ? before.radial > 0 && now.radial <= 0
    : before.radial < 0 && now.radial >= 0;
}
/** The trigger fields of a reservation (burn or push). */
export function triggerOf(x: {
  at?: Apsis;
  altitude?: number;
  delay?: number;
  ref?: string;
  atAngle?: number;
  phaseTarget?: string;
  body?: string;
}): TriggerSpec | undefined {
  return x.at
    ? {
        at: x.at,
        altitude: x.altitude,
        delay: x.delay,
        ref: x.ref,
        atAngle: x.atAngle,
        phaseTarget: x.phaseTarget,
        ...(x.body ? { body: x.body } : {}),
      }
    : undefined;
}
export const headingNames: Record<HeadingFrame, string> = {
  prograde: '진행 방향',
  retrograde: '진행 반대',
  outward: '바깥',
  inward: '안쪽',
  match: '상대속도 반대',
};

const rotate = (v: Vec, radians: number): Vec => ({
  x: v.x * Math.cos(radians) - v.y * Math.sin(radians),
  y: v.x * Math.sin(radians) + v.y * Math.cos(radians),
});
const unit = (v: Vec) => scale(v, 1 / Math.max(length(v), 1e-12));

/**
 * The frame directions are read in: "outward" is straight away from the body's centre,
 * "prograde" is the actual motion relative to the body (what the trail on the map shows).
 * Only when the craft is at rest relative to the body is prograde the counter-clockwise
 * horizontal — there is no motion to follow then.
 */
export function orbitFrame(
  stage: Stage,
  position: Vec,
  velocity: Vec,
  time: number,
  senseOverride?: 1 | -1,
  bodyId?: string,
) {
  const body = referenceBody(stage, position, time, bodyId);
  const r = body ? sub(position, bodyPosition(stage, body, time)) : position,
    v = body ? sub(velocity, bodyVelocity(stage, body, time)) : velocity;
  if (!body || length(r) < 1e-9) {
    // Deep space: no horizon, so the motion itself is the reference.
    const prograde = length(v) > 1e-6 ? unit(v) : { x: 1, y: 0 };
    return { body, prograde, outward: rotate(prograde, Math.PI / 2), radialSpeed: 0 };
  }
  const outward = unit(r);
  const prograde =
    senseOverride === undefined && length(v) > 1e-6
      ? unit(v)
      : rotate(outward, ((senseOverride ?? turningSense(r, v)) * Math.PI) / 2);
  return { body, prograde, outward, radialSpeed: dot(v, outward) };
}

/** Which way the craft goes round: the sign of its angular momentum (none: counter-clockwise). */
function turningSense(r: Vec, v: Vec) {
  return r.x * v.y - r.y * v.x < 0 ? -1 : 1;
}
/**
 * The horizon frame at the next apoapsis or periapsis of the two-body orbit (the same
 * Kepler calculation as the orbit calculator), so an armed apsis burn can turn once,
 * early, instead of turning after the apsis has passed. Undefined when the orbit is a
 * circle or there is no body to orbit.
 */
export function apsisFrame(
  stage: Stage,
  position: Vec,
  velocity: Vec,
  time: number,
  at: Apsis,
  bodyId?: string,
) {
  const body = referenceBody(stage, position, time, bodyId);
  if (!body || (at !== 'apoapsis' && at !== 'periapsis') || !(body.mu > 0)) return undefined;
  const r = sub(position, bodyPosition(stage, body, time)),
    v = sub(velocity, bodyVelocity(stage, body, time));
  const rl = length(r);
  const e = scale(sub(scale(r, dot(v, v) - body.mu / rl), scale(v, dot(r, v))), 1 / body.mu);
  if (length(e) < 1e-3) return undefined;
  const outward = at === 'periapsis' ? unit(e) : scale(unit(e), -1);
  const sense = turningSense(r, v);
  return { outward, prograde: rotate(outward, (sense * Math.PI) / 2) };
}
/** A heading in a given frame (see resolveHeading). */
export function headingIn(frame: { prograde: Vec; outward: Vec }, heading: Heading): Vec {
  if (heading.frame === 'match') return frame.prograde;
  const { prograde, outward } = frame;
  const base =
    heading.frame === 'prograde'
      ? prograde
      : heading.frame === 'retrograde'
        ? scale(prograde, -1)
        : heading.frame === 'outward'
          ? outward
          : scale(outward, -1);
  // A tilt is a turn on the map: + is counter-clockwise, − clockwise, for every frame.
  // It never depends on which way the craft goes round, so it has no edge cases.
  const toward = rotate(base, Math.PI / 2);
  const a = (heading.angle * Math.PI) / 180;
  return unit(add(scale(base, Math.cos(a)), scale(toward, Math.sin(a))));
}
export function resolveHeading(
  stage: Stage,
  position: Vec,
  velocity: Vec,
  time: number,
  heading: Heading,
): Vec {
  if (heading.frame === 'match') return matchHeading(stage, velocity, time, heading);
  return headingIn(orbitFrame(stage, position, velocity, time, undefined, heading.body), heading);
}
/**
 * The heading of this moment, keeping the turning sense that brings it closest to
 * `near` (where an armed burn already aimed). At the top of a vertical climb the
 * sideways speed is about zero and either sense is the same orbit; this keeps the
 * burn from turning round at the last moment.
 */
export function resolveHeadingNear(
  stage: Stage,
  position: Vec,
  velocity: Vec,
  time: number,
  heading: Heading,
  // Kept for callers: the sense no longer depends on where the hull points.
  _near?: Vec,
): Vec {
  return resolveHeading(stage, position, velocity, time, heading);
}
/**
 * Against the motion relative to a target: a burn this way cancels relative velocity.
 * Positive tilt turns counter-clockwise on the map. With no relative motion it points
 * nowhere new, so it falls back to the target's own direction of travel reversed.
 */
export function matchHeading(stage: Stage, velocity: Vec, time: number, heading: Heading): Vec {
  const object = stage.objects.find((o) => o.id === heading.targetId),
    body = stage.bodies.find((b) => b.id === heading.targetId);
  const targetV = object
    ? objectVelocity(stage, object, time)
    : body
      ? bodyVelocity(stage, body, time)
      : { x: 0, y: 0 };
  const relative = sub(velocity, targetV);
  const base = length(relative) > 1e-9 ? scale(unit(relative), -1) : { x: 1, y: 0 };
  return rotate(base, (heading.angle * Math.PI) / 180);
}

/** Velocity relative to a match target (for "stop when matched"). */
export function relativeTo(stage: Stage, velocity: Vec, time: number, targetId?: string): Vec {
  const object = stage.objects.find((o) => o.id === targetId),
    body = stage.bodies.find((b) => b.id === targetId);
  const targetV = object
    ? objectVelocity(stage, object, time)
    : body
      ? bodyVelocity(stage, body, time)
      : { x: 0, y: 0 };
  return sub(velocity, targetV);
}
/** Short Korean label: "진행 방향", "진행 방향 · 바깥 15°", "바깥 · 진행 10°". */
export function headingLabel(h: Heading) {
  const turn = h.angle ? ` · ${h.angle > 0 ? '반시계' : '시계'} ${Math.abs(h.angle)}°` : '';
  return headingNames[h.frame] + turn;
}
