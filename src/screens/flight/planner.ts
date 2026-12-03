import { addNudges } from './nudge';
import { launchWindowTime } from '../../world/launch-window';
import { nameOf } from '../../world/blackbox';
import {
  planningTimeLimit,
  canAddCommand,
  commandUsage,
  launchCutoffTime,
  launchFraction,
} from '../../world/program';
import { escape } from '../../app/core';
import { surfaceLaunch } from '../../world/launch';
import { heading, plannedSeparationPart } from '../../world/program';
import { attitudeRate } from '../../world/rocket';
import { length, scale } from '../../physics/vector';
import { bodyPosition } from '../../world/celestial';
import type { Stage, RoutePlan } from '../../world/types';
import type { ProgramEvent } from '../../world/program';
import type { TimelineState } from './timeline';
import { actorDiagram, directionDial, dialRotation, dialAngle } from './engine-bench';
import {
  apsisNames,
  triggerReading,
  type Apsis,
  type Heading,
  type HeadingFrame,
} from '../../world/heading';
import { burnEstimate } from './burn-panel';
import { addDials, dial } from './dial';
import { chainTime, detachChain, setLaunchEnd, settleChains } from '../../world/chain';
import { plannedChanges } from '../../world/plan-preview';
import { atLaunchEnd, shiftReservations } from '../../stages/unchain';
import { noseRelative } from '../../stages/nose-relative';
import { EVENT_NAMES, triggerFor, type FlightEvent } from '../../world/flight-events';

/** Button words, short enough for a three-across choice group (full names in the diagram). */
/** When a reservation acts, in words a player would say. */
/** The base direction's name drawn on a direction dial. */
const FRAME_REF: Record<HeadingFrame, string> = {
  prograde: '진행',
  retrograde: '진행 반대',
  outward: '바깥',
  inward: '안쪽',
  match: '',
};
const FRAME_LONG: Record<HeadingFrame | 'map' | 'self', string> = {
  self: '지금 방향에서',
  prograde: '진행 방향',
  retrograde: '진행 반대',
  outward: '바깥쪽',
  inward: '안쪽',
  match: '목표와 속도 맞추기',
  map: '지도 위 고정 방향',
};
const frameShort: Record<HeadingFrame | 'map' | 'self', string> = {
  self: '지금',
  prograde: '진행',
  retrograde: '역진행',
  outward: '바깥',
  inward: '안쪽',
  match: '맞추기',
  map: '지도',
};
const round2 = (n: number) => Math.round(n * 100) / 100,
  round3 = (n: number) => Math.round(n * 1000) / 1000;

