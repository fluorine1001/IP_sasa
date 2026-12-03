import { addNudges } from './nudge';
import { chainRef } from '../../world/chain';
import {
  timelineDuration,
  launchFraction,
  planningTimeLimit,
  missionTimeLimit,
  canAddCommand,
  commandNames,
  type CommandKind,
} from '../../world/program';
import './planning.css';
import { timelinePlanner } from './planner';
import { propulsionReadout } from './propulsion';
import { setControlButton } from './controls';
import { escape } from '../../app/core';
import { length, scale } from '../../physics/vector';
import {
  heading,
  launchAt,
  programEvents,
  programWarnings,
  type ProgramEvent,
} from '../../world/program';
import type { Stage, RoutePlan } from '../../world/types';
export type TimelineState = {
  phase: 'plan' | 'flight' | 'replay';
  plan: RoutePlan;
  time: number;
  applied?: Set<string>;
  scheduled?: RoutePlan;
  recordedEnd?: number;
  /** Plan phase: the plan repeats the last flight unchanged until this time. */
  known?: number;
  playing?: boolean;
  ended?: boolean;
  /** Past (and the live) flights to draw in the flight log graph, newest first. */
  log?: LogAttempt[];
  /** Clock times of event-anchored reservations (calculated before a flight, actual in it). */
  estimates?: Record<string, number>;
  /** Moments of the flight a reservation can be put on (flight-events.ts). */
  flightEvents?: import('../../world/flight-events').FlightEvent[];
  /** The black box of the flight shown (the last one while planning): what each item met. */
  record?: {
    number: number;
    box: import('../../world/blackbox').Blackbox;
    /** The flight before it, shown beside it as measurements (never as advice). */
    previous?: { number: number; box: import('../../world/blackbox').Blackbox };
  };
};
import { eventIcon } from '../../render/program-icons';
import { burnSpans, chipText, stageColor, textWidth } from './plan-strip';
import { flightLogHtml, logGroups, type LogAttempt } from './flight-log';
export { eventIcon } from '../../render/program-icons';
/** Round-number ticks ("5초", "10초") at a spacing that fits about `slots` labels. */
export function timeTicks(duration: number, slots: number, start = 0) {
  const target = duration / Math.max(2, Math.min(8, slots));
  const step =
    [0.1, 0.2, 0.25, 0.5, 1, 2, 5, 10, 15, 20, 30, 60, 120, 300, 600].find((s) => s >= target) ??
    Math.ceil(target / 600) * 600;
  const ticks: string[] = [];
  for (let t = Math.ceil(start / step - 1e-9) * step; t <= start + duration + 1e-9; t += step) {
    const value = Math.round(t / step) * step;
    const label = Number.isInteger(value)
      ? String(value)
      : value.toFixed(step < 0.25 ? 1 : 2).replace(/0$/, '');
    ticks.push(`<i style="left:${((value - start) / duration) * 100}%">${label}초</i>`);
  }
  return ticks.join('');
}

/** The timeline's fixed scale: one second of flight is this many pixels, in every stage. */
export const PX_PER_SECOND = 80;

