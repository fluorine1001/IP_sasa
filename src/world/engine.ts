import { missionTimeLimit, launchFraction } from './program';
import { craftCenter } from './craft-center';
import { LANDING_TILT, landingBounds, landingReading, surfaceVelocity } from './landing';
import { planConstraints } from './program';
import { captureFrame } from './replay';
import { craftHull, craftScale, hullSize, hullPoseAt, segmentLength, settleHull } from './hull';
import { firstContact } from './contact';
import { collectEvidence, emptyEvidence } from './evidence';
import { beginImpact, advanceImpact } from './impact';
import { surfaceLaunch, surfaceClearance } from './launch.ts';
import { dynamicView, advanceBodies } from './dynamics.ts';
import {
  atmosphericState,
  poweredStep,
  type ThrustSpan,
  separate,
  releasePayload,
  controlEngine,
  startBurn,
  rocketMass,
  drag,
  BURN_ALIGN,
  angleBetween,
} from './rocket.ts';
import {
  apsisFrame,
  headingIn,
  resolveHeading,
  resolveHeadingNear,
  triggerFired,
  triggerReading,
  watched,
  triggerOf,
  settleBody,
  type TriggerReading,
} from './heading';
import { add, dot, length, scale, sub, rotate, type Vec } from '../physics/vector.ts';
import { recordBlackbox } from './blackbox';
import { segmentHitsCircle } from '../physics/orbit.ts';
import {
  bodyPosition,
  bodyVelocity,
  gravity,
  objectPosition,
  objectVelocity,
} from './celestial.ts';
import { freshProgress, updateGoals, objectiveGoals } from './goals.ts';
import {
  isChained,
  chainedEvents,
  previousInOrder,
  dueEvents,
  nextChainedTime,
  nextEventTime,
} from './event-schedule';
import { nativeRk4 } from '../physics/nonlinear-native';
import { flightOutcome, hybridFloat } from '../physics/hybrid-kernel';
import type {
  ArmedCommand,
  DvBurn,
  Impulse,
  Observation,
  RoutePlan,
  Run,
  Stage,
  WorldObject,
} from './types.ts';
import { WORLD_STEP, nextPhysicsBoundary } from './physics-clock';
export { WORLD_STEP, nextPhysicsBoundary } from './physics-clock';
export function createRun(stage: Stage, plan: RoutePlan, probe = false): Run {
  const start = surfaceLaunch(stage) ?? stage.spawn;
  // A held cold-gas launch sits on the pad until its window (see RoutePlan.launchHold).
  // Rockets hold too: the engine stays cold on the pad until the window opens.
  const hold = surfaceLaunch(stage) ? plan.launchHold : undefined;
  const error =
    ![plan.launch.x, plan.launch.y].every(Number.isFinite) ||
    length(plan.launch) > stage.rules.launchLimit + 1e-8
      ? '발사 장치의 추진 한계를 넘었습니다.'
      : plan.impulses.some(
            (b) =>
              ![b.time, b.vector.x, b.vector.y].every(Number.isFinite) ||
              b.time < 0 ||
              (b.time > missionTimeLimit(stage) && !isChained(b)),
          )
        ? '추진 계획이 유효하지 않습니다.'
        : (planConstraints(stage, plan)[0] ?? '');
  const run: Run = {
    evidence: emptyEvidence(),
    time: 0,
    position: { ...start.position },
    velocity: stage.rocket || hold ? { ...start.velocity } : add(start.velocity, plan.launch),
    attitude:
      surfaceLaunch(stage)?.normal ??
      (length(plan.launch) ? scale(plan.launch, 1 / length(plan.launch)) : { x: 1, y: 0 }),
    used: 0,
    status: error ? 'failed' : 'running',
    reason: error,
    probe,
    applied: new Set(),
    trail: [],
    observations: [],
    sampled: new Set(),
    goals: Object.fromEntries(stage.goals.map((g) => [g.id, freshProgress()])),
    goalRoots: objectiveGoals(stage).map((g) => g.id),
    lastTrail: -1,
    plan: structuredClone(plan),
    initialPlan: structuredClone(plan),
    frames: [],
    buoys: [],
    detached: [],
    objects: stage.objects.some((o) => o.dynamic)
      ? Object.fromEntries(
          stage.objects
            .filter((o) => o.dynamic)
            .map((o) => [
              o.id,
              { position: objectPosition(stage, o, 0), velocity: objectVelocity(stage, o, 0) },
            ]),
        )
      : undefined,
    bodies: stage.bodies.some((b) => b.dynamic)
      ? Object.fromEntries(
          stage.bodies
            .filter((b) => b.dynamic)
            .map((b) => [
              b.id,
              { position: bodyPosition(stage, b, 0), velocity: bodyVelocity(stage, b, 0) },
            ]),
        )
      : undefined,
    rocket: stage.rocket
      ? {
          partIndex: 0,
          fuel: stage.rocket.parts.map((p) => p.fuelMass),
          ignitions: stage.rocket.parts.map((_, i) =>
            i === 0 && length(plan.launch) > 0 && !hold ? 1 : 0,
          ),
          direction: surfaceLaunch(stage)?.normal ?? {
            x: Math.cos(stage.launchAngle ?? 0),
            y: Math.sin(stage.launchAngle ?? 0),
          },
          throttle: hold ? 0 : Math.min(1, launchFraction(stage, plan)),
          heat: 0,
          stress: 0,
          airborne: !surfaceLaunch(stage),
          separatedAt: {},
        }
      : undefined,
  };
  // A free-flying spawn states where the craft's mass is and how it moves; physics
  // follows the hull's middle, so the tracked base point sits half a hull behind it.
  if (run.rocket && !stage.launchBodyId)
    run.position = sub(run.position, scale(run.rocket.direction, craftHull(stage, run).length / 2));
  // A launch with a Δv cutoff is the first Δv burn: already lit, pointing where the pad points.
  if (run.rocket && plan.launchDv !== undefined && run.rocket.throttle > 0)
    run.rocket.burn = {
      id: 'launch',
      direction: { ...run.rocket.direction },
      remaining: plan.launchDv,
      throttle: run.rocket.throttle,
      lit: true,
    };
  // A cold-gas launch is an instant push: it is finished at once ('after launch' chains).
  if (!stage.rocket) run.firedAt = hold ? {} : { launch: 0 };
  if (hold)
    run.armedPushes = [
      {
        // A rocket's launch is finished when its engine first goes quiet, not at ignition.
        id: stage.rocket ? 'launch:hold' : 'launch',
        trigger: { at: hold.at, atAngle: hold.atAngle, phaseTarget: hold.phaseTarget },
        push: { id: 'launch', time: 0, vector: { ...plan.launch } },
        free: true,
      },
    ];
  if (!stage.rocket) {
    const pad = surfaceLaunch(stage);
    if (pad)
      run.position = settleHull(
        run.position,
        run.attitude!,
        craftHull(stage, run),
        bodyPosition(stage, pad.body, 0),
        pad.body.radius,
        surfaceClearance(stage),
      );
  }
  captureFrame(run, true);
  return run;
}
function integrate(
  stage: Stage,
  p: Vec,
  v: Vec,
  t: number,
  dt: number,
  mass = 1,
  area = 0,
  thrust?: ThrustSpan,
): [Vec, Vec] {
  // Thrust acts through the step with the mass it has at each instant (F / m(t)), so its
  // Δv is the rocket equation's and the path is the same however the step is cut.
  const push = (time: number) => {
    if (!thrust) return { x: 0, y: 0 };
    const tau = time - t;
    if (tau < -1e-12 || tau > thrust.seconds + 1e-12) return { x: 0, y: 0 };
    const m = Math.max(1e-9, thrust.mass - thrust.flow * Math.max(0, tau));
    return scale(thrust.direction, thrust.force / m);
  };
  const acceleration = (p: Vec, v: Vec, time: number) =>
    add(add(gravity(stage, p, time), drag(stage, p, v, time, mass, area)), push(time));
  // A burn that ends inside the step: integrate up to its end, then coast, so the
  // integrator never straddles the cut-off.
  if (thrust && thrust.seconds > 1e-12 && thrust.seconds < dt - 1e-12) {
    const [p1, v1] = nativeRk4(acceleration, p, v, t, thrust.seconds);
    const coast = (q: Vec, w: Vec, time: number) =>
      add(gravity(stage, q, time), drag(stage, q, w, time, mass, area));
    return nativeRk4(coast, p1, v1, t + thrust.seconds, dt - thrust.seconds);
  }
  return nativeRk4(acceleration, p, v, t, dt);
}
/** The push a cold-gas command gives now: fixed on the map, or relative to the orbit. */
export function impulseVector(run: Run, stage: Stage, m: Impulse): Vec {
  // The default push: along the nose (turned by `rotate` degrees from it).
  if (m.rotate !== undefined && m.magnitude !== undefined) {
    const nose = run.attitude ?? (length(run.velocity) > 1e-9 ? run.velocity : { x: 1, y: 0 });
    const a = (m.rotate * Math.PI) / 180,
      n = Math.max(length(nose), 1e-12);
    return scale(
      {
        x: (nose.x * Math.cos(a) - nose.y * Math.sin(a)) / n,
        y: (nose.x * Math.sin(a) + nose.y * Math.cos(a)) / n,
      },
      m.magnitude,
    );
  }
  const to =
    m.heading && m.magnitude !== undefined
      ? resolveHeading(stage, run.position, run.velocity, run.time, m.heading)
      : m.vector;
  if (!run.aimed?.[m.id])
    (run.aimed ??= {})[m.id] = {
      from: { ...(run.attitude ?? (length(run.velocity) > 1e-9 ? run.velocity : { x: 1, y: 0 })) },
      to: { ...to },
    };
  return m.heading && m.magnitude !== undefined ? scale(to, m.magnitude) : m.vector;
}
function scheduleBurn(run: Run, stage: Stage, id: string, actorId: string, b: DvBurn) {
  const actor = actorId === 'craft' ? undefined : run.detached.find((a) => a.id === actorId);
  const position = actor?.position ?? run.position,
    velocity = actor?.velocity ?? run.velocity;
  // An apsis burn turns now toward the heading it will need at that apsis.
  const ahead =
    b.at === 'apoapsis' || b.at === 'periapsis'
      ? apsisFrame(stage, position, velocity, run.time, b.at, b.heading.body ?? b.body)
      : undefined;
  const direction = ahead
    ? headingIn(ahead, b.heading)
    : resolveHeading(stage, position, velocity, run.time, b.heading);
  return startBurn(
    run,
    stage,
    actorId,
    id,
    direction,
    b.dv,
    b.throttle ?? 1,
    b.at
      ? (() => {
          const trigger = settleBody(stage, triggerOf(b)!, position, run.time);
          return {
            trigger,
            heading: b.heading.body ? b.heading : { ...b.heading, body: trigger.body },
          };
        })()
      : undefined,
  );
}
function triggerAt(v: object) {
  return (((v as { burn?: object }).burn ?? v) as { at?: string }).at;
}
function isChainedValue(v: object) {
  return isChained(v as { at?: string });
}
/** The same reservation with its trigger removed (it is due now). */
function untriggered<
  T extends {
    at?: unknown;
    altitude?: unknown;
    delay?: unknown;
    ref?: unknown;
    atAngle?: unknown;
    phaseTarget?: unknown;
  },
