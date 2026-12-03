/* Mission briefing: everything a player needs before the first launch, on one sheet.
 * Goals in plain words, how medals are earned, the given physical data for every body
 * and stage of the craft, and the controls this mission allows. Numbers derive from the
 * stage itself; bodies whose gravity is hidden stay hidden (measuring them is the puzzle). */
import { escape, readSaved, writeSaved } from '../../app/core';
import type { Stage } from '../../world/types';
import { bodyFacts } from '../../world/conic';
import { bodyVelocity } from '../../world/celestial';
import { commandNames, type CommandKind } from '../../world/program';
import { missionGoalsHtml } from './goal-guide';
import { controlIcon } from './controls';
import { bodyDisc, medalBadge, meter, pips, rocketSide, stageFill } from '../../ui/figures';

const f = (n: number, digits = 2) =>
  !Number.isFinite(n)
    ? '—'
    : Math.abs(n) >= 100
      ? n.toFixed(0)
      : Math.abs(n) >= 10
        ? n.toFixed(1)
        : n.toFixed(digits);

/** Per-stage numbers of the rocket: what each stage can do on its own. */
export function stageTable(stage: Stage) {
  const r = stage.rocket;
  if (!r) return [];
  const payload = r.payloadMass + (r.payloads ?? []).reduce((m, p) => m + p.mass, 0);
  return r.parts.map((p, i) => {
    const above = r.parts.slice(i + 1).reduce((m, q) => m + q.dryMass + q.fuelMass, 0) + payload;
    const m0 = p.dryMass + p.fuelMass + above;
    const m1 = p.dryMass + above;
    const flow = p.thrust / Math.max(1e-9, p.exhaustSpeed);
    return {
      name: p.name,
      mass: m0,
      thrust: p.thrust,
      burn: p.fuelMass / Math.max(1e-9, flow),
      deltaV: p.exhaustSpeed * Math.log(m0 / m1),
      ignitions: p.ignitionLimit,
      accel: p.thrust / m0,
    };
  });
}

function bodiesHtml(stage: Stage) {
  const maxRadius = Math.max(
    ...stage.bodies.filter((b) => b.kind !== 'barycenter').map((b) => b.radius),
    1e-9,
  );
  const rows = stage.bodies
    .filter((b) => b.kind !== 'barycenter')
    .map((b) => {
      let motion = '고정';
      if (b.motion) {
        const parent = stage.bodies.find((p) => p.id === b.motion!.parentId);
        const rel = parent
          ? Math.hypot(
              bodyVelocity(stage, b, 0).x - bodyVelocity(stage, parent, 0).x,
              bodyVelocity(stage, b, 0).y - bodyVelocity(stage, parent, 0).y,
            )
          : 0;
        motion =
          rel > 1e-9
            ? `${escape(parent?.name ?? '')} 둘레 ${f((2 * Math.PI * b.motion.radius) / rel, 1)}초에 한 바퀴`
            : '고정';
      } else if (b.dynamic) motion = '서로 끌어당기며 움직임';
      const air =
        b.atmosphere && b.atmosphere.density > 0 ? `높이 ${f(b.atmosphere.height)} u` : '없음';
      // A picture and words only: size and air show in the disc, motion in a sentence.
      // Speeds in u/s mean nothing before the player has flown; the flight itself shows them.
      const facts2 = b.atmosphere && b.atmosphere.density > 0 ? '대기 있음' : '';
      return `<li class="body-card">${bodyDisc(b.color, b.radius / maxRadius, b.atmosphere && b.atmosphere.density > 0 ? b.atmosphere.height / Math.max(b.radius, 1e-9) : 0, 64)}<div class="body-card-text"><b class="body-name">${escape(b.name)}</b><small>${motion}${facts2 ? ' · ' + facts2 : ''}</small></div></li>`;
    });
  return `<ul class="body-cards">${rows.join('')}</ul>`;
}

