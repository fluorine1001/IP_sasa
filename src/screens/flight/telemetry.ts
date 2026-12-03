import type { Stage, Run } from '../../world/types';
import { bodyPosition } from '../../world/celestial';
import { escape } from '../../app/core';
import { length, sub } from '../../physics/vector';
import { conicOf } from '../../world/conic';
import { rocketMass } from '../../world/rocket';
import { meter, orbitFigure } from '../../ui/figures';
import { speedSense, shareText, radiiText, type SpeedSense } from '../../world/speed-sense';

/** Height above the nearest solid surface right now: an observation, never a forecast. */
export function altitude(stage: Stage, run: Run) {
  let best: { name: string; height: number } | undefined;
  for (const body of stage.bodies) {
    if (body.kind === 'barycenter' || !(body.radius > 0)) continue;
    const height = length(sub(run.position, bodyPosition(stage, body, run.time))) - body.radius;
    if (!best || height < best.height) best = { name: body.name, height };
  }
  return best;
}

const tile = (label: string, value: string, unit: string, note = '') =>
  `<div class="telemetry-tile"><span class="telemetry-label">${label}${note ? `<small>${note}</small>` : ''}</span><b class="telemetry-value">${value}<small>${unit}</small></b></div>`;

/**
 * Where the speed sits between standing still, circling here and leaving for good: a scale
 * from 0 to 1.6 × circling speed with the two marks. A reading of now, not a forecast.
 */
export function speedScale(sense: SpeedSense) {
  const top = 1.6;
  const at = (v: number) => Math.min(100, (v / (sense.circle * top)) * 100);
  return (
    `<div class="speed-scale" role="img" aria-label="${escape(shareText(sense))}"><div class="track">` +
    `<i style="width:${at(sense.speed).toFixed(1)}%"></i>` +
    `<b class="mark" style="left:${at(sense.circle).toFixed(1)}%"></b>` +
    `<b class="mark leave" style="left:${at(sense.escape).toFixed(1)}%"></b></div>` +
    `<span class="mark-label" style="left:${at(sense.circle).toFixed(1)}%">원궤도</span>` +
    `<span class="mark-label leave" style="left:${at(sense.escape).toFixed(1)}%">탈출</span></div>` +
    `<span class="speed-share">${escape(shareText(sense))}</span>`
  );
}

/** Large, labelled numbers for the craft as it is now. `stage` must be the dynamic view. */
export function telemetryHtml(stage: Stage, run: Run) {
  const high = altitude(stage, run);
  const sense = speedSense(stage, run.position, run.velocity, run.time);
  // Speed is read against the body the craft is around, like every goal and trigger.
  const speed = sense?.speed ?? length(run.velocity);
  return (
    // Slow goals (e.g. 0.006 u/s station keeping) need a third decimal to be readable.
    `<div class="telemetry-tile speed-tile"><span class="telemetry-label">속력${sense ? `<small> · ${escape(sense.bodyName)} 기준</small>` : ''}</span><b class="telemetry-value">${speed.toFixed(speed < 1 ? 3 : 2)}<small>u/s</small></b>${sense ? speedScale(sense) : ''}</div>` +
    (high
      ? tile(
          '고도',
          Math.max(0, high.height).toFixed(high.height < 10 ? 2 : 1),
          'u',
          ' · ' +
            escape(high.name) +
            (sense && sense.bodyName === high.name ? ' · ' + radiiText(sense) : ''),
        )
      : '') +
    (run.rocket ? tile('엔진 출력', String(Math.round((run.rocket.throttle ?? 0) * 100)), '%') : '')
  );
}

/** The orbit calculator's numbers: a two-body reading of the current state, not a forecast. */
export function orbitHtml(
  stage: Stage,
  run: Pick<Run, 'position' | 'velocity' | 'time'> & Partial<Run>,
) {
  if (run.landed || run.rocket?.airborne === false) return '';
  const c = conicOf(stage, run.position, run.velocity, run.time);
  if (!c) return '';
  const alt = (r: number) => (r - c.body.radius).toFixed(r - c.body.radius < 10 ? 2 : 1);
  // Sideways speed is what keeps an orbit up; compare it, not the total, with the circular speed.
  const sideways = Math.abs(c.h) / Math.hypot(c.r.x, c.r.y);
  const lacking = c.circularSpeed - sideways;
  const row = (label: string, value: string, tone = '') =>
    `<div class="orbit-row ${tone}"><span>${label}</span><b>${value}</b></div>`;
  const peri = c.periapsisPassed
    ? '지나감'
    : c.impactNu !== undefined || c.periapsis < c.body.radius
      ? '지면 아래'
      : `${alt(c.periapsis)} u`;
  // Speed scale: where the sideways speed sits between "falls" and "escapes".
  const top = c.escapeSpeed * 1.15;
  const scale = meter(sideways, top, {
    tone: c.impactNu !== undefined ? 'bad' : c.bound ? 'info' : 'plan',
    marks: [
      { at: c.circularSpeed, label: '원궤도' },
      { at: c.escapeSpeed, label: '탈출' },
    ],
    label: '옆 속력: 원궤도와 탈출 표시 사이의 위치',
  });
  return (
    `<section class="orbit-calc" aria-label="궤도 계산"><header><b>궤도 계산</b><small>${escape(c.body.name)} 하나만 당긴다고 본 근사</small></header>` +
    `<div class="orbit-figure">${orbitFigure(c, 96)}<div class="orbit-rows">` +
    row('근점 고도', peri, c.impactNu !== undefined ? 'bad' : '') +
    row('원점 고도', c.bound ? `${alt(c.apoapsis)} u` : '탈출', c.bound ? '' : 'info') +
    (c.period ? row('한 바퀴', `${c.period.toFixed(1)} 초`) : '') +
    `</div></div>` +
    `<div class="orbit-speed"><span>옆 속력 · ${lacking > 0 ? '원궤도보다 느림' : c.bound ? '원궤도보다 빠름' : '탈출 속력 넘음'}</span>${scale}</div>` +
    `</section>`
  );
}