>(x: T): T {
  const { at: _a, altitude: _b, delay: _c, ref: _d, atAngle: _e, phaseTarget: _f, ...rest } = x;
  return rest as T;
}
/** Fire cold-gas pushes whose trigger is met; false when one breaks the budget. */
type EngineCommand = NonNullable<RoutePlan['engineCommands']>[number];
/** Where the commanded part is: the craft, or a detached booster. */
function actorState(run: Run, actorId: string) {
  return actorId === 'craft'
    ? { position: run.position, velocity: run.velocity, rocket: run.rocket }
    : (() => {
        const a = run.detached.find((d) => d.id === actorId);
        return a ? { position: a.position, velocity: a.velocity, rocket: a } : undefined;
      })();
}
/**
 * Carry out one engine command now. 출력/끄기 are finished at once; a 회전 is finished
 * when the hull points the new way (so "출력 after 회전" lights only when aligned).
 */
function applyEngine(run: Run, stage: Stage, command: EngineCommand) {
  if (command.releasePayload || command.separate || command.burn) {
    const ok = command.releasePayload
      ? releasePayload(run, stage, command.releasePayload)
      : command.separate
        ? separate(run, stage)
        : scheduleBurn(run, stage, command.id, command.actorId, command.burn!);
    if (ok && !command.burn) (run.firedAt ??= {})[command.id] = run.time;
    return ok;
  }
  let direction = command.direction;
  if (command.rotate !== undefined) {
    // Relative turn: from the way the hull points now, by the set angle.
    const actor = actorState(run, command.actorId);
    if (!actor) return false;
    const pointing =
      actor.rocket && 'direction' in actor.rocket ? actor.rocket.direction : actor.velocity;
    const a = (command.rotate * Math.PI) / 180,
      n = Math.max(length(pointing), 1e-12);
    direction = {
      x: (pointing.x * Math.cos(a) - pointing.y * Math.sin(a)) / n,
      y: (pointing.x * Math.sin(a) + pointing.y * Math.cos(a)) / n,
    };
  } else if (command.heading) {
    const actor = actorState(run, command.actorId);
    if (!actor) return false;
    // Of the two senses an orbit frame allows, the one nearer where the hull points now
    // (as burns do), so a turn never swings round needlessly.
    const pointing =
      actor.rocket && 'direction' in actor.rocket ? actor.rocket.direction : actor.velocity;
    direction = resolveHeadingNear(
      stage,
      actor.position,
      actor.velocity,
      run.time,
      command.heading,
      pointing,
    );
  }
  if (direction && command.throttle === undefined && !run.aimed?.[command.id]) {
    const actor = actorState(run, command.actorId);
    if (actor)
      (run.aimed ??= {})[command.id] = {
        from: {
          ...(actor.rocket && 'direction' in actor.rocket
            ? actor.rocket.direction
            : actor.velocity),
        },
        to: { ...direction },
      };
  }
  const ok = controlEngine(run, stage, command.actorId, command.throttle, direction);
  if (!ok) return false;
  // A turn to an orbit frame holds it until that engine is next cut (the burn it aims);
  // a map turn or a cut ends the hold, and the hull then keeps the pose it has.
  if (command.throttle === 0)
    run.holding = (run.holding ?? []).filter((h) => h.actorId !== command.actorId);
  if (direction && length(direction) > 1e-8) {
    run.holding = (run.holding ?? []).filter((h) => h.actorId !== command.actorId);
    // A hold keeps the body it began around: the frame never switches mid-turn or mid-burn.
    if (command.heading) {
      const actor = actorState(run, command.actorId)!;
      run.holding.push({
        actorId: command.actorId,
        heading: settleBody(stage, command.heading, actor.position, run.time),
      });
    }
  }
  // Later turns replace earlier ones: an unfinished turn of the same part counts as done.
  if (direction && length(direction) > 1e-8) {
    for (const t of run.turning ?? [])
      if (t.actorId === command.actorId) (run.firedAt ??= {})[t.id] = run.time;
    run.turning = (run.turning ?? []).filter((t) => t.actorId !== command.actorId);
    run.turning.push({ id: command.id, actorId: command.actorId, direction: { ...direction } });
  } else (run.firedAt ??= {})[command.id] = run.time;
  return true;
}
/** Engine commands armed on an orbital event act when it comes. */
/**
 * Reservations no longer wait for the one ahead of them (user, 2026-12-03: one chip at a
 * time cut into the player's freedom). Each acts at its own time, or arms at its own time
 * for its event; two chips due together both act. Kept as a hook so a later rule could
 * hold one back; it never does now.
 */