export function flightTimeline(
  root: HTMLElement,
  stage: Stage,
  get: () => TimelineState,
  changed: () => void,
  seek: (time: number) => void,
  toggleReplay: () => void,
  leaveReplay: () => void,
  signal: AbortSignal,
  action?: (id: string) => void,
  aim?: (id: string, plan: RoutePlan) => string,
) {
  /** Lanes from the last render, and the ones frozen while a chip is dragged. */
  let lastRows = new Map<string, number>();
  let heldRows: Map<string, number> | undefined;
  /** Where chips were drawn at the last render, and the drawing frozen during a drag. */
  let lastAt = new Map<string, number>();
  let heldAt: Map<string, number> | undefined;
  let heldEstimates: Record<string, number> | undefined;
  let fingerprint = '',
    logFingerprint = '',
    logKey = '',
    selectedTime = 2;
  // The timeline scrolls across the whole mission (user, 2026-12-02): every time within the
  // mission's limit (which may be unlimited) can take a reservation. Its scale is the same in
  // every stage and every phase, PX_PER_SECOND, so the playhead always moves at one speed; the
  // window shows as many seconds as the track is wide.
  let viewDuration = windowSeconds();
  function windowSeconds() {
    const width = root.querySelector<HTMLElement>('#timeline-track')?.clientWidth || 1000;
    return Math.max(2, width / PX_PER_SECOND);
  }
  let viewStart = 0,
    planStart = 0;
  let phase: TimelineState['phase'] = 'plan';
  selectedTime = Math.min(selectedTime, viewDuration);
  /** The furthest time the window may show: the mission's end, or (unlimited) a window past
   *  everything that matters so far. */
  function panEnd(state = get()) {
    const limit = missionTimeLimit(stage);
    if (Number.isFinite(limit)) return limit;
    const last = Math.max(0, ...programEvents(state.plan).map((e) => e.time));
    return (
      Math.max(last, state.time, state.recordedEnd ?? 0, viewStart + viewDuration) + viewDuration
    );
  }
  function panTo(start: number, state = get()) {
    const next = Math.max(0, Math.min(panEnd(state) - viewDuration, start));
    if (Math.abs(next - viewStart) < 1e-9) return false;
    viewStart = next;
    if (state.phase === 'plan') planStart = viewStart;
    return true;
  }
  /** Pans just enough that a time is in view (with a little margin). */
  function reveal(time: number, state = get()) {
    const margin = viewDuration * 0.06;
    if (time < viewStart + (viewStart > 0 ? margin : 0)) return panTo(time - margin, state);
    if (time > viewStart + viewDuration - margin) return panTo(time - viewDuration + margin, state);
    return false;
  }
  root.innerHTML =
    '<section id="flight-timeline" class="flight-timeline" aria-label="비행 타임라인"><div class="timeline-heading"><b id="timeline-mode"></b><span id="timeline-clock"></span><div id="timeline-pan-row" class="timeline-pan-row" hidden><button id="timeline-pan-back" class="timeline-pan back" aria-label="시간선 앞쪽 보기">‹</button><div id="timeline-overview" class="timeline-overview" aria-label="임무 전체 시간 · 보는 구간을 끌어 옮깁니다"><div class="overview-marks"></div><i class="overview-cursor"></i><div class="overview-window"></div></div><button id="timeline-pan-ahead" class="timeline-pan ahead" aria-label="시간선 뒤쪽 보기">›</button></div><span id="timeline-confidence"><i class="record-key">기록</i><i class="estimate-key">추정</i></span><button id="replay-toggle" hidden>다시보기 일시정지</button><button id="replay-exit" hidden>다시보기 닫기</button></div><div id="timeline-track" class="timeline-track"><div id="timeline-ticks" class="timeline-ticks"></div><div id="timeline-moments" class="timeline-moments" aria-label="예약을 놓을 수 있는 비행 순간"></div><div id="timeline-drop" hidden></div><div class="timeline-rail"></div><div id="timeline-known" hidden></div><div id="timeline-estimated" hidden></div><div id="timeline-burns" class="timeline-burns" aria-hidden="true"></div><div id="timeline-fill"></div><div id="timeline-recorded-end" hidden></div><div id="timeline-markers"></div><div id="timeline-cursor"></div><input id="flight-scrub" aria-label="다시보기 시간 이동" type="range" min="0" max="' +
    timelineDuration(stage) +
    '" step="any" value="0"></div><div id="flight-log" class="flight-log" hidden></div><div id="timeline-palette"></div><button id="timeline-extend" hidden>시간선 늘리기 +</button><div class="timeline-caption"><span class="timeline-legend">' +
    (['ignite', 'stop', 'turn', 'separate'] as const)
      .map((k, i) => '<i>' + eventIcon(k) + ['출력', '끄기', '회전', '분리'][i] + '</i>')
      .join('') +
    '</span><span id="timeline-explanation"></span></div></section><aside id="command-popover" role="dialog" aria-label="선택한 비행 조작" hidden></aside>';
  // Toolbar controls may be mounted into the shared console; keep their node references.
  const nodes = new Map(
    [...root.querySelectorAll<HTMLElement>('[id]')].map((node) => [node.id, node]),
  );
  const el = (id: string) => nodes.get(id) ?? root.querySelector<HTMLElement>('#' + id)!;
  const editable = () => get().phase === 'plan';
  el('replay-toggle').onclick = toggleReplay;
  el('replay-exit').onclick = leaveReplay;
  const slider = el('flight-scrub') as HTMLInputElement;
  slider.oninput = () => {
    // Reservation times are kept to hundredths of a second.
    if (editable()) selectTime(Math.round(Number(slider.value) * 100) / 100);
    else if (get().phase === 'replay') seek(Number(slider.value));
  };
  // Keys on the slider move the time anywhere in the mission (or the recording), not only
  // inside the window: the window scrolls after them.
  slider.onkeydown = (e) => {
    const state = get();
    if (state.phase === 'flight') return;
    const now = Number(slider.value),
      end =
        state.phase === 'replay'
          ? Math.max(state.recordedEnd ?? 0, state.time)
          : Math.min(panEnd(state), planningTimeLimit(stage)),
      step = e.shiftKey ? 1 : 0.01;
    const next =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? end
          : e.key === 'ArrowRight' || e.key === 'ArrowUp'
            ? now + step
            : e.key === 'ArrowLeft' || e.key === 'ArrowDown'
              ? now - step
              : e.key === 'PageUp'
                ? now + viewDuration * 0.8
                : e.key === 'PageDown'
                  ? now - viewDuration * 0.8
                  : undefined;
    if (next === undefined) return;
    e.preventDefault();
    const t = Math.round(Math.max(0, Math.min(end, next)) * 100) / 100;
    if (state.phase === 'replay') {
      reveal(t, state);
      seek(t);
    } else selectTime(t);
  };
  function selectTime(time: number) {
    if (!editable() || !Number.isFinite(time)) return;
    // Formatting a clock must not silently change the requested control time.
    // In particular an editor representative must remain the same plan in play.
    selectedTime = Math.max(0, Math.min(planningTimeLimit(stage), time));
    action?.('choose-time');
    reveal(selectedTime);
    planner.deselect();
    update();
    const field = root.querySelector<HTMLInputElement>('[data-time="new"]');
    if (field && field !== document.activeElement) field.value = String(selectedTime);
  }
  function degrees(v: { x: number; y: number }) {
    let d = ((Math.atan2(v.y, v.x) - (stage.launchAngle ?? 0)) * 180) / Math.PI;
    while (d > 180) d -= 360;
    while (d < -180) d += 360;
    return Math.round(d * 100) / 100;
  }
  const track = el('timeline-track');
  // Scrolling: the wheel or a trackpad swipe over the track, dragging the overview's window
  // (or clicking beside it), and the arrow keys at either end. A live flight follows the
  // playhead.
  const overview = el('timeline-overview');
  const pannable = () => get().phase !== 'flight';
  function panBy(dt: number) {
    if (pannable() && panTo(viewStart + dt)) update();
  }
  // The keys sit on the track: their presses must not also pick a time on it.
  for (const id of ['timeline-pan-back', 'timeline-pan-ahead'])
    el(id).addEventListener('pointerdown', (e) => e.stopPropagation(), { signal });
  el('timeline-pan-back').onclick = () => panBy(-viewDuration * 0.8);
  el('timeline-pan-ahead').onclick = () => panBy(viewDuration * 0.8);
  track.addEventListener(
    'wheel',
    (e) => {
      // The track scrolls sideways with any wheel or trackpad swipe, like a scroll bar.
      const dx = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (!dx || !pannable()) return;
      e.preventDefault();
      panBy((dx / (track.clientWidth || 640)) * viewDuration);
    },
    { passive: false, signal },
  );
  root.addEventListener(
    'timeline-edge',
    (e) => panBy(((e as CustomEvent<number>).detail * viewDuration) / 60),
    { signal },
  );
  let overviewDrag: { x: number; start: number } | undefined;
  const overviewTime = (x: number) => {
    const r = overview.getBoundingClientRect();
    return ((x - r.left) / (r.width || 1)) * panEnd();
  };
  overview.addEventListener(
    'pointerdown',
    (e) => {
      if (!pannable()) return;
      e.preventDefault();
      const thumb = (e.target as HTMLElement).closest('.overview-window');
      // A click beside the window centres it there; then (or on the window) drag to pan.
      if (!thumb) panTo(overviewTime(e.clientX) - viewDuration / 2);
      overviewDrag = { x: e.clientX, start: viewStart };
      overview.setPointerCapture(e.pointerId);
      update();
    },
    { signal },
  );
  overview.addEventListener(
    'pointermove',
    (e) => {
      if (!overviewDrag) return;
      const r = overview.getBoundingClientRect();
      if (panTo(overviewDrag.start + ((e.clientX - overviewDrag.x) / (r.width || 1)) * panEnd()))
        update();
    },
    { signal },
  );
  overview.addEventListener('pointerup', () => (overviewDrag = undefined), { signal });
  overview.addEventListener('pointercancel', () => (overviewDrag = undefined), { signal });
  const planner = timelinePlanner(
    root,
    stage,
    get,
    changed,
    update,
    eventIcon,
    signal,
    () => viewDuration,
    () => selectedTime,
    selectTime,
    action,
    aim,
    () => viewStart,
  );
  function drawLog(state: TimelineState, duration: number) {
    const host = el('flight-log'),
      attempts = state.log ?? [],
      groups = logGroups(stage, attempts);
    if (!groups.length) {
      host.hidden = true;
      logFingerprint = '';
      return;
    }
    let index = groups.findIndex((g) => g.key === logKey);
    if (index < 0) {
      index = 0;
      logKey = groups[0].key;
    }
    const cursor = state.phase === 'plan' ? selectedTime : state.time;
    const key = JSON.stringify([
      attempts.map((a) => [a.number, a.duration.toFixed(2)]),
      logKey,
      duration,
      viewStart,
      cursor.toFixed(2),
      groups.length,
    ]);
    host.hidden = false;
    if (key === logFingerprint) return;
    logFingerprint = key;
    host.innerHTML = flightLogHtml(
      stage,
      attempts,
      groups[index],
      duration,
      cursor,
      index,
      groups.length,
      viewStart,
    );
    host.querySelector<HTMLButtonElement>('#log-metric')!.onclick = () => {
      logKey = groups[(index + 1) % groups.length].key;
      logFingerprint = '';
      update();
    };
  }
  function update() {
    const state = get(),
      plan = state.plan;
    const limit = state.phase === 'plan' ? planningTimeLimit(stage) : missionTimeLimit(stage);
    viewDuration = windowSeconds();
    if (state.phase !== phase) {
      // Planning comes back to where it was panned; a flight and a replay start from there
      // and follow their playhead.
      if (state.phase === 'plan') viewStart = planStart;
      phase = state.phase;
    }
    // A live flight, and a playing replay, keep the playhead in view: the window steps on
    // when it reaches the last quarter, so the chips slide together and never change scale.
    if (state.phase === 'flight' || (state.phase === 'replay' && state.playing)) {
      if (state.time > viewStart + viewDuration * 0.75 || state.time < viewStart)
        panTo(state.time - viewDuration * 0.25, state);
    } else if (state.phase === 'replay') reveal(state.time, state);
    else panTo(viewStart, state);
    const duration = viewDuration;
    drawLog(state, duration);
    // Tick density follows the drawn width, so phones get fewer, still legible labels.
    const trackWidth = Math.round((el('timeline-track').clientWidth || 640) / 80);
    const key = JSON.stringify([
      trackWidth,
      state.phase,
      plan,
      duration,
      viewStart,
      [...(state.applied ?? [])],
      state.scheduled,
      state.estimates,
      el('timeline-track').dataset.held ?? '',
      state.phase === 'replay' ? programEvents(plan).map((e) => e.time <= state.time + 1e-8) : [],
    ]);
    if (key !== fingerprint) {
      const previousPhase = fingerprint ? JSON.parse(fingerprint)[0] : '';
      fingerprint = key;
      el('timeline-ticks').innerHTML = timeTicks(duration, trackWidth, viewStart);

      if (previousPhase !== state.phase && state.phase !== 'plan') {
        planner.close();
      }
      const original = new Set(
        programEvents(state.scheduled ?? plan).map((e) => e.id.replace(':turn', '')),
      );
      // Packed in the order they appear on the track, so lanes fill left to right.
      // Where each chip is drawn.
      // - A reservation placed at a clock time is drawn at that time, always: moving another
      //   chip never moves it (user, 2026-12-02). If it will act later because it waits for
      //   the reservation before it, a dashed tail on the band runs to where it really acts.
      // - One put on a flight moment (or a burn length after its ignition) is drawn where the
      //   plan's test flight finds that moment.
      // - While a chip is dragged it is drawn where it is placed, under the pointer; the
      //   chips tied to it move with it; every other chip stays where it was drawn when the
      //   drag began, in the lane it had (the test flight catches up when the drag ends).
      const held = el('timeline-track').dataset.held || '';
      if (held && !heldRows) {
        heldRows = new Map(lastRows);
        heldAt = new Map(lastAt);
        heldEstimates = { ...(state.estimates ?? {}) };
      }
      if (!held) heldRows = heldAt = heldEstimates = undefined;
      const estimates = heldEstimates ?? state.estimates ?? {};
      const sourceOf = (eventId: string) => {
        const id = eventId.replace(':turn', '');
        return (
          plan.engineCommands?.find((c) => c.id === id) ?? plan.impulses.find((m) => m.id === id)
        );
      };
      const tie = (eventId: string) => {
        const s = sourceOf(eventId);
        return s
          ? ((('burn' in s && s.burn) || s) as { at?: string; ref?: string; delay?: number })
          : undefined;
      };
      const onMoment = (e: ProgramEvent) => !!tie(e.id)?.at;
      const heldTime = held
        ? (plan.engineCommands?.find((c) => c.id === held)?.time ??
          plan.impulses.find((m) => m.id === held)?.time)
        : undefined;
      const drawnAt = (e: ProgramEvent): number => {
        if (e.id === held) return e.time;
        if (e.id === 'launch') return estimates.launch ?? e.time;
        if (!onMoment(e)) return e.time;
        if (held) {
          const t = tie(e.id);
          if (t?.at === 'after' && t.ref === held && heldTime !== undefined)
            return heldTime + (t.delay ?? 0);
          const kept = heldAt?.get(e.id);
          if (kept !== undefined) return kept;
        }
        return estimates[e.id] ?? e.time;
      };
      const all = programEvents(plan).filter((e) => !e.id.endsWith(':turn'));
      // Only the chips in the window are drawn; the ones before and after are counted on the
      // arrow keys at either end and shown as marks on the overview.
      const inView = (t: number) => t >= viewStart - 1e-9 && t <= viewStart + duration + 1e-9;
      const events = [...all].sort((a, b) => drawnAt(a) - drawnAt(b));
      // The chips outside the window show as coloured lines on the overview bar; the bare
      // count on the arrow keys said little (user, 2026-12-03) and is gone.
      el('timeline-overview').querySelector('.overview-marks')!.innerHTML = all
        .map(
          (e) =>
            `<i class="${e.kind}" style="left:${Math.min(100, (drawnAt(e) / panEnd(state)) * 100)}%"></i>`,
        )
        .join('');
      // Chips carry words, so pack them by drawn width: an overlapping chip takes the next lane.
      const width = el('timeline-track').clientWidth || 640,
        compact = width < 560,
        lanes: [number, number][][] = [],
        // Enough lanes that chips placed together never sit on top of each other.
        maxLanes = 6;
      let usedLanes = 1;
      const placed = new Map<string, { time: number; row: number }>();
      const chips = events
        .map((e) => {
          const text = chipText(stage, plan, e, degrees);
          const chipWidth =
            (compact ? 30 : 36) +
            (compact ? 0 : textWidth(text.word)) +
            (text.value ? textWidth(text.value) + (compact ? 0 : 5) : 0);
          // The same width in every phase: a performed command's tick is a badge on the
          // corner, not extra text, so lanes pack the same before and after launch (2026-12-02).
          const at = drawnAt(e);
          const x = Math.min(1, Math.max(0, (at - viewStart) / duration)) * width,
            flip = x + chipWidth > width;
          const a = flip ? x - chipWidth : x,
            b = flip ? x : x + chipWidth;
          // A chip outside the window stays in the page, hidden, and takes no lane.
          const shown = inView(at);
          let row = 0;
          if (shown) {
            const kept = heldRows?.get(e.id);
            if (kept !== undefined) row = kept;
            else {
              row = lanes.findIndex((lane) => lane.every(([l, r]) => b + 3 <= l || a >= r + 3));
              if (row < 0) row = lanes.length < maxLanes ? lanes.length : maxLanes - 1;
            }
            (lanes[row] ??= []).push([a, b]);
            usedLanes = Math.max(usedLanes, row + 1);
            placed.set(e.id, { time: at, row });
          }
          const id = e.id.replace(':turn', ''),
            // An event reservation is "applied" once armed; it has acted only when it fired.
            source =
              plan.engineCommands?.find((c) => c.id === id) ??
              plan.impulses.find((m) => m.id === id),
            waiting =
              state.phase !== 'plan' &&
              !!source &&
              !!(('burn' in source && source.burn?.at) || source.at) &&
              state.estimates?.[id] === undefined,
            performed = e.id === 'launch' || (state.applied?.has(id) && !waiting),
            matched =
              !!source &&
              !!(('burn' in source && source.burn?.at) || source.at) &&
              !(
                'throttle' in source &&
                source.throttle === 0 &&
                source.at === 'after' &&
                source.ref !== 'launch'
              ),
            // Done once the clock passes where it acted (an event reservation acts later than placed).
            applied = performed && at <= state.time + 1e-8;
          const result =
            state.phase === 'replay'
              ? performed
                ? applied
                  ? original.has(id)
                    ? '실행됨'
                    : '비행 중 실제 조작'
                  : '기록에서 이 시각에 실행'
                : '예약했지만 실행 안 됨'
              : state.phase === 'flight'
                ? applied
                  ? '실행됨'
                  : '대기 중'
                : '예약';
          const actor =
            e.actorId === 'craft'
              ? '주 로켓'
              : ([...(stage.rocket?.parts ?? []), ...(stage.rocket?.payloads ?? [])].find(
                  (p) => p.id === e.actorId,
                )?.name ?? e.actorId);
          const combinedDirection = plan.engineCommands?.find(
            (c) => c.id === id && c.throttle !== undefined,
          )?.direction;
          const label =
            e.time.toFixed(2) +
            '초 · ' +
            e.label +
            (combinedDirection ? ' · 방향 ' + degrees(combinedDirection) + '°' : '') +
            ' · ' +
            actor +
            ' · ' +
            result;
          return (
            '<button data-event="' +
            e.id +
            '" data-time="' +
            e.time +
            '" class="timeline-event ' +
            e.kind +
            (flip ? ' flip' : '') +
            (e.id === 'launch' ? ' fixed' : '') +
            (state.phase !== 'plan' ? (applied ? ' executed' : ' pending') : '') +
            (onMoment(e) && estimates[e.id] !== undefined && state.phase === 'plan'
              ? ' estimated'
              : '') +
            // Matched to a flight moment (not a clock time): a pin on the chip says so.
            (matched ? ' matched' : '') +
            '" style="left:' +
            Math.min(100, Math.max(0, ((at - viewStart) / duration) * 100)) +
            '%;--lane:' +
            row +
            '"' +
            (shown ? '' : ' hidden') +
            ' aria-label="' +
            escape(label) +
            '" title="' +
            escape(label) +
            '">' +
            eventIcon(e.kind) +
            '<span class="chip-text' +
            (text.valueFirst ? ' value-first' : '') +
            '">' +
            (text.word ? '<span class="chip-word">' + escape(text.word) + '</span>' : '') +
            (text.value ? '<b class="chip-value">' + escape(text.value) + '</b>' : '') +
            '</span></button>'
          );
        })
        .join('');
      if (!held) {
        lastRows = new Map([...placed].map(([id, p]) => [id, p.row]));
        lastAt = new Map([...placed].map(([id, p]) => [id, p.time]));
      }
      // Clock-time reservations that will act later than placed (waiting for the one before):
      // a dashed tail along the band from the chip's time to where it really acts.
      const waits = events
        .filter((e) => e.id !== held && e.id !== 'launch' && !onMoment(e) && placed.has(e.id))
        .map((e) => {
          const real = estimates[e.id];
          if (real === undefined || real <= e.time + 0.05) return '';
          const l = Math.min(100, Math.max(0, ((e.time - viewStart) / duration) * 100)),
            r = Math.min(100, Math.max(0, ((real - viewStart) / duration) * 100));
          if (r <= l) return '';
          return `<i class="wait-link" aria-hidden="true" style="left:${l}%;width:${r - l}%" title="앞 예약을 기다려 ${real.toFixed(2)}초에 실행"></i>`;
        })
        .join('');
      // Dependencies drawn: a bracket from a reservation to each one that follows it.
      const links = events
        .map((e) => {
          const ref = chainRef(plan, e.id);
          const from = ref
            ? (placed.get(ref) ??
              (ref === 'launch' ? { time: state.estimates?.launch ?? 0, row: 0 } : undefined))
            : undefined;
          const to = placed.get(e.id);
          if (!from || !to) return '';
          const l = Math.min(100, Math.max(0, ((from.time - viewStart) / duration) * 100)),
            r = Math.min(100, Math.max(0, ((to.time - viewStart) / duration) * 100));
          return `<i class="chain-link" aria-hidden="true" style="left:${l}%;width:${Math.max(0.4, r - l)}%;--lane:${Math.max(from.row, to.row)}"></i>`;
        })
        .join('');
      el('timeline-markers').innerHTML = links + waits + chips;
      // The flight's moments (apsis, launch end, closest pass, descent): drop a chip on one
      // to put the reservation on that moment. Thin marks with a short word; dashed = estimate.
      const moments = state.phase === 'plan' ? (state.flightEvents ?? []) : [];
      // Their words sit in a row of their own under the ruler; a word that would run into the
      // one before it is left out (its line and tooltip stay).
      const trackPx = el('timeline-track').clientWidth || 1000;
      // Only the first mark of each kind carries its word; repeats (every lap's apsis) stay
      // thin lines with a tooltip, so a long flight does not fill the row with words.
      let wordEnd = -Infinity;
      const named = new Set<string>();
      el('timeline-moments').innerHTML = moments
        .filter((m) => inView(m.time))
        .map((m) => {
          const word = m.label.replace(/ 최근접$/, ' 근접');
          const x = ((m.time - viewStart) / duration) * trackPx,
            fits = !named.has(m.label) && x > wordEnd + 6;
          if (fits) named.add(m.label);
          if (fits) wordEnd = x + textWidth(word) + 18;
          return `<i class="moment ${m.kind}${m.estimate ? ' estimate' : ''}${!m.estimate && m.time > (state.known ?? Infinity) + 1e-9 ? ' stale' : ''}" data-moment="${moments.indexOf(m)}" style="left:${((m.time - viewStart) / duration) * 100}%" title="${escape(m.label)} · ${m.time.toFixed(1)}초${m.estimate ? ' (추정)' : ''}">${fits ? `<span>${escape(word)}</span>` : ''}</i>`;
        })
        .join('');
      el('timeline-track').classList.toggle('has-moments', moments.length > 0);
      el('timeline-track').style.setProperty('--lanes', String(usedLanes));
      el('timeline-track').classList.toggle('compact-chips', compact);
      // Engine-on stretches, coloured by the stage that burns. Bookkeeping, not a forecast.
      const spans = burnSpans(stage, plan, viewStart + duration)
        .filter((span) => span.end > viewStart)
        .map((span) => ({ ...span, start: Math.max(span.start, viewStart) }));
      el('timeline-burns').innerHTML = spans
        .map((span, i) => {
          const left = ((span.start - viewStart) / duration) * 100,
            size = ((span.end - span.start) / duration) * 100,
            label = span.stage + 1 + '단 ' + Math.round(span.throttle * 100) + '%',
            room = (size / 100) * width > textWidth(label) + 14;
          return (
            '<i class="burn-span' +
            (span.open ? ' open' : '') +
            '" style="left:' +
            left +
            '%;width:' +
            size +
            '%;--c:' +
            stageColor(span.stage) +
            '" title="' +
            span.start.toFixed(1) +
            '–' +
            span.end.toFixed(1) +
            '초 · ' +
            label +
            (span.fuelOut ? ' · 연료 끝' : '') +
            '">' +
            (room ? '<span>' + label + '</span>' : '') +
            '</i>' +
            (span.fuelOut
              ? '<i class="burn-out" style="left:' +
                (left + size) +
                '%">' +
                // A red line only: words on the bar collide with the chips and playhead.
                '</i>'
              : '')
          );
        })
        .join('');
    }
    const cursorTime = editable() ? selectedTime : state.time;
    const percent = Math.min(100, Math.max(0, ((cursorTime - viewStart) / duration) * 100));
    el('timeline-fill').style.width = percent + '%';
    el('timeline-cursor').style.left = percent + '%';
    // Out of the window, the playhead is not drawn pinned to an edge (the overview shows it).
    el('timeline-cursor').style.visibility =
      cursorTime < viewStart - 1e-9 || cursorTime > viewStart + duration + 1e-9 ? 'hidden' : '';
    const cursorLabel = (editable() ? '' : 'T+ ') + cursorTime.toFixed(editable() ? 2 : 1) + '초';
    el('timeline-cursor').dataset.label = cursorLabel;
    // The tag is a pill centred on the playhead, slid inward at either end of the track so
    // it is never cut off by the panel edge ("T+ 65.0초" at the end of a replay).
    const tagHalf = (textWidth(cursorLabel) + 24) / 2;
    {
      const trackW = el('timeline-ticks').getBoundingClientRect().width || 1000;
      const x = (percent / 100) * trackW;
      const shift = Math.max(0, tagHalf - x) - Math.max(0, x + tagHalf - trackW);
      el('timeline-cursor').style.setProperty('--tag-shift', shift.toFixed(1) + 'px');
    }
    // A ruler number under the playhead's tag is hidden rather than overlapped.
    {
      const track = el('timeline-ticks').getBoundingClientRect();
      const shift = parseFloat(el('timeline-cursor').style.getPropertyValue('--tag-shift')) || 0;
      const at = track.left + (percent / 100) * track.width + shift;
      el('timeline-ticks')
        .querySelectorAll<HTMLElement>('i')
        .forEach((tick) => {
          const r = tick.getBoundingClientRect();
          // The tag is a pill centred on the playhead.
          const tagL = at - tagHalf,
            tagR = at + tagHalf;
          tick.style.visibility =
            el('timeline-cursor').style.visibility !== 'hidden' && r.right > tagL && r.left < tagR
              ? 'hidden'
              : '';
        });
    }
    el('flight-timeline').dataset.phase = state.phase;
    el('timeline-clock').textContent =
      state.time.toFixed(2) +
      ' / ' +
      (Number.isFinite(limit) ? limit.toFixed(1) + '초' : '∞ · 무제한');
    // The overview: the whole mission as a bar, the window on it, the chips as marks.
    {
      const end = panEnd(state),
        canPan = end > viewDuration + 1e-6;
      el('timeline-pan-row').hidden = !canPan;
      const w = overview.querySelector<HTMLElement>('.overview-window')!;
      w.style.left = (viewStart / end) * 100 + '%';
      w.style.width = Math.max(2, (viewDuration / end) * 100) + '%';
      w.title = viewStart.toFixed(1) + '–' + (viewStart + viewDuration).toFixed(1) + '초 보는 중';
      overview.querySelector<HTMLElement>('.overview-cursor')!.style.left =
        Math.min(100, (cursorTime / end) * 100) + '%';
      overview.classList.toggle('locked', !pannable());
      // No time limit: the bar has no end of its own, it grows as the plan does.
      overview.classList.toggle('endless', !Number.isFinite(missionTimeLimit(stage)));
      (el('timeline-pan-back') as HTMLButtonElement).disabled = !pannable() || viewStart <= 1e-9;
      (el('timeline-pan-ahead') as HTMLButtonElement).disabled =
        !pannable() || viewStart + viewDuration >= end - 1e-9;
    }
    el('timeline-mode').textContent =
      state.phase === 'replay'
        ? '다시보기'
        : state.ended
          ? '비행 종료'
          : state.phase === 'flight'
            ? '비행 중'
            : '계획';
    setControlButton(
      el('replay-toggle'),
      state.playing ? 'pause' : 'play',
      state.playing ? '다시보기 일시정지' : '다시보기 재생',
    );
    el('replay-toggle').className = 'console-button';
    setControlButton(
      el('replay-exit'),
      'back',
      state.ended ? '계획으로 돌아가기' : '현재 비행으로',
    );
    el('replay-exit').className = 'console-button with-label replay-close';
    slider.disabled = state.phase === 'flight';
    // The slider lies over the track, so it spans the window (a click on it lands where it
    // is pointed); its keys reach past the window and the window follows (see onkeydown).
    slider.min = String(viewStart);
    slider.max = String(viewStart + duration);
    slider.value = String(cursorTime);
    slider.setAttribute('aria-label', editable() ? '예약 시각 선택' : '다시보기 시간 이동');
    slider.setAttribute('aria-valuetext', cursorTime.toFixed(2) + '초');
    el('replay-toggle').hidden = el('replay-exit').hidden = state.phase !== 'replay';

    const known = el('timeline-known');
    const knownEnd = state.phase === 'plan' ? state.known : undefined;
    known.hidden = !(knownEnd !== undefined && knownEnd > 0.05);
    if (!known.hidden) {
      const size = Math.min(100, Math.max(0, ((knownEnd! - viewStart) / duration) * 100));
      known.style.width = size + '%';
      const text = '지난 비행 그대로 · ' + knownEnd!.toFixed(1) + '초까지';
      // No words on the bar: the lighter stretch and its end mark say it; the tooltip names it.
      known.innerHTML = '';
      known.title = text + ' — 이 구간의 상태는 기록에서 읽습니다';
    }
    // The record/estimate key only means something once there is a record to tell apart.
    el('timeline-confidence').hidden = state.phase !== 'plan' || known.hidden;
    const estimated = el('timeline-estimated');
    estimated.hidden = state.phase !== 'plan';
    const split = Math.min(100, Math.max(0, (((knownEnd ?? 0) - viewStart) / duration) * 100));
    estimated.style.left = split + '%';
    estimated.style.width = 100 - split + '%';
    estimated.title = '추정 구간 · 앞 예약을 바꾸면 다시 비행해 확인합니다';
    el('timeline-explanation').textContent = '';
    const end = el('timeline-recorded-end');
    end.hidden = state.phase !== 'replay';
    end.style.left =
      Math.min(100, Math.max(0, (((state.recordedEnd ?? 0) - viewStart) / duration) * 100)) + '%';
    end.title = '기록 끝 ' + (state.recordedEnd ?? 0).toFixed(2) + '초';
    planner.sync();
  }
  update();
  return {
    update,
    close: () => planner.close(),
    refresh: () => {},
    selectedTime: () => selectedTime,
    /** Open a planned item's popover (e.g. the change a result points to). */
    openItem: (id: string) => planner.open(id),
    /** The reservation whose card is open, so the map can mark its arrow. */
    selectedItem: () => planner.selectedId(),
  };
}