type Tool = 'burn' | 'ignite' | 'stop' | 'turn' | 'separate' | 'push' | 'deploy';
const names: Record<Tool, string> = {
  burn: '연소',
  ignite: '엔진 출력',
  stop: '엔진 끄기',
  turn: '방향 회전',
  separate: '단 분리',
  push: '수정 추진',
  deploy: '탑재체 분리',
};
/** Pointer editing owns time placement; neither physics nor result evaluation is consulted. */
export function timelinePlanner(
  root: HTMLElement,
  stage: Stage,
  get: () => TimelineState,
  changed: () => void,
  update: () => void,
  icon: (k: ProgramEvent['kind']) => string,
  signal: AbortSignal,
  span: () => number,
  selectedTime: () => number,
  selectTime: (time: number) => void,
  action?: (id: string) => void,
  aim?: (id: string, plan: RoutePlan) => string,
  /** Where the visible window of the timeline starts (it pans across the mission). */
  start: () => number = () => 0,
) {
  const track = root.querySelector<HTMLElement>('#timeline-track')!;
  const palette = root.querySelector<HTMLElement>('#timeline-palette')!;
  const popup = root.querySelector<HTMLElement>('#command-popover')!;
  // The card is an opened panel, not part of the console: it lives at the app's top level so
  // it layers with the other opened panels above every base panel (src/ui/layer-order.ts).
  (popup.closest<HTMLElement>('#app') ?? document.body).append(popup);
  // The card's lead: a console cable from the card down to the chip it edits, so which
  // reservation the card belongs to reads at a glance.
  const lead = document.createElement('div');
  lead.className = 'card-lead';
  lead.hidden = true;
  lead.setAttribute('aria-hidden', 'true');
  popup.after(lead);
  new MutationObserver(() => {
    if (popup.hidden) lead.hidden = true;
    else requestAnimationFrame(() => position());
  }).observe(popup, { attributes: true, attributeFilter: ['hidden'] });
  const ghost = root.querySelector<HTMLElement>('#timeline-drop')!;
  let selected = '',
    suppressClick = false;
  let drag:
    | {
        kind: 'move' | 'tool' | 'scrub';
        id: string;
        tool?: Tool;
        x: number;
        y: number;
        original: number;
        /** The item as it was, to put back if the drag is cancelled. */
        snapshot?: string;
        /** Shift held: the chip moves a tenth as far as the pointer, from here. */
        fine?: { x: number; time: number };
        /** Where on the chip it was taken, in seconds from the time the chip is drawn at. */
        grab?: number;
        moved: boolean;
        pointer: number;
        capture: HTMLElement;
      }
    | undefined;
  const editable = () => get().phase === 'plan';
  // Every edit refreshes the chains: a hand-moved chained item keeps its place by
  // changing its delay, and items that follow others move with them.
  let movedId: string | undefined;
  const notify = changed;
  changed = () => {
    const p = get().plan;
    // Chains that follow the launch are drawn from when its burn should end.
    const first = stage.rocket?.parts[0];
    // A held launch starts at its window; a rocket's burn then runs on from there.
    setLaunchEnd(
      (launchWindowTime(stage, p) ?? 0) +
        (first
          ? Math.min(
              launchCutoffTime(stage, p),
              (first.fuelMass * first.exhaustSpeed) /
                (first.thrust * Math.max(0.01, launchFraction(stage, p))),
            )
          : 0),
    );
    settleChains(p, movedId);
    movedId = undefined;
    notify();
  };
  const degrees = (v: { x: number; y: number }) => {
    const a = Math.atan2(v.y, v.x) - (stage.launchAngle ?? 0);
    return Math.round((Math.atan2(Math.sin(a), Math.cos(a)) * 180) / Math.PI);
  };
  const command = (id: string) => get().plan.engineCommands?.find((c) => c.id === id);
  /** The engine's last ignition placed before a cut (a speed cut reads its target from it). */
  const lastIgnition = (p: RoutePlan, c: NonNullable<RoutePlan['engineCommands']>[number]) =>
    (p.engineCommands ?? [])
      .filter(
        (v) =>
          v.id !== c.id && v.actorId === c.actorId && v.time <= c.time && (v.throttle ?? 0) > 0,
      )
      .sort((a, b) => a.time - b.time)
      .at(-1);
  const push = (id: string) => get().plan.impulses.find((c) => c.id === id);
  /** Whatever carries a reservation's trigger: its burn, the push, or a separation itself. */
  type TriggerHost = {
    at?: Apsis;
    ref?: string;
    delay?: number;
    altitude?: number;
    atAngle?: number;
    phaseTarget?: string;
    body?: string;
  };
  const hostFor = (id: string): TriggerHost | undefined => {
    const c = command(id);
    if (c?.burn) return c.burn;
    if (c) return c as TriggerHost;
    return push(id);
  };
  const timeAt = (x: number) =>
    Math.min(
      start() + span(),
      Math.max(
        start(),
        Math.round(
          (start() +
            ((x - track.getBoundingClientRect().left) / track.getBoundingClientRect().width) *
              span()) *
            100,
        ) / 100,
      ),
    );
  const inside = (x: number, y: number) => {
    const r = track.getBoundingClientRect();
    return x >= r.left && x <= r.right && y >= r.top - 12 && y <= r.bottom + 12;
  };
  function hideGhost() {
    ghost.hidden = true;
    root.dispatchEvent(new CustomEvent('plan-hover', { detail: undefined, bubbles: true }));
  }
  function showGhost(time: number, kind?: Tool) {
    ghost.hidden = false;
    ghost.style.left = ((time - start()) / span()) * 100 + '%';
    ghost.innerHTML = (kind ? icon(kind) : '') + '<span>' + time.toFixed(2) + '초</span>';
    // The map shows where the craft was at that time in the last flight.
    root.dispatchEvent(new CustomEvent('plan-hover', { detail: time, bubbles: true }));
  }
  /** The moments the open card offers to match. */
  let offered: FlightEvent[] = [];
  /**
   * Flight moments close to where a reservation sits (the last flight's, up to where this
   * plan still repeats it): what the card offers to match it to. Nearest first, one per kind.
   */
  function nearbyMoments(time: number): FlightEvent[] {
    const all = get().flightEvents ?? [],
      known = get().known ?? Infinity,
      window = Math.max(1.5, span() * 0.06);
    const seen = new Set<string>();
    return all
      .filter((m) => Math.abs(m.time - time) <= window && (m.estimate || m.time <= known + 1e-9))
      .sort((a, b) => Math.abs(a.time - time) - Math.abs(b.time - time))
      .filter((m) => {
        const k = m.kind + (m.target ?? '');
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      })
      .slice(0, 2);
  }
  /**
   * Put a reservation on a flight moment (it then acts at that kind of moment, wherever
   * the flight brings it), or, with no moment, at a clock time. A cut that is a burn
   * length stays a length.
   */
  function placeOn(id: string, moment: FlightEvent | undefined, time: number) {
    const p = get().plan,
      c = command(id),
      m = push(id);
    const host = (c?.burn ?? c ?? m) as
      | {
          at?: Apsis;
          ref?: string;
          delay?: number;
          altitude?: number;
          atAngle?: number;
          phaseTarget?: string;
          body?: string;
        }
      | undefined;
    if (!host) return;
    const keep = { altitude: host.altitude };
    host.at =
      host.ref =
      host.delay =
      host.altitude =
      host.atAngle =
      host.phaseTarget =
      host.body =
        undefined;
    if (!moment) {
      (c ?? m)!.time = time;
      return;
    }
    // Chips act on their own (user, 2026-12-03), so a moment waits from midway since the
    // previous moment of its kind in the last flight: "this apoapsis", whatever is ahead.
    const all = get().flightEvents ?? [];
    (c ?? m)!.time = moment.time;
    const arm = undefined;
    const t = triggerFor(
      moment,
      all,
      {
        altitude:
          (moment.kind === 'near' || moment.kind === 'low') && keep.altitude !== undefined
            ? keep.altitude
            : undefined,
      },
      arm,
    );
    const { time: armAt, ...moment_ } = t;
    Object.assign(host, moment_);
    (c ?? m)!.time = armAt;
  }
  function add(kind: Tool, time: number) {
    if (!editable() || !canAddCommand(stage, get().plan, kind)) return;
    const p = get().plan,
      id = crypto.randomUUID();
    if (kind === 'push') {
      // A push acts along the nose by default (2026-11-23, user); turning it is a choice.
      // |vector| keeps the size for budgets.
      const size = Math.max(0.01, round2(stage.rules.maneuverBudget * 0.25));
      p.impulses.push({
        id,
        time,
        vector: scale(heading(stage, 0), size),
        rotate: 0,
        magnitude: size,
      });
    } else if (kind === 'burn')
      (p.engineCommands ??= []).push({
        id,
        time,
        actorId: 'craft',
        burn: { dv: 0.1, heading: { frame: 'prograde', angle: 0 } },
      });
    else
      (p.engineCommands ??= []).push({
        id,
        time,
        actorId: 'craft',
        ...(kind === 'deploy'
          ? {
              releasePayload: stage.rocket!.payloads!.find(
                (payload) => !(p.engineCommands ?? []).some((c) => c.releasePayload === payload.id),
              )!.id,
            }
          : kind === 'separate'
            ? { separate: true }
            : kind === 'turn'
              ? // A new turn turns from where the nose points now; other frames are one
                // choice away.
                { rotate: 0 }
              : { throttle: kind === 'stop' ? 0 : 1 }),
      });
    // A new reservation acts at the time it is placed. Nothing ties it to another: not even
    // a cut to its ignition (user, 2026-12-02).
    selected = id;
    action?.('reserve');
    changed();
    update();
    open(id);
  }
  function rotationInfo(id: string) {
    const p = get().plan,
      c = command(id);
    if (!c?.direction && c?.rotate === undefined) return '';
    const ordered = [...(p.engineCommands ?? [])].sort((a, b) => a.time - b.time);
    let previous = p.launch,
      index = 0;
    for (const other of ordered) {
      if (other.id === id) break;
      if (other.actorId === c.actorId && other.direction) previous = other.direction;
      if (other.actorId === 'craft' && other.separate) index++;
    }
    if (c.actorId !== 'craft')
      index = stage.rocket?.parts.findIndex((part) => part.id === c.actorId) ?? 0;
    const angle = c.direction
      ? Math.abs(
          Math.atan2(
            previous.x * c.direction.y - previous.y * c.direction.x,
            previous.x * c.direction.x + previous.y * c.direction.y,
          ),
        )
      : (Math.abs(c.rotate!) * Math.PI) / 180;
    const rate = attitudeRate(stage, index);
    // Nothing to turn: no line about how long it takes.
    if (angle < 1e-6) return '';
    return (
      '<small class="rotation-spec">' +
      (c.direction ? '목표 방향까지 회전 · ' : '다 돌기까지 ') +
      (rate > 0 ? (angle / rate).toFixed(1) + '초 내외' : '—') +
      '</small>'
    );
  }
  /**
   * Where the nose points on the map after this turn (plan v2, 2026-12-03: "a turn is from
   * where the nose points, and the nose then stays put" was a rule players had to guess).
   * The craft starts facing straight up from the body it stands on; each earlier turn of the
   * craft adds its angle. A fact of the plan, not a path: nothing is flown to draw it.
   */
  function mapCompass(id: string) {
    const p = get().plan;
    const own = (p.engineCommands ?? [])
      .map((x, i) => ({ id: x.id, time: x.time, rotate: x.rotate, actor: x.actorId, i }))
      .filter((x) => x.rotate !== undefined && x.actor === 'craft');
    const pushes = p.impulses.map((m, i) => ({
      id: m.id,
      time: m.time,
      rotate: m.rotate,
      actor: 'craft',
      i: 1000 + i,
    }));
    const order = [...own, ...pushes.filter((m) => m.rotate !== undefined)].sort(
      (a, b) => a.time - b.time || a.i - b.i,
    );
    const at = order.findIndex((x) => x.id === id);
    if (at < 0) return '';
    const body = stage.bodies
      .filter((b) => b.mu > 0 && b.kind !== 'barycenter')
      .map((b) => ({ b, at: bodyPosition(stage, b, 0) }))
      .sort(
        (u, v) =>
          length({ x: stage.spawn.position.x - u.at.x, y: stage.spawn.position.y - u.at.y }) -
          u.b.radius -
          (length({ x: stage.spawn.position.x - v.at.x, y: stage.spawn.position.y - v.at.y }) -
            v.b.radius),
      )[0];
    if (!body) return '';
    const up = Math.atan2(stage.spawn.position.y - body.at.y, stage.spawn.position.x - body.at.x);
    const deg =
      (up * 180) / Math.PI + order.slice(0, at + 1).reduce((sum, x) => sum + (x.rotate ?? 0), 0);
    // Screen y grows down; map angles turn counter-clockwise from +x.
    return `<figure class="map-compass" aria-label="지도에서 기수 방향 ${Math.round(((deg % 360) + 360) % 360)}°"><svg viewBox="-24 -24 48 48" aria-hidden="true"><circle r="21"/><path d="M0 -21V-16M21 0H16M0 21V16M-21 0H-16"/><g transform="rotate(${(90 - deg).toFixed(1)})"><path class="nose" d="M0 -17L5 -6H-5Z"/><path class="tail" d="M0 -6V14"/></g></svg><figcaption>지도에서</figcaption></figure>`;
  }
  // While a slider, dial or fine-step button in the card is held, the card stays exactly
  // where it is (top-anchored, so text that grows below cannot push the control away from
  // the pointer); it settles to its chip again on release.
  let holding = false;
  function hold(on: boolean) {
    if (holding === on) return;
    holding = on;
    if (on) {
      const r = popup.getBoundingClientRect();
      popup.style.top = r.top + 'px';
      popup.style.bottom = 'auto';
    } else {
      popup.style.top = '';
      position();
    }
  }
  function position() {
    if (popup.hidden) return;
    const r = track.getBoundingClientRect(),
      width = popup.offsetWidth;
    if (holding) return placeLead();

    const t = selected === 'launch' ? 0 : ((command(selected) ?? push(selected))?.time ?? 0);
    const left = Math.max(
      12,
      Math.min(
        window.innerWidth - width - 12,
        r.left + (r.width * (t - start())) / span() - width / 2,
      ),
    );
    // A chain re-timing nudges its chip by a pixel; the card does not shiver with it.
    if (Math.abs(left - (parseFloat(popup.style.left) || -99)) >= 3) popup.style.left = left + 'px';
    popup.style.bottom = Math.max(12, window.innerHeight - r.top + 12) + 'px';
    popup.style.maxHeight = Math.max(100, r.top - 24) + 'px';
    // Readouts in the card change their line count as values change; the card keeps the
    // tallest height it has had for this item, so it never shrinks and jumps under the pointer.
    if (popup.dataset.tallFor !== selected) {
      popup.dataset.tallFor = selected;
      popup.style.minHeight = '';
    }
    const tall = Math.min(
      Math.max(100, r.top - 24),
      Math.max(popup.offsetHeight, parseFloat(popup.style.minHeight) || 0),
    );
    popup.style.minHeight = tall + 'px';
    placeLead();
  }
  function placeLead() {
    const chip = track.querySelector<HTMLElement>(
      `.timeline-event[data-event="${CSS.escape(selected)}"]`,
    );
    const card = popup.getBoundingClientRect();
    if (!chip) {
      lead.hidden = true;
      return;
    }
    const c = chip.getBoundingClientRect();
    // Straight down from the card's lower edge to the chip's top, at the chip's centre
    // (kept within the card's width so the cable always leaves the card itself).
    const x = Math.max(card.left + 18, Math.min(card.right - 18, c.left + c.width / 2));
    lead.hidden = false;
    lead.style.left = x - 3 + 'px';
    lead.style.top = card.bottom + 'px';
    lead.style.height = Math.max(0, c.top - card.bottom + 4) + 'px';
    lead.style.setProperty('--bend', c.left + c.width / 2 - x + 'px');
  }
  function range(
    label: string,
    key: string,
    value: number,
    min: number,
    max: number,
    suffix: string,
    step = 1,
  ) {
    return (
      '<label>' +
      label +
      '<output>' +
      value.toFixed(step < 1 ? 2 : 0) +
      suffix +
      '</output><input type="range" data-edit="' +
      key +
      '" min="' +
      min +
      '" max="' +
      max +
      '" step="' +
      (suffix === '%' ? 0.1 : suffix === '°' ? 0.5 : step) +
      // One fine step for "−"/"+" (hold to repeat): 0.2% of a share, 0.5° of an angle,
      // 0.01 u of a height. A person can set these by hand; nothing is typed.
      '" data-nudge="' +
      (suffix === '%' ? 0.2 : suffix === '°' ? 0.5 : suffix.includes('u') ? 0.01 : step) +
      '" value="' +
      value +
      '" aria-label="' +
      label +
      '"><span class="range-ends">' +
      (step < 1 ? min.toFixed(2) : min) +
      suffix +
      '<span>' +
      (step < 1 ? (Math.floor(max * 100) / 100).toFixed(2) : max) +
      suffix +
      '</span></span></label>'
    );
  }
  /**
   * The wait after the reservation it follows, typed or dragged. A cut after its 출력 is
   * the burn's length (its size), so it is typed to 0.001 s like a Δv was.
   */

  function open(id: string) {
    popup.dataset.id = id;
    selected = id;
    const p = get().plan,
      c = command(id),
      impulse = push(id);
    if (id !== 'launch' && !c && !impulse) {
      popup.hidden = true;
      return;
    }
    const kind: Tool = c?.releasePayload
      ? 'deploy'
      : c?.burn
        ? 'burn'
        : c?.separate
          ? 'separate'
          : c?.throttle !== undefined
            ? c.throttle
              ? 'ignite'
              : 'stop'
            : c
              ? 'turn'
              : 'push';
    let fields = '';
    const droppedBefore = c
      ? (get().plan.engineCommands ?? []).filter(
          (other) =>
            other.separate &&
            other.actorId === 'craft' &&
            other.time <= c.time + 1e-9 &&
            other.id !== c.id,
        ).length
      : 0;
    const actorChoice = !!c && (droppedBefore > 0 || c.actorId !== 'craft');
    if (id === 'launch')
      fields =
        stage.rules.launchLimit <= 0
          ? '<p class="muted">현재 상태에서 비행을 시작합니다.</p>' + launchWindowFields(p)
          : (stage.rocket
              ? range('첫 출력', 'launch-power', launchFraction(stage, p) * 100, 0, 100, '%')
              : // A cold-gas launch is an instant push the calculator shows exactly: aim it finely.
                `<label class="dv-field">발사 세기<output>${(launchFraction(stage, p) * 100).toFixed(1)}%</output>` +
                `<input type="range" data-edit="launch-power" min="0" max="100" step="0.1" value="${launchFraction(stage, p) * 100}" data-nudge="0.2" aria-label="발사 세기 조절"><span class="range-ends">0%<span>100%</span></span></label>`) +
            (stage.rocket ? launchDvField(p) : '') +
            (stage.rocket
              ? ''
              : range('발사 방향', 'launch-angle', degrees(p.launch), -180, 180, '°')) +
            launchWindowFields(p);
    else {
      const host = hostFor(id);
      const at = host?.at;
      const armed = !!at && at !== 'after';
      // Each reservation stands on its own: a placed time, or the first orbital event after it.
      const limit = Number.isFinite(planningTimeLimit(stage)) ? planningTimeLimit(stage) : 600;
      // The time is set on the timeline only (drag the chip): the card just says it.
      const placedAt = (c ?? impulse)!.time;
      const timeInput = `<p class="when-time" data-time-readout="${placedAt}">${armed ? '이 시각 이후 첫 사건' : '실행 시각'} <b>${placedAt.toFixed(2)}초</b></p>`;
      void limit;
      // When it acts: where it sits on the timeline, or the flight moment it was dropped
      // on. There is no menu of conditions: a moment is chosen by putting the chip on it.
      const launchEnd = !!host && atLaunchEnd(host);
      const relative = c?.burn?.heading ?? c?.heading ?? impulse?.heading;
      const trigger = host as
        | {
            at?: Apsis;
            altitude?: number;
            atAngle?: number;
            phaseTarget?: string;
            body?: string;
          }
        | undefined;
      const attached = !!trigger?.at;
      const momentName = (): string => {
        if (launchEnd) return EVENT_NAMES['launch-end'];
        const target = matchTargets().find((t) => t.id === trigger?.phaseTarget)?.name ?? '목표';
        const body = stage.bodies.find((b) => b.id === trigger?.body)?.name;
        switch (trigger?.at) {
          case 'apoapsis':
            return (body ? body + ' ' : '') + EVENT_NAMES.apoapsis;
          case 'periapsis':
            return (body ? body + ' ' : '') + EVENT_NAMES.periapsis;
          case 'near':
            return `${target}에 ${(trigger?.altitude ?? 0).toFixed(2)} u까지 다가갈 때`;
          case 'altitude':
            return `${body ?? '천체'} 위 ${(trigger?.altitude ?? 0).toFixed(2)} u까지 내려올 때`;
          case 'angle':
            return '위치각';
          case 'phase':
            return target + '와의 각도';
          default:
            return '';
        }
      };
      const speedCut = !!c && c.throttle === 0 && trigger?.at === 'speed';
      const orbitCut =
        !!c && c.throttle === 0 && (trigger?.at === 'apo-height' || trigger?.at === 'peri-height');
      const timeCut = !!c && c.throttle === 0 && !trigger?.at;
      if (timeCut || speedCut || orbitCut) {
        // A cut acts at its placed time, when the speed reaches a value, or when the orbit
        // reaches a height (MECO on target orbit), all set by hand. It is not tied to its
        // ignition (user, 2026-12-02): moving the ignition leaves the cut where it is.
        const mode =
          '<div class="cut-mode" role="group" aria-label="끄는 기준">' +
          `<button type="button" data-cut="time" aria-pressed="${timeCut}">시각</button>` +
          `<button type="button" data-cut="speed" aria-pressed="${speedCut}">속력</button>` +
          `<button type="button" data-cut="orbit" aria-pressed="${orbitCut}">궤도 높이</button></div>`;
        if (timeCut) fields = mode + timeInput;
        else if (orbitCut) {
          const far = trigger!.at === 'apo-height';
          const v = trigger!.altitude ?? 0,
            top = Math.max(4, Math.ceil(v * 1.6));
          const body = stage.bodies.find((b) => b.id === trigger!.body);
          fields =
            mode +
            '<div class="cut-mode" role="group" aria-label="궤도의 어느 끝">' +
            `<button type="button" data-cut="apo" aria-pressed="${far}">먼 끝(원지점)</button>` +
            `<button type="button" data-cut="peri" aria-pressed="${!far}">가까운 끝(근지점)</button></div>` +
            `<label class="dv-field">${escape(body?.name ?? '천체')} 위 ${far ? '먼 끝' : '가까운 끝'} 높이가 이 값이 되면 끄기<output>${orbitText(v, body?.radius)}</output>` +
            `<input type="range" data-edit="cut-height" data-radius="${body?.radius ?? 0}" min="0" max="${top}" step="0.01" data-nudge="0.01" value="${v}" aria-label="끌 궤도 높이"><span class="range-ends">0<span>${top} u</span></span></label>`;
        } else {
          const v = trigger!.altitude ?? 0,
            top = Math.max(0.5, Math.ceil(v * 2 * 10) / 10);
          const about = trigger!.phaseTarget
            ? (matchTargets().find((t) => t.id === trigger!.phaseTarget)?.name ?? '목표') + ' 대비'
            : (stage.bodies.find((b) => b.id === trigger!.body)?.name ?? '천체') + ' 기준';
          fields =
            mode +
            `<label class="dv-field">${escape(about)} 속력이 이 값이 되면 끄기<output>${v.toFixed(3)} u/s</output>` +
            `<input type="range" data-edit="cut-speed" min="0" max="${top}" step="0.001" data-nudge="0.002" value="${v}" aria-label="끌 속력"><span class="range-ends">0<span>${top} u/s</span></span></label>`;
        }
      } else if (attached) {
        fields =
          `<div class="when-row"><span class="when-pin" aria-hidden="true"></span><b>${escape(momentName())}${trigger!.at === 'near' || trigger!.at === 'altitude' ? '' : '에 맞춤'}</b><button type="button" data-detach>시각에 고정</button></div>` +
          '<p class="when-note">칩의 시각 이후 처음 오는 그 순간에 실행됩니다.</p>';
        if (trigger!.at === 'near')
          fields += range(
            '이 거리 안에 들면',
            'trigger-height',
            trigger!.altitude ?? 0.3,
            0.01,
            2,
            ' u',
            0.01,
          );
        if (trigger!.at === 'altitude')
          fields += range(
            '내려오며 지날 높이',
            'trigger-height',
            trigger!.altitude ?? 0.3,
            0,
            3,
            ' u',
            0.01,
          );
        if (trigger!.at === 'angle' || trigger!.at === 'phase')
          fields +=
            dial(
              'trigger-angle',
              trigger!.atAngle ?? 0,
              { base: 'right', kind: trigger!.at === 'angle' ? 'orbit' : 'phase' },
              trigger!.at === 'angle' ? '지날 위치각' : '목표가 앞선 각도',
            ) +
            range(
              trigger!.at === 'angle' ? '지날 위치각' : '목표가 앞선 각도',
              'trigger-angle',
              trigger!.atAngle ?? 0,
              -180,
              180,
              '°',
              1,
            );
      } else {
        fields = timeInput;
        // Close to a moment of the last flight: offer to match it (an explicit choice).
        offered = nearbyMoments((c ?? impulse)!.time).filter(
          // A separation is matched only to the launch burn's end (burn-out staging).
          (m) => !(c?.separate || c?.releasePayload) || m.kind === 'launch-end',
        );
        if (offered.length)
          fields +=
            '<div class="match-row"><span>순간에 맞추기</span>' +
            offered
              .map(
                (m, i) =>
                  `<button type="button" data-match="${i}">${escape(m.label)} · ${m.time.toFixed(1)}초</button>`,
              )
              .join('') +
            '</div>';
      }
      // A turn or a push is set only from where the nose points then (user, 2026-12-02).
      // A plan saved with an older kind of direction keeps it until it is switched over.
      if (!c?.burn && (impulse || kind === 'turn') && (c ?? impulse)!.rotate === undefined)
        fields +=
          '<div class="match-row legacy-aim"><span>예전 방식 방향: ' +
          escape(relative ? FRAME_LONG[relative.frame] : FRAME_LONG.map) +
          '</span><button type="button" data-frame="self">지금 기수 기준으로 바꾸기</button></div>';
      // Relative to the nose: how far from where it points now (0° = the current facing).
      const fromNose = c?.rotate ?? impulse?.rotate;
      if (fromNose !== undefined)
        fields +=
          dial('rotate', fromNose, { base: 'up', ref: '지금 기수' }, '지금 방향에서 회전') +
          mapCompass(id) +
          `<label class="dv-field dial-linked">${impulse ? '기수에서 돌린 각' : '회전'}<output>${tiltText(fromNose)}</output><input type="range" data-edit="rotate" min="-180" max="180" step="0.5" data-nudge="0.5" value="${fromNose}" aria-label="지금 방향에서 회전"><span class="range-ends">시계 180°<span>반시계 180°</span></span></label>`;
      if (relative?.frame === 'match')
        fields +=
          '<label>맞출 대상 <select data-edit="match-target" aria-label="상대속도를 맞출 대상">' +
          matchTargets()
            .map(
              (t) =>
                `<option value="${escape(t.id)}"${t.id === relative.targetId ? ' selected' : ''}>${escape(t.name)}</option>`,
            )
            .join('') +
          '</select></label>';
      // The direction is pointed at on a dial: the chosen frame's direction is "up", the
      // arrow is where the craft will face. The slider stays for keys; −/+ for fine steps.
      if (relative && relative.frame !== 'match')
        fields += dial(
          'tilt',
          relative.angle,
          { base: 'up', ref: FRAME_REF[relative.frame] },
          '방향 기울기',
        );
      if (relative)
        fields += `<label class="dv-field${relative.frame !== 'match' ? ' dial-linked' : ''}">기울기<output>${tiltText(relative.angle)}</output><input type="range" data-edit="tilt" min="-180" max="180" step="0.5" data-nudge="0.5" value="${relative.angle}" aria-label="기울기"><span class="range-ends">시계 180°<span>반시계 180°</span></span></label>`;
      if (c?.burn) {
        const estimate = burnEstimate(stage, p, c.id);
        fields += dvField('연소 크기', 'dv', c.burn.dv, Math.max(0.01, estimate.stageDv));
        fields += '<div id="burn-estimate">' + estimate.html + '</div>';
      }
      if (c?.throttle !== undefined && c.throttle > 0)
        fields += range('엔진 출력', 'output', c.throttle * 100, 1, 100, '%');
      if (c?.direction || (impulse && !impulse.heading))
        fields += range(
          '목표 방향',
          'angle',
          degrees(c?.direction ?? impulse!.vector),
          -180,
          180,
          '°',
        );
      if (impulse)
        fields += dvField(
          '속력 변화',
          'push',
          impulse.magnitude ?? length(impulse.vector),
          stage.rules.maneuverBudget,
        );
      // Steering a dropped stage only makes sense once a stage has been dropped by this
      // command's time: before that the choice is "본체" alone, so it is not shown.
      if (
        c &&
        actorChoice &&
        !c.separate &&
        !c.releasePayload &&
        (stage.rocket?.parts.length ?? 0) > 1
      )
        fields +=
          '<label>조작할 기체 <select data-edit="actor"><option value="craft">본체</option>' +
          // Only stages already dropped by this command's time can be steered on their own.
          (stage.rocket?.parts ?? [])
            .filter(
              (part, i) =>
                i <
                  (get().plan.engineCommands ?? []).filter(
                    (other) => other.separate && other.time <= c.time + 1e-9,
                  ).length || c.actorId === part.id,
            )
            .map(
              (part) =>
                '<option value="' +
                part.id +
                '"' +
                (c.actorId === part.id ? ' selected' : '') +
                '>' +
                escape(part.name) +
                '</option>',
            )
            .join('') +
          '</select></label>';
      if (c?.separate)
        fields += '<p>아래 단을 분리합니다. 다음 단 엔진의 출력은 별도 조작으로 지정하세요.</p>';
      if (c?.throttle === 0) {
        // How much this cut lets the engine give: the rocket equation over the time since 출력.
        const pair = c.ref ? plannedChanges(p, stage).find((x) => x.id === c.ref) : undefined;
        void pair;
        fields += '<p>엔진 분사를 멈춥니다. 관성과 중력은 계속 작용합니다.</p>';
      }
      if (c?.direction || (kind === 'turn' && c?.rotate !== undefined))
        fields += '<div id="rotation-info">' + rotationInfo(id) + '</div>';
    }
    const discreteOnly = id !== 'launch' && kind === 'separate';
    if (c?.releasePayload)
      fields = `<label>분리할 위성<select data-edit="payload">${(stage.rocket?.payloads ?? []).map((payload) => `<option value="${payload.id}" ${payload.id === c.releasePayload ? 'selected' : ''}>${escape(payload.name)}</option>`).join('')}</select></label>`;
    if (discreteOnly) {
      // A separation keeps only its timing: its placed time, or the launch burn's end.
      if (!c?.separate) fields = '';
    } else {
      // The stage stack only when it says something: a stage dropped, or a dropped stage
      // steered. Before any separation every stage is lit, which tells nothing.
      if (c && actorChoice && !c.separate && (!c.burn || (stage.rocket?.parts.length ?? 0) > 1)) {
        const ordered = [...(p.engineCommands ?? [])].sort((a, b) => a.time - b.time);
        const at = ordered.findIndex((other) => other.id === c.id);
        fields += actorDiagram(
          stage,
          c.actorId,
          ordered.slice(0, at).filter((other) => other.actorId === 'craft' && other.separate)
            .length,
        );
      }
      if (c?.direction || (impulse && !impulse.heading) || (!stage.rocket && id === 'launch'))
        fields += directionDial(
          degrees(c?.direction ?? impulse?.vector ?? p.launch),
          stage.launchAngle ?? 0,
        );
    }
    popup.dataset.tallFor = '';
    popup.innerHTML =
      '<header><b>' +
      icon(id === 'launch' ? 'ignite' : kind) +
      (id === 'launch'
        ? (launchWindowTime(stage, p)?.toFixed(2) ?? '0') + '초 · 발사'
        : names[kind] +
          (c?.separate
            ? ' · ' + escape(plannedSeparationPart(stage, p, c.id)?.name ?? '탑재체')
            : '')) +
      '</b><button data-close aria-label="선택 조작 닫기">×</button></header><fieldset ' +
      (editable() ? '' : 'disabled') +
      '>' +
      fields +
      recordBox(id) +
      (aim && (c?.burn || impulse || (id === 'launch' && !stage.rocket))
        ? '<div id="aim-readout" aria-live="polite">' + aim(id, p) + '</div>'
        : '') +
      (id !== 'launch'
        ? '<div class="popover-actions">' +
          (!discreteOnly &&
          (p.engineCommands ?? []).filter((other) => other.time === (c ?? impulse)!.time).length > 1
            ? '<button data-first>먼저 실행</button>'
            : '') +
          '<button data-remove aria-label="선택 조작 삭제">삭제</button></div>'
        : '') +
      '</fieldset>';
    popup.hidden = false;
    position();
    sync();
  }
  popup.addEventListener(
    'input',
    (e) => {
      if (!editable()) return;
      const input = e.target as HTMLInputElement,
        key = input.dataset.edit;
      if (!key || key === 'actor') return;
      if (key === 'hold-target') {
        const h = get().plan.launchHold;
        const was = launchWindowTime(stage, get().plan) ?? 0;
        if (h) h.phaseTarget = input.value;
        shiftReservations(get().plan, (launchWindowTime(stage, get().plan) ?? 0) - was);
        action?.('edit');
        changed();
        update();
        return;
      }
      if (key === 'phase-target') {
        const t = hostFor(selected);
        if (t) t.phaseTarget = input.value;
        action?.('edit');
        changed();
        update();
        return;
      }
      if (key === 'match-target') {
        const h =
          command(selected)?.burn?.heading ?? command(selected)?.heading ?? push(selected)?.heading;
        if (h) h.targetId = input.value;
        action?.('edit');
        changed();
        update();
        return;
      }
      const value = Number(input.value);
      if (!Number.isFinite(value)) return;
      const p = get().plan,
        c = command(selected),
        impulse = push(selected);
      const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));
      if (key === 'launch-power')
        p.launch = scale(
          heading(stage, degrees(p.launch)),
          (stage.rules.launchLimit * clamp(value, 0, 100)) / 100,
        );
      if (key === 'launch-angle')
        p.launch = scale(heading(stage, clamp(value, -180, 180)), length(p.launch));
      if (key === 'time') (c ?? impulse)!.time = clamp(value, 0, planningTimeLimit(stage));
      if (key === 'output' && c) c.throttle = clamp(value, 1, 100) / 100;
      if (key === 'angle' && c) c.direction = heading(stage, clamp(value, -180, 180));
      if (key === 'angle' && impulse)
        impulse.vector = scale(heading(stage, clamp(value, -180, 180)), length(impulse.vector));
      if (key === 'push' && impulse) {
        const size = round3(clamp(value, 0, stage.rules.maneuverBudget));
        impulse.vector = scale(heading(stage, degrees(impulse.vector)), size);
        if (impulse.heading || impulse.rotate !== undefined) impulse.magnitude = size;
      }
      if (key === 'rotate' && c) c.rotate = Math.round(clamp(value, -180, 180) * 2) / 2;
      if (key === 'rotate' && impulse) impulse.rotate = Math.round(clamp(value, -180, 180) * 2) / 2;
      if (key === 'tilt') {
        const h = c?.burn?.heading ?? c?.heading ?? impulse?.heading;
        if (h) h.angle = Math.round(clamp(value, -180, 180) * 2) / 2;
      }
      if (key === 'dv' && c?.burn) c.burn.dv = Math.max(0.001, round3(value));
      if (key === 'launch-dv') p.launchDv = value > 0 ? round3(value) : undefined;
      if (key === 'trigger-delay') {
        const target = hostFor(selected);
        if (target) target.delay = Math.max(0, round3(value));
      }
      if (key === 'trigger-angle') {
        const target = hostFor(selected);
        if (target) target.atAngle = Math.round(clamp(value, -180, 180) * 2) / 2;
      }
      if (key === 'hold-angle' && p.launchHold) {
        // The flight moves with its launch: later reservations keep their time after lift-off.
        const was = launchWindowTime(stage, p) ?? 0;
        p.launchHold.atAngle = Math.round(clamp(value, -180, 180) * 2) / 2;
        shiftReservations(p, (launchWindowTime(stage, p) ?? 0) - was);
        const note = popup.querySelector('.chain-estimate');
        if (note) note.textContent = `≈ ${launchWindowTime(stage, p)?.toFixed(2) ?? '—'}초에 발사`;
      }
      if (key === 'time') movedId = selected;
      if (key === 'cut-height') {
        const target = hostFor(selected);
        if (target) target.altitude = Math.max(0, round2(value));
      }
      if (key === 'cut-speed') {
        const target = hostFor(selected);
        if (target) target.altitude = Math.max(0, Math.round(value * 1000) / 1000);
      }
      if (key === 'trigger-height') {
        const target = hostFor(selected);
        if (target) target.altitude = Math.max(target.at === 'near' ? 0.01 : 0, round2(value));
      }
      action?.(key === 'time' ? 'move' : 'edit');
      // The map compass follows the turn being set (and a moved turn's order).
      if ((key === 'rotate' || key === 'time') && selected) {
        const old = popup.querySelector('.map-compass');
        if (old) old.outerHTML = mapCompass(selected) || '';
      }
      // A typed value and its slider show the same number.
      popup.querySelectorAll<HTMLInputElement>(`[data-edit="${key}"]`).forEach((other) => {
        if (other !== input)
          other.value = other.type === 'number' ? value.toFixed(3) : String(value);
      });
      const output = input.closest('label')?.querySelector('output');
      const share = Number(input.dataset.share);
      if (output && key === 'launch-dv')
        output.textContent = value > 0 ? Math.round((value / share) * 100) + '%' : '끝까지';
      else if (output && share > 0) output.textContent = Math.round((value / share) * 100) + '%';
      else if (output && (key === 'tilt' || key === 'rotate')) output.textContent = tiltText(value);
      else if (output && key === 'cut-speed') output.textContent = value.toFixed(3) + ' u/s';
      else if (output && key === 'cut-height')
        output.textContent = orbitText(value, Number(input.dataset.radius) || undefined);
      else if (output && (key === 'time' || key === 'trigger-delay'))
        output.textContent = value.toFixed(key === 'time' ? 1 : 2) + '초';
      else if (output && key === 'launch-power') output.textContent = value.toFixed(1) + '%';
      else if (output)
        output.textContent =
          (['dv', 'push', 'trigger-height'].includes(key)
            ? Number(input.value).toFixed(2)
            : input.value) +
          (key.includes('angle') || key === 'tilt'
            ? '°'
            : ['output', 'launch-power'].includes(key)
              ? '%'
              : ['dv', 'push'].includes(key)
                ? ' u/s'
                : key === 'trigger-height'
                  ? ' u'
                  : '');
      const pointer = popup.querySelector('.dial-pointer');
      if (pointer && (key === 'angle' || key === 'launch-angle'))
        pointer.setAttribute(
          'transform',
          'rotate(' + dialRotation(value, stage.launchAngle ?? 0) + ' 90 90)',
        );
      // A slider sends far more input events than there are frames: the plan, its preview
      // and the card's readouts are recomputed once per frame, from the latest value.
      if (!editFrame)
        editFrame = requestAnimationFrame(() => {
          editFrame = 0;
          refreshCard();
        });
    },
    { signal },
  );
  let dialPointer: number | undefined;
  const aimDial = (e: PointerEvent) => {
    const svg = popup.querySelector<SVGSVGElement>('.direction-dial svg');
    const input = popup.querySelector<HTMLInputElement>(
      '[data-edit="angle"],[data-edit="launch-angle"]',
    );
    if (!svg || !input || !editable()) return;
    const r = svg.getBoundingClientRect();
    const angle = dialAngle(
      e.clientX - r.left - r.width / 2,
      e.clientY - r.top - r.height / 2,
      stage.launchAngle ?? 0,
    );
    input.value = String(Math.round(angle / 5) * 5);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  popup.addEventListener(
    'pointerdown',
    (e) => {
      if ((e.target as Element).closest('input[type="range"], .direction-dial, .dir-dial, .nudge'))
        hold(true);
    },
    { signal, capture: true },
  );
  let editFrame = 0;
  function refreshCard() {
    const p = get().plan,
      c = command(selected);
    const estimate = popup.querySelector('#burn-estimate');
    if (estimate && c?.burn) estimate.innerHTML = burnEstimate(stage, p, c.id).html;
    const aimBox = popup.querySelector('#aim-readout');
    if (aimBox && aim) aimBox.innerHTML = aim(selected, p);
    changed();
    update();
    const info = popup.querySelector('#rotation-info');
    if (info) info.innerHTML = rotationInfo(selected);
    position();
  }
  const release = () => {
    if (editFrame) {
      cancelAnimationFrame(editFrame);
      editFrame = 0;
      refreshCard();
    }
    hold(false);
  };
  window.addEventListener('pointerup', release, { signal });
  window.addEventListener('pointercancel', release, { signal });
  window.addEventListener('blur', release, { signal });
  popup.addEventListener(
    'pointerdown',
    (e) => {
      const svg = (e.target as Element).closest<SVGSVGElement>('.direction-dial svg');
      if (!svg || !editable() || e.button !== 0) return;
      dialPointer = e.pointerId;
      svg.setPointerCapture(e.pointerId);
      aimDial(e);
      e.preventDefault();
    },
    { signal },
  );
  popup.addEventListener(
    'pointermove',
    (e) => {
      if (dialPointer === e.pointerId) aimDial(e);
    },
    { signal },
  );
  popup.addEventListener(
    'pointerup',
    () => {
      dialPointer = undefined;
    },
    { signal },
  );
  popup.addEventListener(
    'pointercancel',
    () => {
      dialPointer = undefined;
    },
    { signal },
  );
  popup.addEventListener(
    'change',
    (e) => {
      const input = e.target as HTMLSelectElement;
      if (editable() && input.dataset.edit === 'payload') {
        const c = command(selected);
        if (c) c.releasePayload = input.value;
        changed();
        update();
        open(selected);
      }
      if (editable() && input.dataset.edit === 'actor') {
        const c = command(selected);
        if (c) c.actorId = input.value;
        changed();
        update();
        open(selected);
      }
    },
    { signal },
  );
  popup.addEventListener(
    'change',
    (e) => {
      const select = (e.target as HTMLElement).closest<HTMLSelectElement>('select[data-pick]');
      if (!select) return;
      // Same rules as the old choice buttons: hand the pick to the click path below.
      const b = document.createElement('button');
      b.type = 'button';
      b.hidden = true;
      b.dataset[select.dataset.pick!] = select.value;
      popup.append(b);
      b.click();
      b.remove();
    },
    { signal },
  );
  popup.addEventListener(
    'click',
    (e) => {
      const button = (e.target as HTMLElement).closest('button');
      if (!button) return;
      if (button.hasAttribute('data-close')) {
        popup.hidden = true;
        selected = '';
        return;
      }
      if (!editable()) return;
      const p = get().plan;
      if (button.dataset.segPick) {
        const select = popup.querySelector<HTMLSelectElement>(
          `select[data-pick="${button.dataset.segPick}"]`,
        );
        if (select && select.value !== button.dataset.value) {
          select.value = button.dataset.value ?? '';
          select.dispatchEvent(new Event('change', { bubbles: true }));
        }
        return;
      }
      if (button.dataset.cut && editable()) {
        const p = get().plan,
          c = command(selected);
        if (!c || c.throttle !== 0) return;
        if (button.dataset.cut === 'speed' && c.at !== 'speed') {
          // Start from what the last flight read at this cut (or after its ignition).
          const e = get().record?.box[c.id];
          const light = lastIgnition(p, c);
          const match = (p.engineCommands ?? []).find(
            (t) =>
              t.heading?.frame === 'match' &&
              t.heading.targetId &&
              light &&
              chainTime(p, t.id) <= chainTime(p, light.id) + 1e-6,
          );
          const target = match?.heading?.targetId;
          const at = chainTime(p, c.id);
          c.altitude = Math.round(((target ? e?.relSpeed : e?.speed) ?? 0.1) * 1000) / 1000;
          c.phaseTarget = target;
          c.body = target ? undefined : e?.body;
          c.at = 'speed';
          c.ref = c.delay = undefined;
          // Placed just after its ignition: the plan runs in order, so it waits for that one.
          c.time = Math.round(((light ? light.time + 0.01 : at) as number) * 100) / 100;
        } else if (button.dataset.cut === 'orbit' && !c.at?.endsWith('-height')) {
          // Start from the orbit the last flight had at this cut: watch its far side, the end
          // a burn moves (the near end is where the craft is, and barely changes).
          const e = get().record?.box[c.id];
          const light = lastIgnition(p, c);
          const at = chainTime(p, c.id);
          const body = e?.body ?? stage.bodies[0]?.id;
          const r =
            e?.velocity && (e.origin ?? e.position)
              ? triggerReading(
                  stage,
                  (e.origin ?? e.position)!,
                  e.velocity,
                  e.time,
                  undefined,
                  body,
                )
              : undefined;
          const h = e?.height ?? 0;
          const apo = Math.min(1e3, r?.apoHeight ?? 1e3),
            peri = r?.periHeight ?? 0;
          const far = Math.abs(apo - h) >= Math.abs(peri - h) && apo < 1e3;
          c.at = far ? 'apo-height' : 'peri-height';
          c.altitude = Math.max(0, Math.round((far ? apo : peri) * 100) / 100) || 1;
          c.body = body;
          c.phaseTarget = undefined;
          c.ref = c.delay = undefined;
          c.time = Math.round(((light ? light.time + 0.01 : at) as number) * 100) / 100;
        } else if (
          (button.dataset.cut === 'apo' || button.dataset.cut === 'peri') &&
          c.at?.endsWith('-height')
        ) {
          c.at = button.dataset.cut === 'apo' ? 'apo-height' : 'peri-height';
        } else if (
          button.dataset.cut === 'time' &&
          (c.at === 'speed' || c.at?.endsWith('-height'))
        ) {
          // Keep it where the last flight cut, now as a clock time.
          const t = get().estimates?.[c.id] ?? c.time;
          c.at = c.altitude = c.phaseTarget = c.body = c.ref = c.delay = undefined;
          c.time = Math.round(t * 100) / 100;
        }
        movedId = selected;
        action?.('edit');
        changed();
        update();
        open(selected);
        return;
      }
      if (button.dataset.match !== undefined && editable()) {
        const moment = offered[Number(button.dataset.match)];
        if (moment) {
          placeOn(selected, moment, moment.time);
          movedId = selected;
          action?.('edit');
          changed();
          update();
          open(selected);
        }
        return;
      }
      if (button.hasAttribute('data-detach') && editable()) {
        // Keep it where the last flight put it, now as a clock time.
        const at = get().estimates?.[selected] ?? (command(selected) ?? push(selected))?.time ?? 0;
        placeOn(selected, undefined, Math.round(at * 100) / 100);
        movedId = selected;
        action?.('edit');
        changed();
        update();
        open(selected);
        return;
      }
      const hold = button.dataset.hold;
      if (hold !== undefined) {
        const p = get().plan;
        const was = launchWindowTime(stage, p) ?? 0;
        p.launchHold = hold
          ? { at: 'phase', atAngle: p.launchHold?.atAngle ?? 0, phaseTarget: matchTargets()[0]?.id }
          : undefined;
        shiftReservations(p, (launchWindowTime(stage, p) ?? 0) - was);
        action?.('edit');
        changed();
        update();
        open(selected);
        return;
      }
      const at = button.dataset.at;
      if (at !== undefined) {
        const target = hostFor(selected);
        if (target && at === 'launch-end') {
          // The launch burn's end is an event of the flight, like an apsis.
          target.at = 'after';
          target.ref = 'launch';
          target.delay = 0;
          target.altitude = target.atAngle = target.phaseTarget = undefined;
        } else if (target) {
          target.at = (at || undefined) as Apsis | undefined;
          target.altitude =
            at === 'altitude' || at === 'near' ? (target.altitude ?? 0.3) : undefined;
          // Every condition waits from the reservation's own placed time; nothing follows another.
          target.ref = undefined;
          target.delay = undefined;
          if (at === 'angle' || at === 'phase') target.atAngle ??= 0;
          else target.atAngle = undefined;
          target.phaseTarget =
            at === 'phase' || at === 'near'
              ? (target.phaseTarget ?? matchTargets()[0]?.id)
              : undefined;
        }
        action?.('edit');
        changed();
        update();
        open(selected);
        return;
      }
      const framebody = button.dataset.framebody,
        atbody = button.dataset.atbody;
      if (framebody !== undefined || atbody !== undefined) {
        const c = command(selected),
          impulse = push(selected);
        if (framebody !== undefined) {
          const h = c?.burn?.heading ?? c?.heading ?? impulse?.heading;
          if (h) h.body = framebody || undefined;
        } else {
          const target = hostFor(selected);
          if (target) target.body = atbody || undefined;
        }
        action?.('edit');
        changed();
        update();
        open(selected);
        return;
      }
      const frame = button.dataset.frame;
      if (frame === 'self') {
        // An older direction becomes the angle the hull really turned through when it
        // acted (0° when it never did).
        const target = command(selected) ?? push(selected);
        const now = noseRelative(stage, get().plan, selected);
        const done = [...(now.engineCommands ?? []), ...now.impulses].find(
          (x) => x.id === selected,
        );
        if (target && done) {
          target.heading = undefined;
          if ('throttle' in target || 'actorId' in target)
            (target as { direction?: unknown }).direction = undefined;
          target.rotate = done.rotate;
          if ('magnitude' in done && done.magnitude !== undefined)
            (target as { magnitude?: number }).magnitude = done.magnitude;
        }
        action?.('edit');
        changed();
        update();
        open(selected);
        return;
      }
      if (frame) {
        const c = command(selected),
          impulse = push(selected);
        const targetId = frame === 'match' ? matchTargets()[0]?.id : undefined;
        if (c?.burn)
          c.burn.heading = {
            frame: frame as HeadingFrame,
            angle: 0,
            ...(targetId ? { targetId } : {}),
          };
        else if (c && (c.direction || c.heading || c.rotate !== undefined)) {
          // A turn: from where it points now, an orbit frame it holds, or a map direction.
          if (frame === 'self') {
            c.rotate = c.rotate ?? 0;
            c.direction = c.heading = undefined;
          } else if (frame === 'map') {
            c.direction = c.direction ?? { x: 0, y: 1 };
            c.heading = c.rotate = undefined;
          } else {
            c.rotate = undefined;
            c.heading = {
              frame: frame as HeadingFrame,
              angle: 0,
              ...(targetId ? { targetId } : {}),
            };
            c.direction = undefined;
          }
        } else if (impulse) {
          const size = impulse.magnitude ?? length(impulse.vector);
          if (frame === 'self') {
            impulse.rotate = impulse.rotate ?? 0;
            impulse.heading = undefined;
            impulse.magnitude = size;
          } else if (frame === 'map') {
            impulse.heading = impulse.rotate = undefined;
            impulse.magnitude = undefined;
          } else {
            impulse.rotate = undefined;
            impulse.heading = {
              frame: frame as HeadingFrame,
              angle: 0,
              ...(targetId ? { targetId } : {}),
            };
            impulse.magnitude = size;
          }
        }
        action?.('edit');
        changed();
        update();
        open(selected);
        return;
      }
      if (button.hasAttribute('data-remove')) {
        detachChain(p, selected);
        p.engineCommands = p.engineCommands?.filter((c) => c.id !== selected);
        p.impulses = p.impulses.filter((c) => c.id !== selected);
        action?.('remove');
        selected = '';
        popup.hidden = true;
      }
      if (button.hasAttribute('data-first') && p.engineCommands) {
        const i = p.engineCommands.findIndex((c) => c.id === selected),
          first = p.engineCommands.findIndex((c) => c.time === p.engineCommands![i]?.time);
        if (first >= 0 && first < i)
          p.engineCommands.splice(first, 0, p.engineCommands.splice(i, 1)[0]);
      }
      changed();
      update();
    },
    { signal },
  );
  palette.innerHTML =
    // Where a new reservation goes is chosen on the timeline itself (click or drag the
    // cursor; its time shows on the bar). This hidden value only mirrors that cursor.
    '<input id="timeline-time" type="range" hidden aria-hidden="true" min="0" max="' +
    (Number.isFinite(planningTimeLimit(stage)) ? planningTimeLimit(stage) : 600) +
    '" step="0.01"><output id="timeline-time-shown" hidden></output>' +
    // Only tools this craft actually has: a cold-gas craft has no engine or stages.
    // Rocket work is three plain controls — 회전 (point), 출력 (light), 끄기 (cut) — plus
    // 분리; how long the engine runs is the player's decision, not a Δv the game delivers.
    [
      ...(stage.rocket ? ['turn', 'ignite', 'stop'] : []),
      ...((stage.rocket?.parts.length ?? 0) > 1 ? ['separate'] : []),
      ...(!stage.rocket && stage.rules.maneuverBudget > 0 && stage.rules.commandLimits?.push !== 0
        ? ['push']
        : []),
      ...(stage.rocket?.payloads?.length ? ['deploy'] : []),
    ]
      // A mission that gives none of a chip (limit 0) does not show its key: the first
      // missions open one control at a time (plan v2, 2026-12-03).
      .filter((k) => (stage.rules.commandLimits as Record<string, number | undefined>)?.[k] !== 0)
      .map(
        (k) =>
          '<button data-tool="' +
          k +
          '"' +
          (k === 'ignite' || k === 'separate'
            ? ' id="' + (k === 'ignite' ? 'engine' : 'separate') + '"'
            : '') +
          ' title="' +
          {
            burn: '연소',
            ignite: '출력',
            stop: '끄기',
            turn: '회전',
            separate: '분리',
            push: '추진',
            deploy: '위성 분리',
          }[k] +
          ' · 선택 시각에 추가 / 시간선으로 끌어 놓기" aria-label="' +
          names[k as Tool] +
          ' 배치">' +
          icon(k as Tool) +
          '<span>' +
          {
            burn: '연소',
            ignite: '출력',
            stop: '끄기',
            turn: '회전',
            separate: '분리',
            push: '추진',
            deploy: '위성 분리',
          }[k] +
          '</span><small class="tool-count"></small></button>',
      )
      .join('');
  /** The launch burn may stop itself after a set Δv; 0 keeps it burning until told. */
  function launchDvField(p: RoutePlan) {
    const part = stage.rocket!.parts[0],
      config = stage.rocket!;
    const mass =
      config.payloadMass +
      (config.payloads ?? []).reduce((m, q) => m + q.mass, 0) +
      config.parts.reduce((m, q) => m + q.dryMass + q.fuelMass, 0);
    const max = part.exhaustSpeed * Math.log(mass / (mass - part.fuelMass));
    const value = p.launchDv ?? 0;
    const top = (Math.floor(max * 100) / 100).toFixed(2);
    // Typed to the same 0.001 as every other Δv; 0 keeps it burning to the end of its fuel.
    // The size of the launch burn is shown as how much of the stage it spends, never as Δv.
    return (
      `<label class="dv-field">발사 연소<output>${value > 0 ? Math.round((value / max) * 100) + '%' : '끝까지'}</output>` +
      `<input type="range" data-edit="launch-dv" min="0" max="${top}" step="0.0001" data-nudge="${Math.round(max * 0.002 * 1e5) / 1e5}" data-share="${max}" value="${value}" aria-label="발사 연소 크기 조절"><span class="range-ends">끝까지<span>100%</span></span></label>`
    );
  }
  /**
   * A cold-gas pad launch can wait for its window: leave when a moving target is a set
   * angle ahead of the pad. The wait costs mission time, not the push budget.
   */
  function launchWindowFields(p: RoutePlan) {
    if (!surfaceLaunch(stage) || !matchTargets().length) return '';
    const hold = p.launchHold;
    return (
      pick(
        'hold',
        '발사',
        [
          ['', '바로'],
          ['phase', '목표 각도에서'],
        ],
        hold ? 'phase' : '',
      ) +
      (hold
        ? '<label>기준 대상 <select data-edit="hold-target" aria-label="발사 시점을 잴 대상">' +
          matchTargets()
            .map(
              (t) =>
                `<option value="${escape(t.id)}"${t.id === hold.phaseTarget ? ' selected' : ''}>${escape(t.name)}</option>`,
            )
            .join('') +
          '</select></label>' +
          dial('hold-angle', hold.atAngle, { base: 'right', kind: 'phase' }, '목표가 앞선 각도') +
          range('목표가 앞선 각도', 'hold-angle', hold.atAngle, -180, 180, '°', 1) +
          `<p class="chain-estimate">≈ ${launchWindowTime(stage, p)?.toFixed(2) ?? '—'}초에 발사</p>`
        : '')
    );
  }
  function matchTargets() {
    return [
      ...stage.objects
        .filter((o) => o.motion || o.dynamic)
        .map((o) => ({ id: o.id, name: o.name })),
      ...stage.bodies.filter((b) => b.motion || b.dynamic).map((b) => ({ id: b.id, name: b.name })),
    ];
  }
  /** A speed change: typed to the calculator's precision, or dragged. */
  function dvField(label: string, key: string, value: number, max: number, compact = false) {
    const top = (Math.floor(max * 1000) / 1000).toFixed(3);
    // A size is a length on a bar (its share of what is available), never a typed number.
    void compact;
    return (
      `<label class="dv-field">${label}<output>${Math.round((value / max) * 100)}%</output>` +
      `<input type="range" data-edit="${key}" min="0.001" max="${top}" step="0.001" data-nudge-rel="0.02" data-share="${max}" value="${value}" aria-label="${label} 조절"><span class="range-ends">작게<span>가능한 전부</span></span></label>`
    );
  }

  /**
   * What this item actually met in the flight on record: measurements only, in the
   * order a player checks them. No judgement, no suggested change.
   */
  function recordBox(id: string) {
    const record = get().record;
    if (!record) return '';
    const e = record.box[id];
    const before = record.previous?.box[id];
    const head = `<h4>${record.number}번째 비행 기록</h4>`;
    if (!e && !before)
      return `<section class="flight-record">${head}<p>실행되지 않았습니다.</p></section>`;
    const n = (v: number) => v.toFixed(3);
    const rows = (x: NonNullable<typeof e>) => {
      const out: [string, string][] = [['마친 시각', x.time.toFixed(2) + '초']];
      const body = nameOf(stage, x.body);
      if (x.height !== undefined) out.push([`${body} 위 높이`, n(x.height) + ' u']);
      if (x.speed !== undefined) {
        // The same yardstick as the speed readout: share of circling speed at that height.
        const b = stage.bodies.find((q) => q.id === x.body);
        const circle =
          b && b.mu > 0 && x.height !== undefined
            ? Math.sqrt(b.mu / (x.height + b.radius))
            : undefined;
        out.push([
          `${body} 기준 속력`,
          `${n(x.speed)} u/s · ${(x.radial ?? 0) >= 0 ? '오르는 중' : '내려오는 중'}`,
        ]);
        if (circle)
          out.push([
            '원궤도 대비',
            x.speed >= circle * Math.SQRT2 - 1e-9
              ? '탈출 속력 넘음'
              : Math.round((x.speed / circle) * 100) + '%',
          ]);
      }
      if (x.gap !== undefined) {
        const t = nameOf(stage, x.target);
        out.push([`${t}까지`, n(x.gap) + ' u']);
        out.push([`${t}와 상대속력`, n(x.relSpeed ?? 0) + ' u/s']);
      }
      return out;
    };
    const now = e ? rows(e) : [];
    if (!record.previous)
      return (
        `<section class="flight-record">${head}<dl>` +
        now.map(([k, v]) => `<dt>${escape(k)}</dt><dd>${v}</dd>`).join('') +
        '</dl></section>'
      );
    // The flight before, beside it: the same moment of the same reservation, both as
    // measured. Which change matters is the player's reading, not the game's.
    const then = new Map(before ? rows(before) : []),
      here = new Map(now),
      labels = [...new Set([...now.map((r) => r[0]), ...then.keys()])];
    return (
      `<section class="flight-record compare"><h4>같은 예약이 실행된 순간</h4><table><thead><tr><th></th><th>${record.previous.number}번째</th><th>${record.number}번째</th></tr></thead><tbody>` +
      labels
        .map(
          (k) =>
            `<tr><th>${escape(k)}</th><td>${then.get(k) ?? (before ? '—' : '실행 안 됨')}</td><td>${here.get(k) ?? (e ? '—' : '실행 안 됨')}</td></tr>`,
        )
        .join('') +
      '</tbody></table></section>'
    );
  }
  /** Bodies a frame or trigger can be read around (only when there is a choice). */
  function referenceBodies() {
    return stage.bodies.filter((b) => b.kind !== 'barycenter' && b.mu > 0);
  }
  function bodyPick(kind: 'framebody' | 'atbody', current: string | undefined) {
    const bodies = referenceBodies();
    if (bodies.length < 2) return '';
    return pick(
      kind,
      '기준 천체',
      [['', '걸 때 도는 천체 (그 뒤 고정)'], ...bodies.map((b) => [b.id, b.name] as const)],
      current ?? '',
    );
  }
  /**
   * A labelled single choice. Two or three short answers sit side by side as buttons (all
   * visible, one click); a longer list stays a native list. Both drive the same select.
   */
  function pick(
    kind: string,
    label: string,
    options: readonly (readonly [string, string, boolean?])[],
    current: string,
  ) {
    if (options.length <= 3 && options.every(([, text]) => text.length <= 12))
      return (
        `<div class="pick"><span class="pick-label">${label}</span><div class="cut-mode" role="group" aria-label="${label}">` +
        options
          .map(
            ([v, text, off]) =>
              `<button type="button" data-seg-pick="${kind}" data-value="${v}" aria-pressed="${v === current}"${off ? ' disabled' : ''}>${escape(text)}</button>`,
          )
          .join('') +
        `</div><select data-pick="${kind}" hidden aria-hidden="true">` +
        options
          .map(([v]) => `<option value="${v}"${v === current ? ' selected' : ''}></option>`)
          .join('') +
        '</select></div>'
      );
    return (
      `<label class="pick"><span class="pick-label">${label}</span><select data-pick="${kind}" aria-label="${label}">` +
      options
        .map(
          ([v, text, off]) =>
            `<option value="${v}"${v === current ? ' selected' : ''}${off ? ' disabled' : ''}>${escape(text)}</option>`,
        )
        .join('') +
      '</select></label>'
    );
  }
  const timeField = palette.querySelector<HTMLInputElement>('#timeline-time')!;
  const timeShown = palette.querySelector<HTMLOutputElement>('#timeline-time-shown')!;
  timeField.addEventListener(
    'input',
    () => {
      if (timeField.value !== '') selectTime(Number(timeField.value));
      timeShown.textContent = Number(timeField.value).toFixed(1) + '초';
    },
    { signal },
  );
  addNudges(palette, signal);
  addNudges(popup, signal);
  addDials(popup, signal);
  timeField.addEventListener(
    'change',
    () => {
      if (editable()) timeField.value = selectedTime().toFixed(2);
    },
    { signal },
  );
  // No native HTML drag ghosts: one pointer coordinate system for palette, rail and touch.
  root.addEventListener(
    'pointerdown',
    (e) => {
      const target = e.target as HTMLElement,
        tool = target.closest<HTMLElement>('[data-tool]'),
        marker = target.closest<HTMLElement>('[data-event]');
      if (
        target.closest('#command-popover, #flight-scrub') ||
        (!tool && !target.closest('#timeline-track'))
      )
        return;
      if (e.button !== 0) return;
      if (marker && get().phase !== 'plan') {
        open(marker.dataset.event!.replace(':turn', ''));
        e.preventDefault();
        return;
      }
      if (!tool && !marker && get().phase !== 'flight') {
        selected = '';
        popup.hidden = true;
        drag = {
          kind: 'scrub',
          id: '',
          x: e.clientX,
          y: e.clientY,
          original: 0,
          moved: false,
          pointer: e.pointerId,
          capture: track,
        };
        seek(e.clientX);
        track.setPointerCapture(e.pointerId);
        e.preventDefault();
        return;
      }
      if (!editable()) return;
      popup.hidden = true;
      if (tool)
        drag = {
          kind: 'tool',
          id: '',
          tool: tool.dataset.tool as Tool,
          x: e.clientX,
          y: e.clientY,
          original: 0,
          moved: false,
          pointer: e.pointerId,
          capture: tool,
        };
      else if (marker && marker.dataset.event !== 'launch') {
        const id = marker.dataset.event!.replace(':turn', ''),
          c = command(id) ?? push(id);
        if (c) {
          // Keep the spot under the pointer where the chip was taken (measured from its
          // anchored edge, which marks its time), so the chip does not jump to the pointer.
          const box = marker.getBoundingClientRect();
          const anchor = marker.classList.contains('flip') ? box.right : box.left;
          drag = {
            kind: 'move',
            id,
            x: e.clientX,
            y: e.clientY,
            original: c.time,
            snapshot: JSON.stringify(c),
            grab: timeAt(e.clientX) - timeAt(anchor),
            moved: false,
            pointer: e.pointerId,
            capture: track,
          };
        }
      }
      if (drag) {
        drag.capture.setPointerCapture(e.pointerId);
        e.preventDefault();
      }
    },
    { signal },
  );
  // The range callback chooses placement in planning and seeks only recorded state in replay.
  function seek(x: number) {
    const slider = root.querySelector<HTMLInputElement>('#flight-scrub')!;
    slider.value = String(timeAt(x));
    slider.dispatchEvent(new Event('input', { bubbles: true }));
  }
  root.addEventListener(
    'pointermove',
    (e) => {
      if (!drag || drag.pointer !== e.pointerId) return;
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 4) drag.moved = true;
      if (drag.kind === 'scrub') {
        seek(e.clientX);
        return;
      }
      if (!editable()) return;
      // Held against either end of the track, a drag pans the timeline that way (to place or
      // move a reservation beyond the window).
      if (drag.kind === 'tool' || drag.moved) {
        const r = track.getBoundingClientRect();
        const edge = e.clientX > r.right - 10 ? 1 : e.clientX < r.left + 10 ? -1 : 0;
        if (edge) root.dispatchEvent(new CustomEvent('timeline-edge', { detail: edge }));
      }
      if (drag.kind === 'tool') {
        if (inside(e.clientX, e.clientY)) showGhost(timeAt(e.clientX), drag.tool);
        else hideGhost();
      } else if (drag.moved) {
        const c = command(drag.id) ?? push(drag.id);
        // Shift: fine placement, a tenth of the pointer's travel (one pixel is too coarse on a
        // long timeline); releasing Shift picks up from where the chip is.
        if (!track.dataset.held) track.dataset.held = drag.id;
        let at = clampTime(timeAt(e.clientX) - (drag.grab ?? 0));
        if (e.shiftKey && c) {
          drag.fine ??= { x: e.clientX, time: c.time };
          const width = track.getBoundingClientRect().width || 1;
          at = clampTime(drag.fine.time + ((e.clientX - drag.fine.x) / width) * span() * 0.1);
        } else drag.fine = undefined;
        // A placed chip is a clock time: moving it puts it at the new time (a chip matched to a
        // flight moment becomes a timed one again; matching is the card's explicit choice).
        if (c) placeOn(drag.id, undefined, at);
        movedId = drag.id;
        action?.('move');
        showGhost(at);
        showPlacedTime(drag.id);
        // Pointer events come faster than frames: recompute the plan once per frame.
        if (!moveFrame)
          moveFrame = requestAnimationFrame(() => {
            moveFrame = 0;
            changed();
            update();
          });
      }
    },
    { signal },
  );
  let moveFrame = 0;
  const clampTime = (t: number) =>
    Math.round(Math.max(0, Math.min(planningTimeLimit(stage), t)) * 100) / 100;
  /** The card's read-only time follows its chip while the chip moves. */
  function showPlacedTime(id: string) {
    const readout = popup.querySelector<HTMLElement>('.when-time[data-time-readout]');
    const item = command(id) ?? push(id);
    if (!readout || !item || popup.hidden || selected !== id) return;
    readout.dataset.timeReadout = String(item.time);
    const b = readout.querySelector('b');
    if (b) b.textContent = item.time.toFixed(2) + '초';
  }
  // ←/→ with a chip selected: move it 0.05 s (Shift: 1 s), on the timeline like a drag.
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.code !== 'ArrowLeft' && e.code !== 'ArrowRight') return;
      if (!editable() || !selected || selected === 'launch' || drag) return;
      if (document.querySelector('dialog[open]')) return;
      if ((e.target as HTMLElement).matches?.('input, select, textarea')) return;
      const c = command(selected) ?? push(selected);
      if (!c) return;
      e.preventDefault();
      const at = clampTime(c.time + (e.shiftKey ? 1 : 0.05) * (e.code === 'ArrowLeft' ? -1 : 1));
      placeOn(selected, undefined, at);
      movedId = selected;
      action?.('move');
      changed();
      update();
      showPlacedTime(selected);
    },
    { signal },
  );
  // Delete (or Backspace, the Mac's delete key) removes the selected chip, as its card's
  // 삭제 button does.
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Delete' && e.key !== 'Backspace') return;
      // Ctrl/Cmd+Delete clears the saved progress instead (screen.ts).
      if (e.ctrlKey || e.metaKey) return;
      if (!editable() || !selected || selected === 'launch' || drag) return;
      if (document.querySelector('dialog[open]')) return;
      if ((e.target as HTMLElement).matches?.('input, select, textarea, [contenteditable]')) return;
      if (!command(selected) && !push(selected)) return;
      e.preventDefault();
      if (popup.hidden) open(selected);
      popup.querySelector<HTMLButtonElement>('[data-remove]')?.click();
    },
    { signal },
  );
  function finish(e: PointerEvent, cancel = false) {
    if (!drag || drag.pointer !== e.pointerId) return;
    if (moveFrame) {
      cancelAnimationFrame(moveFrame);
      moveFrame = 0;
      changed();
      update();
    }
    const d = drag;
    drag = undefined;
    hideGhost();
    if (track.dataset.held) {
      delete track.dataset.held;
      update();
    }
    if (d.capture.hasPointerCapture(e.pointerId)) d.capture.releasePointerCapture(e.pointerId);
    if (cancel || (!editable() && d.kind !== 'scrub')) {
      if (d.kind === 'move') {
        const c = command(d.id) ?? push(d.id);
        if (c && d.snapshot) {
          for (const k of Object.keys(c)) delete (c as Record<string, unknown>)[k];
          Object.assign(c, JSON.parse(d.snapshot));
        } else if (c) c.time = d.original;
        movedId = d.id;
        changed();
        update();
      }
      return;
    }
    root.querySelectorAll('.moment.snap').forEach((m) => m.classList.remove('snap'));
    if (d.kind === 'tool') {
      if (d.moved && inside(e.clientX, e.clientY)) add(d.tool!, timeAt(e.clientX));
      else if (!d.moved) {
        add(d.tool!, selectedTime());
      }
    } else if (d.kind === 'move') open(d.id);
    suppressClick = true;
    window.setTimeout(() => {
      suppressClick = false;
    }, 0);
  }
  root.addEventListener('pointerup', (e) => finish(e), { signal });
  root.addEventListener('pointercancel', (e) => finish(e, true), { signal });
  root.addEventListener(
    'click',
    (e) => {
      if ((e.target as HTMLElement).closest('#command-popover')) return;
      if (suppressClick) {
        suppressClick = false;
        return;
      }
      const target = e.target as HTMLElement,
        tool = target.closest<HTMLElement>('[data-tool]'),
        marker = target.closest<HTMLElement>('[data-event]');
      if (tool && editable()) {
        if (!(tool as HTMLButtonElement).disabled) add(tool.dataset.tool as Tool, selectedTime());
        return;
      }
      if (marker) {
        open(marker.dataset.event!.replace(':turn', ''));
        return;
      }
    },
    { signal },
  );
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape') {
        selected = '';
        popup.hidden = true;
        hideGhost();
        sync();
      }
    },
    { signal },
  );
  function sync() {
    // The placing row keeps its place in every phase (the deck never changes height); in a
    // flight or a replay it is read-only and its counts are that flight's plan.
    palette.hidden = false;
    palette.classList.toggle('read-only', !editable());
    // During a live flight nothing can be placed: the row steps out of sight (its place is
    // kept, so nothing jumps); a replay still shows it dimmed with that flight's counts.
    palette.classList.toggle('in-flight', get().phase === 'flight');
    timeField.disabled = !editable();
    if (timeField !== document.activeElement) {
      timeField.value = selectedTime().toFixed(2);
      timeShown.textContent = selectedTime().toFixed(1) + '초';
    }
    const timeLimit = planningTimeLimit(stage);
    if (Number.isFinite(timeLimit)) timeField.max = String(timeLimit);
    else timeField.removeAttribute('max');
    for (const b of palette.querySelectorAll<HTMLButtonElement>('[data-tool]')) {
      const kind = b.dataset.tool as Tool,
        limit =
          kind === 'burn'
            ? (stage.rules.commandLimits?.burn ?? stage.rules.commandLimits?.ignite)
            : stage.rules.commandLimits?.[kind],
        used = commandUsage(get().plan)[kind];
      const disabled = !editable() || !canAddCommand(stage, get().plan, kind);
      if (b.disabled !== disabled) b.disabled = disabled;
      const left = limit === undefined ? undefined : Math.max(0, limit - used);
      const title =
        names[kind] +
        (left === undefined
          ? ` · ${used}회 예약 · 제한 없음`
          : ` · ${used}회 예약 · 남은 ${left}회`);
      if (b.title !== title) b.title = title;
      const count = b.querySelector('.tool-count');
      // Just what can still be placed (user, 2026-12-03: "2/3" read as a fraction to work
      // out); the total is in the key's title. No limit, no number.
      const text = left === undefined ? '' : String(left);
      if (count && count.textContent !== text) count.textContent = text;
    }
    for (const marker of track.querySelectorAll<HTMLElement>('[data-event]'))
      marker.setAttribute('aria-pressed', String(marker.dataset.event === selected));
    const explanation = root.querySelector<HTMLElement>('#timeline-explanation')!;
    if (editable()) explanation.textContent = '';
    if (selected && !popup.hidden) {
      const field = popup.querySelector<HTMLFieldSetElement>('fieldset');
      if (field) field.disabled = !editable();
      position();
    }
  }
  window.addEventListener('resize', position, { signal });
  document.addEventListener(
    'pointerdown',
    (event) => {
      if (!(event.target as HTMLElement).closest('#command-popover, [data-event], [data-tool]')) {
        selected = '';
        popup.hidden = true;
      }
    },
    { signal },
  );
  // Test hook (dev server only): put a reservation on a moment directly, as dropping its
  // chip on a timeline mark does once a flight has shown that mark.
  if (import.meta.env.DEV)
    (window as unknown as { __plan?: unknown }).__plan = () => structuredClone(get().plan);
  // Test hook (dev server only): move a reservation in time, as dragging its chip does.
  if (import.meta.env.DEV)
    (window as unknown as { __setTime?: unknown }).__setTime = (id: string, time: number) => {
      const item = command(id) ?? push(id);
      if (!item) return;
      item.time = Math.max(0, Math.min(planningTimeLimit(stage), time));
      movedId = id;
      action?.('move');
      changed();
      update();
      open(id);
    };
  if (import.meta.env.DEV)
    (window as unknown as { __setMoment?: unknown }).__setMoment = (
      id: string,
      time: number,
      t: Record<string, unknown>,
    ) => {
      const c = command(id),
        m = push(id);
      const host = (c?.burn ?? c ?? m) as Record<string, unknown> | undefined;
      if (!host) return;
      for (const k of ['at', 'ref', 'delay', 'altitude', 'atAngle', 'phaseTarget', 'body'])
        delete host[k];
      Object.assign(host, t);
      (c ?? m)!.time = time;
      movedId = id;
      changed();
      update();
      open(id);
    };
  return {
    sync,
    /** The reservation whose card is open ('' when none). */
    selectedId: () => (popup.hidden ? '' : selected),
    deselect: () => {
      selected = '';
      popup.hidden = true;
    },
    close: () => {
      selected = '';
      popup.hidden = true;
      hideGhost();
      drag = undefined;
    },
    open,
  };
}

/** A tilt in words: "반시계 16°" / "시계 4°" / "기울기 없음". */
function tiltText(angle: number) {
  const a = Math.abs(Math.round(angle * 2) / 2);
  return angle ? `${angle > 0 ? '반시계' : '시계'} ${a}°` : '기울기 없음';
}

/** "2.40 u · 반지름 ×2.4": an orbit height with the body's own size beside it. */
function orbitText(v: number, radius?: number) {
  return v.toFixed(2) + ' u' + (radius ? ' · 반지름 ×' + (v / radius).toFixed(1) : '');
}