function holdBack(_run: Run, _value: { id: string }) {
  return false;
}
/** Held-back reservations whose predecessor has now acted, as schedule entries. */
function released(run: Run): ReturnType<typeof chainedEvents> {
  if (!run.deferred?.length) return [];
  const ready = run.deferred.filter((id) => {
    const prev = previousInOrder(run.plan, id);
    return !prev || acted(run, prev);
  });
  if (!ready.length) return [];
  run.deferred = run.deferred.filter((id) => !ready.includes(id));
  return ready.flatMap((id): ReturnType<typeof chainedEvents> => {
    const ci = run.plan.engineCommands?.findIndex((c) => c.id === id) ?? -1;
    if (ci >= 0)
      return [
        { kind: 'engine' as const, index: ci, time: run.time, value: run.plan.engineCommands![ci] },
      ];
    const pi = run.plan.impulses.findIndex((m) => m.id === id);
    return pi >= 0
      ? [{ kind: 'impulse' as const, index: pi, time: run.time, value: run.plan.impulses[pi] }]
      : [];
  });
}
/** A reservation has acted: it fired, or it was carried out (a turn counts once begun),
 * and is not itself still waiting for its own event. */
function acted(run: Run, id: string) {
  if (run.firedAt?.[id] !== undefined) return true;
  return (
    run.applied.has(id) &&
    !run.armedCommands?.some((a) => a.id === id) &&
    !run.armedPushes?.some((a) => a.id === id)
  );
}
/**
 * "끄기 at a speed or an orbit height" whose value is already behind the burn when it is
 * armed: a braking burn lit below the set speed, a raising burn whose orbit is already
 * higher than the set height when the cut-off is armed.
 * Waiting for a crossing would run the engine on until the value came back round (a lander
 * braking through zero and climbing away); the player meant "stop once it gets there", and
 * it is there. So a cut-off fires on its first step if the value moves away from the set
 * value (user, 2026-12-01: no verdicts that contradict what the plan plainly says).
 */
function alreadyPassed(run: Run, armed: ArmedCommand, now: TriggerReading) {
  if (armed.command.throttle !== 0 || armed.prev || !armed.last) return false;
  const at = armed.trigger.at;
  if (at !== 'speed' && at !== 'apo-height' && at !== 'peri-height') return false;
  // Only while the engine is really pushing (lit, fuelled, not still turning): then the
  // change over the step is the burn's, not gravity's.
  const rocket = actorState(run, armed.command.actorId)?.rocket;
  const fuelled = !rocket
    ? false
    : 'partIndex' in rocket
      ? (rocket.fuel[rocket.partIndex] ?? 0) > 1e-9
      : rocket.fuel > 1e-9;
  if (!rocket || !(rocket.throttle > 0) || !fuelled) return false;
  if (run.turning?.some((t) => t.actorId === armed.command.actorId)) return false;
  const a = watched(at, armed.last),
    b = watched(at, now),
    v = armed.trigger.altitude ?? 0;
  if (a === undefined || b === undefined || Math.abs(b - a) < 1e-12) return false;
  return (b - a) * (v - b) < 0;
}
/**
 * "끄기 at orbit height" that this burn can no longer reach: the near point has stopped
 * rising (or the far point stopped falling) short of the set height, and turns back. A
 * near point cannot rise above where the craft is, and a long burn's fixed nose leaves the
 * orbit's near point well short of that; burning on only throws the far point away (user,
 * 2026-12-03: both cut-offs at the station's height flew the craft out of the map). The
 * player meant "as far as this gets"; it is as far as it gets, so the engine stops there.
 */