/** Landing calculator: the height a full-throttle vertical brake needs from this moment,
 * with the current stage's thrust and mass and the surface gravity. A calculation the
 * player compares with the real height, not a forecast of the flight. */
export function brakingHtml(stage: Stage, run: Run) {
  const r = run.rocket,
    part = stage.rocket?.parts[r?.partIndex ?? -1];
  if (!r || !part || !r.airborne || (r.fuel[r.partIndex] ?? 0) <= 0) return '';
  const c = conicOf(stage, run.position, run.velocity, run.time);
  if (!c || c.altitude > Math.max(1.5, c.body.radius * 1.5)) return '';
  const rn = Math.hypot(c.r.x, c.r.y);
  const down = -(c.r.x * c.v.x + c.r.y * c.v.y) / rn;
  if (down <= 0.005) return '';
  const g = c.mu / (rn * rn);
  const a = part.thrust / rocketMass(stage, run);
  const net = a - g;
  const need = net > 0 ? (down * down) / (2 * net) : Infinity;
  // One comparison, drawn: the height a full brake would need against the height there is.
  const top = Math.max(c.altitude, Number.isFinite(need) ? need : 0) * 1.15 || 1;
  const short = !Number.isFinite(need) || need > c.altitude;
  const bar = meter(Number.isFinite(need) ? need : top, top, {
    tone: short ? 'bad' : 'ok',
    marks: [{ at: c.altitude, label: '지금 높이' }],
    label: '최대 출력 감속에 필요한 높이',
  });
  return `<section class="orbit-calc braking" aria-label="착륙 계산"><header><b>착륙 계산</b><small>지금 최대 출력으로 수직 감속하면</small></header><div class="orbit-row ${short ? 'bad' : ''}"><span>멈추는 데 필요한 높이</span><b>${!Number.isFinite(need) ? '추력 부족' : short ? '지금 높이보다 큼' : '지금 높이 안'}</b></div>${bar}</section>`;
}

/**
 * Before launch: the same instruments, read on the pad (user, 2026-12-03: an empty bar
 * looked like a broken panel). Speed 0 against the launch body, with the circling and
 * leaving marks where they are for this pad, and the height on the pad. Facts of the
 * pad, not a forecast.
 */
export function telemetryIdle(powered: boolean, stage?: Stage) {
  const sense = stage
    ? speedSense(stage, stage.spawn.position, stage.spawn.velocity, 0, stage.launchBodyId)
    : undefined;
  const pad = stage
    ? altitude(stage, { position: stage.spawn.position, time: 0 } as Run)
    : undefined;
  // A mission that starts in flight (no launch pad) reads "출발 위치" instead.
  const where = stage?.launchBodyId ? '발사대' : '출발 위치';
  const scale = sense
    ? speedScale(sense).replace(
        /<span class="speed-share">[^<]*<\/span>$/,
        `<span class="speed-share">${where} · 원궤도 ${sense.circle.toFixed(3)} u/s</span>`,
      )
    : '<div class="speed-scale"><div class="track"></div></div><span class="speed-share">발사 뒤 표시</span>';
  return (
    `<div class="telemetry-tile speed-tile idle"><span class="telemetry-label">속력${sense ? `<small> · ${escape(sense.bodyName)} 기준</small>` : ''}</span><b class="telemetry-value">${sense ? sense.speed.toFixed(3) : '—'}<small>u/s</small></b>` +
    scale +
    '</div>' +
    tile(
      '고도',
      pad ? Math.max(0, pad.height).toFixed(2) : '—',
      'u',
      pad ? ' · ' + escape(pad.name) + ' · ' + where : '',
    ) +
    (powered ? tile('엔진 출력', '0', '%') : '')
  );
}
