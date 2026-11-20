/*
 * Moments of a flight a reservation can be put on (docs/common-system-plan.md §10):
 * the launch burn's end, each apsis, each closest pass to a moving target, and each
 * descent close to a surface. Read from the last flight's frames (or, before any
 * flight, estimated from the launch as the calculator does). The timeline draws them;
 * dropping a reservation on one ties it to that kind of moment instead of a clock time.
 */
import { bodyPosition, objectPosition } from './celestial';
import { dynamicView } from './dynamics';
import { dominantBody } from './conic';
import { dot, length, sub } from '../physics/vector';
import type { Stage } from './types';
import type { FlightFrame } from './replay';
import type { Conic } from './conic';

export type FlightEventKind = 'launch-end' | 'apoapsis' | 'periapsis' | 'near' | 'low';
export type FlightEvent = {
  time: number;
  kind: FlightEventKind;
  label: string;
  /** The body an apsis or descent is measured around. */
  body?: string;
  /** The target a closest pass is to. */
  target?: string;
  /** How close that pass came (u), for a sensible starting distance. */
  gap?: number;
  /** Estimated (no flight yet), not read from a flight. */
  estimate?: boolean;
};

/** A descent counts as "close to the surface" below this height (u). */
export const LOW_HEIGHT = 0.5;

export const EVENT_NAMES: Record<FlightEventKind, string> = {
  'launch-end': '발사 연소 끝',
  apoapsis: '원점',
  periapsis: '근점',
  near: '최근접',
  low: '지면 접근',
};

/** Events read from a flown flight's frames. */
export function eventsFromFrames(
  stage: Stage,
  frames: FlightFrame[],
  launchEnd: number | undefined,
): FlightEvent[] {
  const out: FlightEvent[] = [];
  if (launchEnd !== undefined && stage.rocket)
    out.push({ time: launchEnd, kind: 'launch-end', label: EVENT_NAMES['launch-end'] });
  const targets = [
    ...stage.objects.filter((o) => o.motion || o.dynamic).map((o) => ({ id: o.id, name: o.name })),
    ...stage.bodies.filter((b) => b.motion || b.dynamic).map((b) => ({ id: b.id, name: b.name })),
  ];
  type Sample = { t: number; radial: number; height: number; body?: string; gaps: number[] };
  let prev: Sample | undefined, prev2: Sample | undefined;
  for (const f of frames) {
    if (f.landed || f.rocket?.airborne === false) {
      prev2 = prev = undefined;
      continue;
    }
    const world = dynamicView(stage, f);
    const body = dominantBody(world, f.position, f.time);
    let radial = 0,
      height = Infinity;
    if (body) {
      const r = sub(f.position, bodyPosition(world, body, f.time));
      const d = length(r);
      radial = d > 1e-9 ? dot(r, f.velocity) / d : 0;
      height = d - body.radius;
    }
    const gaps = targets.map((t) => {
      const o = world.objects.find((x) => x.id === t.id),
        b = world.bodies.find((x) => x.id === t.id);
      const p = o
        ? objectPosition(world, o, f.time)
        : b
          ? bodyPosition(world, b, f.time)
          : undefined;
      return p ? length(sub(f.position, p)) : Infinity;
    });
    const now: Sample = { t: f.time, radial, height, body: body?.id, gaps };
    if (prev && prev.body === now.body && now.body) {
      const at = (prev.t + now.t) / 2;
      if (prev.radial > 0 && now.radial <= 0)
        out.push({ time: at, kind: 'apoapsis', label: EVENT_NAMES.apoapsis, body: now.body });
      if (prev.radial < 0 && now.radial >= 0)
        out.push({ time: at, kind: 'periapsis', label: EVENT_NAMES.periapsis, body: now.body });
      if (prev.height > LOW_HEIGHT && now.height <= LOW_HEIGHT && now.radial < 0)
        out.push({ time: at, kind: 'low', label: EVENT_NAMES.low, body: now.body });
    }
    if (prev && prev2)
      targets.forEach((t, i) => {
        if (prev!.gaps[i] < prev2!.gaps[i] && prev!.gaps[i] <= now.gaps[i] && prev!.gaps[i] < 3)
          out.push({
            time: prev!.t,
            kind: 'near',
            label: `${t.name} ${EVENT_NAMES.near}`,
            target: t.id,
            gap: prev!.gaps[i],
          });
      });
    prev2 = prev;
    prev = now;
  }
  return out.sort((a, b) => a.time - b.time);
}

/** Seconds from the conic's state to its next apoapsis / periapsis (bound orbits). */
export function timeToApsis(c: Conic, at: 'apoapsis' | 'periapsis') {
  if (!c.bound || !c.period || c.e < 1e-6) return undefined;
  const E = 2 * Math.atan(Math.sqrt((1 - c.e) / (1 + c.e)) * Math.tan(c.nu / 2));
  const M = (((E - c.e * Math.sin(E)) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  const target = at === 'apoapsis' ? Math.PI : 2 * Math.PI;
  const left = (((target - M) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  return (left / (2 * Math.PI)) * c.period;
}

/** Events estimated before any flight: the launch end and the launch orbit's apsides. */
export function estimatedEvents(
  launchEnd: number | undefined,
  conic: Conic | undefined,
  from: number,
  until: number,
): FlightEvent[] {
  const out: FlightEvent[] = [];
  if (launchEnd !== undefined)
    out.push({
      time: launchEnd,
      kind: 'launch-end',
      label: EVENT_NAMES['launch-end'],
      estimate: true,
    });
  if (conic?.bound && conic.period)
    for (const kind of ['apoapsis', 'periapsis'] as const) {
      const first = timeToApsis(conic, kind);
      if (first === undefined) continue;
      for (let t = from + first; t <= until; t += conic.period)
        out.push({ time: t, kind, label: EVENT_NAMES[kind], body: conic.body.id, estimate: true });
    }
  return out.sort((a, b) => a.time - b.time);
}

/**
 * The trigger that matches a reservation to `event`. It waits from `arm` (the planner
 * passes the reservation just ahead of it, so "the next apoapsis after that one"); with
 * no `arm`, from the moment after the previous event of the same kind.
 */
export function triggerFor(
  event: FlightEvent,
  all: FlightEvent[],
  current?: { altitude?: number },
  arm?: number,
) {
  const before = all
    .filter((e) => e.kind === event.kind && e.time < event.time - 1e-6 && e.target === event.target)
    .at(-1);
  const from =
    arm ?? Math.round((before ? (before.time + event.time) / 2 : event.time * 0.5) * 100) / 100;
  if (event.kind === 'launch-end')
    return { time: event.time, at: 'after' as const, ref: 'launch', delay: 0 };
  if (event.kind === 'near')
    return {
      time: from,
      at: 'near' as const,
      phaseTarget: event.target,
      // "Within this distance": a little more than that pass came, so it acts on the way in.
      altitude:
        current?.altitude ?? Math.max(0.02, Math.round((event.gap ?? 0.1) * 1.5 * 100) / 100),
    };
  if (event.kind === 'low')
    return {
      time: from,
      at: 'altitude' as const,
      body: event.body,
      altitude: current?.altitude ?? LOW_HEIGHT,
    };
  return { time: from, at: event.kind, body: event.body };
}