function outOfReach(run: Run, armed: ArmedCommand, now: TriggerReading) {
  if (armed.command.throttle !== 0 || !armed.last || !armed.prev) return false;
  const at = armed.trigger.at;
  if (at !== 'apo-height' && at !== 'peri-height') return false;
  const rocket = actorState(run, armed.command.actorId)?.rocket;
  if (!rocket || !(rocket.throttle > 0)) return false;
  if (run.turning?.some((t) => t.actorId === armed.command.actorId)) return false;
  const a = watched(at, armed.last),
    b = watched(at, now),
    v = armed.trigger.altitude ?? 0;
  if (a === undefined || b === undefined) return false;
  const toward = (b - a) * (v - b);
  // Only a burn that has been bringing the height closer can fall short of it: a burn that
  // never moved it toward the set height (the launch climb under a near-point cut-off placed
  // early) is not the burn this cut-off is for.
  if (toward > 1e-9) armed.closing = true;
  // Moving away from the set height, which is still ahead of it.
  return !!armed.closing && toward < -1e-9;
}
function fireArmedCommands(run: Run, stage: Stage) {
  if (!run.armedCommands?.length) return true;
  for (const armed of [...run.armedCommands]) {
    const actor = actorState(run, armed.command.actorId);
    if (!actor) continue;
    const now = triggerReading(
      stage,
      actor.position,
      actor.velocity,
      run.time,
      armed.trigger.phaseTarget,
      armed.trigger.body,
    );
    // Orbit heights are read at the craft's track point — the point the trail and the map
    // calculator use — so "끄기 at orbit height 2.3" ends where the calculator shows 2.3
    // (user, 2026-12-01). Heights above ground stay at the hull base, where it touches down.
    if (run.rocket && (armed.trigger.at === 'apo-height' || armed.trigger.at === 'peri-height')) {
      const c = triggerReading(
        stage,
        craftCenter(stage, run, armed.command.actorId),
        actor.velocity,
        run.time,
        armed.trigger.phaseTarget,
        armed.trigger.body,
      );
      now.apoHeight = c.apoHeight;
      now.periHeight = c.periHeight;
    }
    // A cut-off on a speed or an orbit height watches only while its engine burns: with the
    // engine off the value can pass the set one (a fall speeding up, a coast) and stopping
    // nothing would use the chip up. Chips no longer wait for the one ahead of them
    // (user, 2026-12-03), so a cut-off placed before its ignition still means that burn.
    const watchesBurn =
      armed.command.throttle === 0 &&
      (armed.trigger.at === 'speed' ||
        armed.trigger.at === 'apo-height' ||
        armed.trigger.at === 'peri-height');
    const engine = actor.rocket as { throttle?: number } | undefined;
    if (watchesBurn && !((engine?.throttle ?? 0) > 0)) {
      armed.prev = armed.last = undefined;
      armed.closing = false;
      continue;
    }
    const fired =
      triggerFired(armed.trigger, armed.last, now, run.firedAt) ||
      alreadyPassed(run, armed, now) ||
      outOfReach(run, armed, now);
    armed.prev = armed.last;
    armed.last = now;
    if (!fired) continue;
    run.armedCommands = run.armedCommands.filter((a) => a !== armed);
    if (!applyEngine(run, stage, armed.command)) return false;
  }
  return true;
}
/**
 * When an armed speed cut-off will be reached, extrapolated from the speed's change over the
 * last step: the step is cut short there, so the engine stops at the set speed, not up to a
 * step later. Re-estimated every step, so it closes in on the crossing.
 */