function craftHtml(stage: Stage) {
  if (!stage.rocket) return '';
  const rows = stageTable(stage);
  const launchBody = stage.bodies.find((b) => b.id === stage.launchBodyId) ?? stage.bodies[0];
  const g =
    launchBody && !launchBody.hiddenGravity ? bodyFacts(launchBody).surfaceGravity : undefined;
  const r = stage.rocket;
  const sizes = r.parts.map((p) => ({ size: p.dryMass + p.fuelMass }));
  const maxBurn = Math.max(...rows.map((x) => x.burn), 1e-9);
  // One row per stage: its share of the push (a bar), its burn time in seconds (the same clock
  // the timeline uses), whether the first stage lifts off, and its relights.
  const budget = `<div class="craft-budget" role="img" aria-label="단별 추진 몫">${rows
    .map(
      (x, i) =>
        `<i style="flex:${x.deltaV};background:${stageFill(i)}" title="${escape(x.name)}"></i>`,
    )
    .join('')}</div>`;
  const stageRows = rows
    .map((x, i) => {
      const lift =
        g !== undefined && i === 0
          ? `<div class="craft-cell"><span>이륙</span><b class="${x.accel < g ? 'low' : ''}">${x.accel < g ? '최대 출력으로도 못 뜸' : '뜸'}</b></div>`
          : '';
      return `<li class="craft-stage"><div class="craft-stage-name"><i style="background:${stageFill(i)}"></i><b>${escape(x.name)}</b></div>
<div class="craft-cell"><span>최대 출력 연소</span><b>${f(x.burn, 1)}<small>초</small></b>${meter(x.burn, maxBurn, { tone: 'neutral', label: '연소 시간' })}</div>
${lift}<div class="craft-cell"><span>점화</span>${pips(x.ignitions)}</div></li>`;
    })
    .join('');
  return `<figure class="craft-figure">${rocketSide(sizes, { width: 520, height: 46, payload: !!r.payloads?.length })}<figcaption><span>단별 추진 몫</span></figcaption>${budget}</figure><ul class="craft-stages">${stageRows}</ul>`;
}

function controlsHtml(stage: Stage) {
  const kinds: CommandKind[] = stage.rocket
    ? ['burn', 'separate', ...(stage.rocket.payloads?.length ? (['deploy'] as const) : [])]
    : stage.rules.maneuverBudget > 0
      ? ['push']
      : [];
  const limit = (k: CommandKind) => {
    const n =
      k === 'burn'
        ? (stage.rules.commandLimits?.burn ?? stage.rules.commandLimits?.ignite)
        : stage.rules.commandLimits?.[k];
    if (k === 'separate') return `${n ?? stage.rocket?.parts.length}회`;
    if (k === 'deploy') return `${stage.rocket?.payloads?.length ?? 0}회`;
    return n === undefined ? '제한 없음' : `${n}회`;
  };
  const icon: Partial<Record<CommandKind, string>> = {
    burn: 'engine',
    separate: 'separate',
    deploy: 'sensor',
    push: 'speed',
  };
  const items = [
    stage.rules.launchLimit > 0
      ? `<li>${controlIcon('rocket')}<b>발사</b><span>${stage.rocket ? '처음 출력' : '방향과 세기'}</span></li>`
      : '',
    ...kinds.map(
      (k) =>
        `<li>${controlIcon(icon[k] ?? 'sliders')}<b>${commandNames[k]}</b><span>${limit(k)}</span></li>`,
    ),
  ];
  return `<ul class="briefing-controls">${items.join('')}</ul>`;
}

/** The goal first; medals, craft, bodies and controls one click away (plan v2, 2026-12-03:
 * the first briefing asked a new player to read four tables before the first flight). */
export function briefingHtml(stage: Stage, eyebrow: string) {
  return `<header class="briefing-head"><span class="ui-eyebrow">${escape(eyebrow)}</span><h2 class="ui-h2">${escape(stage.title)}</h2>${stage.description ? `<p class="ui-body">${escape(stage.description)}</p>` : ''}<button id="goal-close" class="ui-btn ghost sm briefing-close" aria-label="브리핑 닫기">${controlIcon('close')}</button></header>
<section class="briefing-section"><h3 class="ui-h3">성공 조건</h3>${missionGoalsHtml(stage)}</section>
<details class="briefing-more"><summary>메달 · 기체 · 천체 · 조작</summary>
<section class="briefing-section"><h3 class="ui-h3">메달</h3><ul class="briefing-medals"><li>${medalBadge('success', true, 36)}<b>성공</b><span>성공 조건을 모두 충족</span></li><li>${medalBadge('budget', true, 36)}<b>예산 안</b><span>${stage.rocket ? '연료' : '추진'}를 90% 이하로 사용</span></li><li>${medalBadge('clean', true, 36)}<b>무손상</b><span>예산 안 + 기체 하중이 한계 미만</span></li></ul></section>
${stage.rocket ? `<section class="briefing-section"><h3 class="ui-h3">기체</h3>${craftHtml(stage)}</section>` : ''}
<section class="briefing-section"><h3 class="ui-h3">천체</h3>${bodiesHtml(stage)}</section>
<section class="briefing-section"><h3 class="ui-h3">조작</h3>${controlsHtml(stage)}</section>
</details>
<footer class="briefing-foot"><button id="briefing-ready" class="ui-btn primary lg">계획 세우기</button></footer>`;
}

const KEY = 'apollo-briefed-v1';
/** First visit to a mission opens the briefing; players can turn auto-open off. */
export function shouldAutoBrief(stageId: string) {
  if (readSaved<boolean>('apollo-briefing-auto', true) === false) return false;
  return !readSaved<string[]>(KEY, []).includes(stageId);
}
export function markBriefed(stageId: string) {
  const seen = readSaved<string[]>(KEY, []);
  if (!seen.includes(stageId)) writeSaved(KEY, [...seen, stageId]);
}