function nextSpeedCrossing(run: Run): number {
  let next = Infinity;
  for (const a of run.armedCommands ?? []) {
    if (!a.last || !a.prev) continue;
    const s1 = watched(a.trigger.at, a.last),
      s0 = watched(a.trigger.at, a.prev),
      dt = a.last.time - a.prev.time;
    if (s1 === undefined || s0 === undefined || dt <= 1e-9 || s1 > 1e8 || s0 > 1e8) continue;
    const rate = (s1 - s0) / dt,
      left = (a.trigger.altitude ?? 0) - s1;
    if (Math.abs(rate) < 1e-12 || Math.sign(left) !== Math.sign(rate)) continue;
    // Closes in rather than jumping: a watched value that speeds up as it nears its mark
    // (an orbit height near escape) would be overshot by a straight-line guess.
    const ahead = left / rate,
      t = run.time + (ahead > 0.002 ? ahead * 0.6 : ahead);
    if (t > run.time + 1e-7) next = Math.min(next, t);
  }
  return next;
}
/** Holds follow their frame; a turn is finished once its part points the commanded way. */
function settleTurns(run: Run, stage: Stage) {
  for (const h of run.holding ?? []) {
    const actor = actorState(run, h.actorId);
    const state = actor?.rocket;
    if (!actor || !state || !('direction' in state)) continue;
    const d = resolveHeadingNear(
      stage,
      actor.position,
      actor.velocity,
      run.time,
      h.heading,
      state.direction,
    );
    state.targetDirection = d;
    for (const t of run.turning ?? []) if (t.actorId === h.actorId) t.direction = d;
  }
  if (!run.turning?.length) return;
  run.turning = run.turning.filter((t) => {
    const state = actorState(run, t.actorId)?.rocket;
    const pointing = state && 'direction' in state ? state.direction : undefined;
    if (!pointing || angleBetween(pointing, t.direction) > BURN_ALIGN) return true;
    (run.firedAt ??= {})[t.id] = run.time;
    return false;
  });
}
function fireArmedPushes(run: Run, stage: Stage) {
  if (!run.armedPushes?.length) return true;
  for (const armed of [...run.armedPushes]) {
    const now = triggerReading(
      stage,
      run.position,
      run.velocity,
      run.time,
      armed.trigger.phaseTarget,
      armed.trigger.body,
    );
    const fired = triggerFired(armed.trigger, armed.last, now, run.firedAt);
    armed.last = now;
    if (!fired) continue;
    run.armedPushes = run.armedPushes.filter((a) => a !== armed);
    if (armed.free) {
      if (run.rocket && stage.rocket) {
        // The held rocket lights its first stage now, exactly as an immediate launch would.
        const plan = run.initialPlan ?? run.plan;
        run.rocket.throttle = Math.min(1, launchFraction(stage, plan));
        run.rocket.ignitions[0] = 1;
        if (plan.launchDv !== undefined && run.rocket.throttle > 0)
          run.rocket.burn = {
            id: 'launch',
            direction: { ...run.rocket.direction },
            remaining: plan.launchDv,
            throttle: run.rocket.throttle,
            lit: true,
          };
      } else {
        // The launcher throws the craft off the pad, even level with the ground.
        run.velocity = add(run.velocity, armed.push.vector);
        delete run.landed;
        delete run.touchdownSpeed;
        delete run.touchdownNormalSpeed;
        delete run.touchdownTangentialSpeed;
        delete run.touchdownTilt;
      }
      (run.firedAt ??= {})[armed.id] = run.time;
      continue;
    }
    // `impulse` skips ids already applied, so it is told under a fired id.
    if (!impulse(run, stage, impulseVector(run, stage, armed.push), armed.id + ':fired'))
      return false;
    (run.firedAt ??= {})[armed.id] = run.time;
  }
  return true;
}
export function impulse(run: Run, stage: Stage, vector: Vec, id: string): boolean {
  if (run.status !== 'running' || ![vector.x, vector.y].every(Number.isFinite)) return false;
  if (run.applied.has(id)) return true;
  if (run.used + length(vector) > stage.rules.maneuverBudget + 1e-8) return false;
  run.applied.add(id);
  run.used += length(vector);
  // The record keeps the moment just before an instant change as well as just after.
  if (run.frames) captureFrame(run, true, true);
  run.velocity = add(run.velocity, vector);
  // Thrust acts along the nose (2026-11-23, user): a cold-gas craft turns to face the way it
  // is pushed and keeps that attitude until the next push.
  // (The pad's launch push is the launch rail's, not the craft's jets: it leaves upright.)
  const size = length(vector);
  if (!run.rocket && size > 1e-12 && id !== 'launch' && !id.startsWith('launch:')) {
    run.attitude = scale(vector, 1 / size);
    run.pushedAttitude = true;
  }
  return true;
}
function observe(stage: Stage, run: Run, objects: WorldObject[], before: Vec): void {
  for (const object of objects) {
    const position = objectPosition(stage, object, run.time);
    if (
      object.kind !== 'sensor' ||
      run.sampled.has(object.id) ||
      !segmentHitsCircle(sub(before, position), sub(run.position, position), object.radius)
    )
      continue;
    run.sampled.add(object.id);
    const force = gravity(stage, run.position, run.time);
    const nearest = stage.bodies
      .filter((b) => b.kind !== 'barycenter')
      .map((b) => ({ body: b, delta: sub(run.position, bodyPosition(stage, b, run.time)) }))
      .sort((a, b) => length(a.delta) - length(b.delta))[0];
    const distanceVector = nearest?.delta ?? run.position;
    const values: Record<WorldObject['sensor'], [number, Vec, string]> = {
      speed: [length(run.velocity), run.velocity, '빠르기'],
      gravity: [length(force), force, '중력 방향과 세기'],
      distance: [
        length(distanceVector),
        distanceVector,
        nearest ? nearest.body.name + ' 중심까지 거리' : '원점까지 거리',
      ],
      direction: [Math.atan2(run.velocity.y, run.velocity.x), run.velocity, '진행 방향'],
      clock: [run.time, { x: 0, y: 0 }, '통과 시각'],
    };
    const [value, vector, text] = values[object.sensor];
    const reading: Observation = {
      id: `${object.id}-${run.observations.length}`,
      deviceId: object.id,
      kind: object.sensor,
      position: { ...run.position },
      time: run.time,
      value,
      vector: { ...vector },
      text,
    };
    run.observations.push(reading);
  }
}
export function tick(
  run: Run,
  source: Stage,
  dt = WORLD_STEP,
  objects = source.objects,
  record = true,
  stopAtCue = false,
): void {
  // Every terminal path, including early command and damage returns, records
  // the final state. captureFrame replaces an existing same-time frame.
  try {
    let stage = dynamicView(source, run);
    if (run.status === 'impact') {
      advanceImpact(run, stage, dt);
      if (record) captureFrame(run, run.status !== 'impact');
      return;
    }
    if (run.status !== 'running') return;
    let remaining = dt;
    while (remaining > 1e-9 && run.status === 'running') {
      const appliedBefore = run.applied.size;
      // Timed reservations first, then those chained to one that just finished (a chain
      // can cascade within the same instant, so it is re-read until nothing new is due).
      // Every reservation due now acts now: none waits for the one ahead of it.
      const queue = dueEvents(run).filter((e) => !holdBack(run, e.value));
      for (let guard = 0; guard < 4096; guard++) {
        const chained = [...chainedEvents(run), ...released(run)].filter(
          (e) => !queue.some((q) => q.value.id === e.value.id),
        );
        if (!queue.length && !chained.length) break;
        queue.push(...chained);
        const event = queue.shift()!;
        // A chained reservation runs now: it is due, so it is not armed again.
        // An 'after' reservation is due now, so it runs untriggered; one that waits for an
        // apsis or angle from here is armed now with its trigger intact.
        const chainedNow = isChainedValue(event.value) && triggerAt(event.value) === 'after';
        if (chainedNow) {
          if (event.kind === 'engine' && event.value.burn)
            event.value = { ...event.value, burn: untriggered(event.value.burn) };
          if (event.kind === 'impulse') event.value = untriggered(event.value);
        }
        const command = event.value;
        if (run.applied.has(command.id)) continue;
        if (event.kind === 'engine') {
          const command = event.value;
          // An engine command waiting for an orbital event is armed now and acts then.
          if (!command.burn && command.at && command.at !== 'after') {
            const actor = actorState(run, command.actorId);
            const trigger = actor
              ? settleBody(stage, triggerOf(command)!, actor.position, run.time)
              : triggerOf(command)!;
            (run.armedCommands ??= []).push({
              id: command.id,
              trigger,
              // A turn armed on an event reads its frame around the same body as its trigger.
              command:
                command.heading && !command.heading.body && trigger.body
                  ? { ...command, heading: { ...command.heading, body: trigger.body } }
                  : command,
            });
            run.applied.add(command.id);
            continue;
          }
          const accepted = applyEngine(run, stage, command);
          if (!accepted) {
            run.status = 'failed';
            run.reason =
              command.time.toFixed(2) +
              '초의 예약을 실행하지 못했습니다. 남은 단, 연료와 재점화 횟수를 계획에서 확인하세요.';
            if (record) captureFrame(run, true);
            return;
          }
          run.applied.add(command.id);
        } else if (event.value.at) {
          // Armed push: it fires later, when its trigger is met (see fireArmedPushes).
          const trigger = settleBody(stage, triggerOf(event.value)!, run.position, run.time);
          const push = event.value;
          (run.armedPushes ??= []).push({
            id: command.id,
            trigger,
            push:
              push.heading && !push.heading.body && trigger.body
                ? { ...push, heading: { ...push.heading, body: trigger.body } }
                : push,
          });
          run.applied.add(command.id);
        } else {
          if (!impulse(run, stage, impulseVector(run, stage, event.value), command.id)) {
            run.status = 'failed';
            run.reason = '수정 추진의 총량 한도를 넘었습니다.';
            return;
          }
          (run.firedAt ??= {})[command.id] = run.time;
        }
      }
      if (!fireArmedCommands(run, stage)) {
        run.status = 'failed';
        run.reason =
          '사건에 맞춘 엔진 예약을 실행하지 못했습니다. 남은 단, 연료와 재점화 횟수를 계획에서 확인하세요.';
        if (record) captureFrame(run, true);
        return;
      }
      settleTurns(run, stage);
      if (!fireArmedPushes(run, stage)) {
        run.status = 'failed';
        run.reason = '수정 추진의 총량 한도를 넘었습니다.';
        return;
      }
      const recordedCommands = Object.keys(run.blackbox ?? {}).length;
      recordBlackbox(run, stage);
      if (
        record &&
        (run.applied.size !== appliedBefore ||
          Object.keys(run.blackbox ?? {}).length !== recordedCommands)
      )
        captureFrame(run, true);
      // A push that just fired may release reservations chained to it at this instant.
      if (chainedEvents(run).length) continue;
      const nextCommand = Math.min(nextEventTime(run), Math.max(run.time, nextChainedTime(run)));
      const gridTime = nextPhysicsBoundary(run.time),
        gridGap = gridTime - run.time;
      const slice = Math.min(
        remaining,
        gridGap,
        nextCommand - run.time,
        nextSpeedCrossing(run) - run.time,
        missionTimeLimit(stage) - run.time,
      );
      if (slice < 1e-9) {
        run.status = run.probe ? 'observed' : 'failed';
        run.reason = '임무 시간을 모두 사용했습니다.';
        break;
      }
      const stepWorld = stage;
      const beforeVelocity = { ...run.velocity };
      const beforeHeading = { ...(run.rocket?.direction ?? run.attitude ?? run.velocity) };
      const before = { ...run.position },
        beforeActors = Object.fromEntries([
          ...run.detached.map((a) => [a.id, { ...a.position }]),
          ...stage.bodies.map((b) => [b.id, bodyPosition(stage, b, run.time)]),
          ...stage.objects.map((o) => [o.id, objectPosition(stage, o, run.time)]),
        ]),
        previousTime = run.time;
      advanceBodies(source, run, slice);
      // Airborne, the main craft's thrust goes into the integrator; on the ground it is
      // added at once (lift-off is judged from that change).
      const thrust: { span?: ThrustSpan } | undefined =
        run.rocket?.airborne && !run.landed ? {} : undefined;
      const damage = poweredStep(run, stage, slice, undefined, thrust);
      if (run.rocket && stage.rocket?.parts[run.rocket.partIndex]) {
        const p = stage.rocket.parts[run.rocket.partIndex];
        run.peakLoad = Math.max(
          run.peakLoad ?? 0,
          run.rocket.heat / p.maxHeat,
          run.rocket.stress / 0.2,
        );
      }
      if (damage) {
        run.status = 'failed';
        run.reason = damage;
        return;
      }
      const part = stage.rocket?.parts[run.rocket?.partIndex ?? 0];
      if (run.landed) {
        const body = stage.bodies.find((b) => b.id === run.landed!.bodyId)!,
          d = sub(run.position, bodyPosition(stage, body, previousTime)),
          v = sub(run.velocity, bodyVelocity(stage, body, previousTime));
        const normal = scale(d, 1 / Math.max(length(d), 1e-9));
        const thrustAcceleration = dot(sub(run.velocity, beforeVelocity), normal) / slice;
        const bodyAcceleration = scale(
          sub(
            bodyVelocity(stage, body, previousTime + slice),
            bodyVelocity(stage, body, previousTime),
          ),
          1 / slice,
        );
        const effectiveGravity =
          -dot(sub(gravity(stage, run.position, previousTime), bodyAcceleration), normal) -
          (body.spin ?? 0) ** 2 * length(d);
        // Support supplies the missing normal force while fuel is still burnt.
        // Cold-gas impulses retain their existing immediate-liftoff behaviour.
        const lifts = run.rocket
          ? thrustAcceleration > effectiveGravity + 1e-8
          : dot(d, v) / Math.max(length(d), 1e-9) > 1e-8;
        if (lifts) {
          delete run.landed;
          delete run.touchdownSpeed;
          delete run.touchdownNormalSpeed;
          delete run.touchdownTangentialSpeed;
          delete run.touchdownTilt;
        }
      }
      if (run.landed) {
        const body = stage.bodies.find((b) => b.id === run.landed!.bodyId)!;
        run.landed.angle += (body.spin ?? 0) * slice;
        if (run.rocket)
          run.rocket.direction = rotate(run.rocket.direction, (body.spin ?? 0) * slice);
        if (run.attitude) run.attitude = rotate(run.attitude, (body.spin ?? 0) * slice);
        run.position = add(bodyPosition(stage, body, run.time + slice), {
          x: Math.cos(run.landed.angle) * (body.radius + surfaceClearance(stage)),
          y: Math.sin(run.landed.angle) * (body.radius + surfaceClearance(stage)),
        });
        run.position = settleHull(
          run.position,
          run.rocket?.direction ?? run.attitude ?? run.velocity,
          craftHull(stage, run),
          bodyPosition(stage, body, run.time + slice),
          body.radius,
          surfaceClearance(stage),
        );
        run.velocity = surfaceVelocity(stage, body, run.position, run.time + slice);
      } else {
        // The tracked point is the hull's base; the mass moves with the hull's middle.
        // Integrating the middle keeps a turn (which pivots about the middle) from
        // shifting the orbit.
        const middle = run.rocket
          ? scale(run.rocket.direction, craftHull(stage, run).length / 2)
          : { x: 0, y: 0 };
        const [centre, velocity] = integrate(
          stage,
          add(run.position, middle),
          run.velocity,
          run.time,
          slice,
          stage.rocket ? rocketMass(stage, run) : 1,
          part?.area ?? 0,
          thrust?.span,
        );
        run.position = sub(centre, middle);
        run.velocity = velocity;
      }
      run.time = slice === gridGap ? gridTime : run.time + slice;
      remaining -= slice;
      // The launch is finished the first time the main engine goes quiet (Δv cutoff, empty
      // stage or a stop command): reservations that follow 'launch' count from here.
      if (
        run.rocket &&
        run.firedAt?.launch === undefined &&
        run.time > 0 &&
        !run.armedPushes?.some((a) => a.free) &&
        run.rocket.throttle <= 0 &&
        !run.rocket.burn
      )
        (run.firedAt ??= {}).launch = run.time;
      stage = dynamicView(source, run);
      for (const actor of run.detached) {
        actor.age += slice;
        if (actor.status === 'landed') {
          const body = stage.bodies.find((b) => b.id === actor.bodyId)!;
          actor.angle! += (body.spin ?? 0) * slice;
          actor.direction = rotate(actor.direction, (body.spin ?? 0) * slice);
          actor.position = add(bodyPosition(stage, body, run.time), {
            x: Math.cos(actor.angle!) * (body.radius + surfaceClearance(stage)),
            y: Math.sin(actor.angle!) * (body.radius + surfaceClearance(stage)),
          });
          actor.position = settleHull(
            actor.position,
            actor.direction,
            hullSize(1, true, craftScale(stage)),
            bodyPosition(stage, body, run.time),
            body.radius,
            surfaceClearance(stage),
          );
          actor.velocity = surfaceVelocity(stage, body, actor.position, run.time);
          continue;
        }
        if (actor.status === 'crashed') continue;
        const previous = { ...actor.position },
          previousVelocity = { ...actor.velocity },
          previousHeading = { ...actor.direction },
          damage = actor.payload ? '' : poweredStep(run, stage, slice, actor),
          part = actor.payload
            ? {
                area: stage.rocket!.payloads!.find((p) => p.id === actor.id)!.area,
                maxLandingSpeed: 0.05,
                maxLandingTilt: undefined as number | undefined,
              }
            : stage.rocket!.parts.find((p) => p.id === actor.id)!;
        const middle = actor.payload
          ? { x: 0, y: 0 }
          : scale(actor.direction, segmentLength(stage) / 2);
        const [actorCentre, actorVelocity] = integrate(
          stepWorld,
          add(actor.position, middle),
          actor.velocity,
          previousTime,
          slice,
          actor.dryMass + actor.fuel,
          part.area,
        );
        actor.position = sub(actorCentre, middle);
        actor.velocity = actorVelocity;
        if (actor.payload) {
          const a = atmosphericState(stage, actor.position, actor.velocity, run.time);
          actor.heat = Math.max(
            0,
            actor.heat + (Math.sqrt(a.density) * a.speed ** 3 * part.area * 0.4 - 0.03) * slice,
          );
        }
        const hull = hullSize(1, true, craftScale(stage));
        const hit = firstContact(
          stepWorld,
          stage,
          previous,
          actor.position,
          previousHeading,
          actor.direction,
          hull,
          previousTime,
          run.time,
        );
        if (hit) {
          const pose = hullPoseAt(
            previous,
            actor.position,
            previousHeading,
            actor.direction,
            hull,
            hit.fraction,
          );
          const at = previousTime + slice * hit.fraction;
          actor.position = pose.position;
          actor.direction = pose.heading;
          actor.velocity = add(
            previousVelocity,
            scale(sub(actor.velocity, previousVelocity), hit.fraction),
          );
          actor.throttle = 0;
          if (hit.body) {
            const b = hit.body;
            const touchdown = landingReading(
              stage,
              b,
              actor.position,
              actor.velocity,
              actor.direction,
              at,
              part.maxLandingSpeed ?? 0.18,
              part.maxLandingTilt ?? LANDING_TILT,
            );
            actor.bodyId = b.id;
            actor.touchdownSpeed = touchdown.speed;
            actor.touchdownNormalSpeed = touchdown.normalSpeed;
            actor.touchdownTangentialSpeed = touchdown.tangentSpeed;
            actor.touchdownTilt = touchdown.tilt;
            actor.status = touchdown.safe ? 'landed' : 'crashed';
            actor.angle = Math.atan2(
              actor.position.y - bodyPosition(stage, b, at).y,
              actor.position.x - bodyPosition(stage, b, at).x,
            );
            actor.angle += (b.spin ?? 0) * (run.time - at);
            actor.position = add(bodyPosition(stage, b, run.time), {
              x: Math.cos(actor.angle) * (b.radius + surfaceClearance(stage)),
              y: Math.sin(actor.angle) * (b.radius + surfaceClearance(stage)),
            });
            actor.position = settleHull(
              actor.position,
              actor.direction,
              hull,
              bodyPosition(stage, b, run.time),
              b.radius,
              surfaceClearance(stage),
            );
            if (actor.status === 'landed')
              actor.velocity = surfaceVelocity(stage, b, actor.position, run.time);
          } else actor.status = 'crashed';
        }
        if (damage || length(actor.position) > stage.rules.worldRadius) actor.status = 'crashed';
        if (!actor.payload)
          run.peakLoad = Math.max(
            run.peakLoad ?? 0,
            actor.heat / stage.rocket!.parts.find((p) => p.id === actor.id)!.maxHeat,
            actor.stress / 0.2,
          );
      }
      let collisionBodyId: string | undefined;
      let landedSafely = false,
        tippedOver = false;
      let contactTime = Infinity;
      // A cold-gas craft that has not pushed yet holds the local vertical; after a push it
      // keeps facing the way it pushed (thrust is along the nose). Powered vehicles use the
      // player's planned engine attitude.
      if (!run.rocket && !run.landed && !run.pushedAttitude) {
        const nearest = stage.bodies
          .filter((b) => b.kind !== 'barycenter')
          .sort(
            (a, b) =>
              length(sub(run.position, bodyPosition(stage, a, run.time))) -
              a.radius -
              length(sub(run.position, bodyPosition(stage, b, run.time))) +
              b.radius,
          )[0];
        if (nearest) {
          const d = sub(run.position, bodyPosition(stage, nearest, run.time));
          run.attitude = scale(d, 1 / Math.max(length(d), 1e-9));
        }
      }
      // The pad holds the same upright pose painted by the renderer until lift-off.
      const incomingPose =
        run.rocket && !run.rocket.airborne
          ? (surfaceLaunch(stage, run.time)?.normal ?? run.rocket.direction)
          : (run.rocket?.direction ?? run.attitude ?? run.velocity);
      const contact = firstContact(
        stepWorld,
        stage,
        before,
        run.position,
        beforeHeading,
        incomingPose,
        craftHull(stage, run),
        previousTime,
        run.time,
        run.landed?.bodyId,
      );
      let contactPose = incomingPose;
      const hazard = !!contact?.object;
      if (contact) {
        contactTime = contact.fraction;
        collisionBodyId = contact.body?.id;
        const pose = hullPoseAt(
          before,
          run.position,
          beforeHeading,
          incomingPose,
          craftHull(stage, run),
          contactTime,
        );
        contactPose = pose.heading;
        run.position = pose.position;
        run.velocity = add(beforeVelocity, scale(sub(run.velocity, beforeVelocity), contactTime));
        if (run.rocket) run.rocket.direction = contactPose;
        else run.attitude = contactPose;
        if (contact.body)
          run.position = settleHull(
            run.position,
            contactPose,
            craftHull(stage, run),
            bodyPosition(stage, contact.body, previousTime + slice * contactTime),
            contact.body.radius,
            surfaceClearance(stage),
          );
      }
      if (run.rocket && !run.rocket.airborne) {
        const pad = surfaceLaunch(stage, run.time);
        if (pad) {
          const altitude =
            length(sub(run.position, bodyPosition(stage, pad.body, run.time))) - pad.body.radius;
          if (altitude > surfaceClearance(stage) + 1e-6) run.rocket.airborne = true;
          else if (!hazard && (!collisionBodyId || collisionBodyId === pad.body.id)) {
            collisionBodyId = undefined;
            run.position = pad.position;
            run.velocity = pad.velocity;
          }
        }
      }
      if (collisionBodyId) {
        const b = stage.bodies.find((b) => b.id === collisionBodyId)!;
        const touchdown = landingReading(
          stage,
          b,
          run.position,
          run.velocity,
          contactPose,
          previousTime + slice * contactTime,
          part?.maxLandingSpeed ?? 0.18,
          run.rocket ? (part?.maxLandingTilt ?? LANDING_TILT) : undefined,
        );
        run.touchdownSpeed = touchdown.speed;
        run.touchdownNormalSpeed = touchdown.normalSpeed;
        run.touchdownTangentialSpeed = touchdown.tangentSpeed;
        landedSafely = touchdown.safe;
        run.touchdownTilt = touchdown.tilt;
        tippedOver = touchdown.tipped;
      }
      if (collisionBodyId) {
        const body = stage.bodies.find((b) => b.id === collisionBodyId)!;
        const accepted = landedSafely;
        if (accepted) {
          const center = bodyPosition(stage, body, run.time);
          const at = previousTime + slice * contactTime;
          const contactCenter = bodyPosition(stage, body, at);
          const rotation = (body.spin ?? 0) * (run.time - at);
          contactPose = rotate(contactPose, rotation);
          if (run.rocket) run.rocket.direction = contactPose;
          else run.attitude = contactPose;
          run.landed = {
            bodyId: body.id,
            angle:
              Math.atan2(run.position.y - contactCenter.y, run.position.x - contactCenter.x) +
              rotation,
          };
          run.position = add(center, {
            x: Math.cos(run.landed.angle) * (body.radius + surfaceClearance(stage)),
            y: Math.sin(run.landed.angle) * (body.radius + surfaceClearance(stage)),
          });
          run.position = settleHull(
            run.position,
            contactPose,
            craftHull(stage, run),
            center,
            body.radius,
            surfaceClearance(stage),
          );
          run.velocity = surfaceVelocity(stage, body, run.position, run.time);
          if (run.rocket) run.rocket.throttle = 0;
        }
      }
      const context = {
        stage,
        run,
        before,
        beforeActors,
        dt: slice,
        previousTime,
        collisionBodyId,
      };
      updateGoals(context);
      const cueCount = run.evidence.cues.length;
      if (record) collectEvidence(context);
      if (stopAtCue && run.evidence.cues.slice(cueCount).some((c) => c.pause)) remaining = 0;
      if (record) {
        observe(stage, run, objects, before);
        if (run.time - run.lastTrail >= 0.05) {
          run.trail.push({
            position: craftCenter(stage, run),
            velocity: { ...run.velocity },
            load:
              run.rocket && part
                ? Math.max(run.rocket.heat / part.maxHeat, run.rocket.stress / 0.2)
                : undefined,
            targets: Object.fromEntries([
              ...stage.bodies
                .filter((b) => b.motion || b.dynamic)
                .map((b) => [b.id, bodyPosition(stage, b, run.time)]),
              ...stage.objects
                .filter((o) => o.motion || o.dynamic)
                .map((o) => [o.id, objectPosition(stage, o, run.time)]),
            ]),
            time: run.time,
          });
          run.lastTrail = run.time;
        }
      }
      const roots = run.goalRoots ?? objectiveGoals(stage).map((g) => g.id);
      const won =
        stage.goalMode === 'all'
          ? roots.length > 0 && roots.every((id) => run.goals[id]?.complete)
          : roots.some((id) => run.goals[id]?.complete);
      const outcome = flightOutcome(hybridFloat, {
        goals: Number(won),
        collision: Number(!!collisionBodyId),
        landed: Number(!!run.landed),
        hazard: Number(hazard),
        probe: Number(run.probe),
        expired: Number(
          !Number.isFinite(run.position.x) ||
            !Number.isFinite(run.position.y) ||
            length(run.position) > stage.rules.worldRadius ||
            run.time >= missionTimeLimit(stage) - 1e-8,
        ),
      });
      if (outcome.won) {
        run.status = 'won';
        run.reason = '임무 완료! 계획한 경로가 목표를 달성했습니다.';
      } else if (outcome.impact) {
        const body = stage.bodies.find((b) => b.id === collisionBodyId)!,
          center = bodyPosition(stage, body, run.time),
          normal = scale(
            sub(run.position, center),
            1 / Math.max(length(sub(run.position, center)), 1e-9),
          ),
          relative = sub(run.velocity, bodyVelocity(stage, body, run.time));
        const incomingDirection = { ...contactPose };
        run.position = settleHull(
          run.position,
          incomingDirection,
          craftHull(stage, run),
          center,
          body.radius,
          surfaceClearance(stage),
        );
        run.velocity = add(
          bodyVelocity(stage, body, run.time),
          scale(sub(relative, scale(normal, 1.2 * Math.min(0, dot(relative, normal)))), 0.55),
        );
        run.status = 'impact';
        const limits = landingBounds(stage, part?.maxLandingSpeed ?? 0.18);
        run.reason = ['planet', 'moon'].includes(body.kind)
          ? tippedOver &&
            Math.hypot(
              run.touchdownNormalSpeed! / limits.normal,
              run.touchdownTangentialSpeed! / limits.tangent,
            ) <=
              1 + 1e-8
            ? '기울어진 채 닿아 기체가 넘어졌습니다.'
            : run.touchdownNormalSpeed! / limits.normal >=
                run.touchdownTangentialSpeed! / limits.tangent
              ? '지면 충격이 기체의 착륙 한계를 넘었습니다.'
              : '옆미끄러짐이 기체의 착륙 한계를 넘었습니다.'
          : body.name + '와 충돌했습니다.';
        run.impact = beginImpact(run, stage, body, incomingDirection);
      } else if (outcome.hazard) {
        run.status = 'failed';
        run.reason = (contact?.object?.name ?? '비행 물체') + '에 충돌했습니다.';
      } else if (outcome.failed || outcome.observed) {
        run.status = run.probe ? 'observed' : 'failed';
        run.reason = run.probe
          ? '시험 비행의 기록을 가져왔습니다.'
          : length(run.position) > stage.rules.worldRadius
            ? '탐사 범위를 벗어났습니다.'
            : !Number.isFinite(run.position.x) || !Number.isFinite(run.position.y)
              ? '물리 상태를 계산할 수 없어 비행을 중단했습니다.'
              : '임무 시간이 끝났습니다.';
      }
      if (record) captureFrame(run, run.status !== 'running');
    }
  } finally {
    if (record && run.status !== 'running' && run.status !== 'impact') captureFrame(run, true);
  }
}
// Batch execution is bounded independently of unlimited real-time gameplay.
export function execute(
  stage: Stage,
  plan: RoutePlan,
  record = false,
  horizon = stage.audit.timeLimit ?? stage.rules.maxTime,
): Run {
  if (!Number.isFinite(horizon) || horizon <= 0)
    throw new Error('자동 검사 시간은 유한한 양수여야 합니다.');
  const run = createRun(stage, plan);
  while ((run.status === 'running' || run.status === 'impact') && run.time < horizon - 1e-8)
    tick(run, stage, Math.min(0.1, horizon - run.time), stage.objects, record);
  if (run.status === 'running' || run.status === 'impact') {
    run.status = 'observed';
    run.reason = '자동 검사 시간에 도달했습니다. 무제한 임무의 실패 판정은 아닙니다.';
    if (record) captureFrame(run, true);
  }
  return run;
}
export function calibrate(stage: Stage, readings: Observation[]): Record<string, number> {
  const unknown = stage.bodies.filter((b) => b.hiddenGravity),
    n = unknown.length;
  if (!n) return {};
  const matrix = Array.from({ length: n }, () => Array(n + 1).fill(0) as number[]);
  for (const r of readings.filter((r) => r.kind === 'gravity')) {
    const known = gravity(
        { ...stage, bodies: stage.bodies.map((b) => ({ ...b, mu: b.hiddenGravity ? 0 : b.mu })) },
        r.position,
        r.time,
      ),
      residual = sub(r.vector, known);
    const basis = unknown.map((b) => {
      const d = sub(bodyPosition(stage, b, r.time), r.position);
      return scale(d, 1 / length(d) ** 3);
    });
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) matrix[i][j] += dot(basis[i], basis[j]);
      matrix[i][n] += dot(basis[i], residual);
    }
  }
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let row = col + 1; row < n; row++)
      if (Math.abs(matrix[row][col]) > Math.abs(matrix[pivot][col])) pivot = row;
    if (Math.abs(matrix[pivot][col]) < 1e-9) return {};
    [matrix[col], matrix[pivot]] = [matrix[pivot], matrix[col]];
    const divisor = matrix[col][col];
    for (let j = col; j <= n; j++) matrix[col][j] /= divisor;
    for (let row = 0; row < n; row++)
      if (row !== col) {
        const factor = matrix[row][col];
        for (let j = col; j <= n; j++) matrix[row][j] -= factor * matrix[col][j];
      }
  }
  return Object.fromEntries(
    unknown.flatMap((b, i) =>
      matrix[i][n] > 0 && Number.isFinite(matrix[i][n]) ? [[b.id, matrix[i][n]]] : [],
    ),
  );
}
