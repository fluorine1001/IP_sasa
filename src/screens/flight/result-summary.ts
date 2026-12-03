import { goalMiss } from '../../world/goal-miss';
import { nameOf } from '../../world/blackbox';
import { LANDING_TILT, landingBounds, lowestAfterPeak } from '../../world/landing';
import { objectiveGoals } from '../../world/goals';
import { planChanges } from '../../world/plan-diff';
import { escape } from '../../app/core';
import { withUnit } from '../../app/units';
import { metrics } from '../../world/metrics';
import { medalBadge, missFigure } from '../../ui/figures';
import { goalGaugesHtml } from './goal-gauges';
import { type Miss } from '../../world/miss';
import { plannedChanges } from '../../world/plan-preview';
import type { Stage, Run, RoutePlan } from '../../world/types';

/** Optional recognition: a generous 90% fuel/impulse budget, never part of mission completion. */
export function flightMedals(stage: Stage, run: Run) {
  const initial =
    stage.rocket?.parts.reduce((sum, p) => sum + p.fuelMass, 0) ?? stage.rules.maneuverBudget;
  const used =
    stage.rocket && run.rocket
      ? stage.rocket.parts.reduce(
          (sum, p, i) =>
            sum +
            p.fuelMass -
            (run.detached.find((a) => a.id === p.id)?.fuel ?? run.rocket!.fuel[i] ?? 0),
          0,
        )
      : run.used;
  const success = run.status === 'won';
  const budget = success && used <= initial * 0.9 + 1e-8;
  const clean = budget && (run.peakLoad ?? Infinity) < 1;
  return { success, budget, clean, used, initial };
}

/** One short stamp word for how the flight ended. */
const wantsLanding = (stage: Stage) =>
  /"(landed|touchdown\w*|landingSpeed)"/.test(JSON.stringify(stage.goals)) ||
  stage.objects.some((o) => o.kind === 'landing-site');
function stamp(stage: Stage, run: Run): { text: string; tone: 'good' | 'bad' | 'neutral' } {
  const r = run.reason;
  if (run.status === 'won') return { text: '임무 완료', tone: 'good' };
  if (run.status === 'aborted' || r === '비행 중단') return { text: '비행 중단', tone: 'neutral' };
  if (run.impact || r.includes('착륙 한계') || r.includes('옆미끄러짐'))
    return r.includes('충돌했습니다')
      ? { text: '충돌', tone: 'bad' }
      : wantsLanding(stage)
        ? { text: '착륙 실패', tone: 'bad' }
        : { text: '추락', tone: 'bad' };
  if (r.includes('과열')) return { text: '과열', tone: 'bad' };
  if (r.includes('구조')) return { text: '구조 손상', tone: 'bad' };
  if (r.includes('충돌')) return { text: '충돌', tone: 'bad' };
  if (r.includes('탐사 범위')) return { text: '범위 이탈', tone: 'bad' };
  if (r.includes('시간')) return { text: '시간 초과', tone: 'neutral' };
  if (r.includes('예약')) return { text: '예약 실패', tone: 'bad' };
  return { text: '비행 종료', tone: 'neutral' };
}

/** Observations from an already finished flight, not a forecast. */
export function resultSummary(
  stage: Stage,
  run: Run,
  previous?: RoutePlan,
  options: {
    hasNext?: boolean;
    /** "다음 훈련" in a lesson; "다음 임무" otherwise. */
    nextLabel?: string;
    attempt?: number;
    miss?: Miss;
    /** The previous flight's miss, shown beside this one when it is about the same goal. */
    previousMiss?: Miss;
    /** The player's own probes: this flight's value beside the previous flight's. */
    probes?: { label: string; now: string; before?: string }[];
  } = {},
) {
  const seal = stamp(stage, run);

  // Goals the flight did not reach lead with how close it came.
  const goalRows = objectiveGoals(stage).map((g) => {
    const progress = run.goals[g.id];
    const near = !progress?.complete ? goalMiss(progress) : undefined;
    const unit = metrics[near?.metric ?? '']?.unit;
    const target = near
      ? `${escape(metrics[near.metric]?.label ?? near.metric)} ${withUnit(near.target.toFixed(2), unit)} ${['gte', 'gt'].includes(near.operator) ? '이상' : ['lte', 'lt'].includes(near.operator) ? '이하' : ''}`
      : '';
    return {
      done: !!progress?.complete,
      html: `<li class="${progress?.complete ? 'done' : 'open'}"><span class="goal-check" aria-hidden="true">${progress?.complete ? '✓' : ''}</span><span>${escape(g.title)}</span>${progress?.complete ? '' : `<div class="result-goal-gauges">${goalGaugesHtml(stage, g, progress, 'best')}</div>`}</li>`,
    };
  });

  const part = stage.rocket?.parts[run.rocket?.partIndex ?? 0];
  const bounds = landingBounds(stage, part?.maxLandingSpeed ?? 0.18);
  const n = run.touchdownNormalSpeed,
    t = run.touchdownTangentialSpeed;
  let measure = '';
  const landsSomewhere = objectiveGoals(stage).some((g) =>
    /landing|착륙|정착|내려/.test(JSON.stringify(g.condition) + g.title),
  );
  if (run.status !== 'won' && n === undefined && landsSomewhere && run.reason !== '비행 중단') {
    // It never came down: how low it got after its highest point, a fact to steer by.
    const low = lowestAfterPeak(stage, run);
    if (low !== undefined)
      measure = `<div class="result-measure"><span>닿지 못함 · 가장 낮을 때</span><b>${low.toFixed(2)}<small> u 위</small></b></div>`;
  }
  const tiltLimit = part?.maxLandingTilt ?? LANDING_TILT;
  if (
    run.status !== 'won' &&
    run.touchdownTilt !== undefined &&
    run.rocket &&
    run.touchdownTilt > tiltLimit + 1e-8 &&
    run.reason.includes('기울어진')
  ) {
    // Tipped over: the lean is the number that failed, not a speed that was within limits.
    const deg = (x: number) => Math.round((x * 180) / Math.PI);
    measure = `<div class="result-measure"><span>닿을 때 기울기</span><b>${deg(run.touchdownTilt)}°<small> / 한계 ${deg(tiltLimit)}°</small></b><meter min="0" max="1.5" low="0.99" high="1" optimum="0" value="${Math.min(1.5, run.touchdownTilt / tiltLimit)}"></meter></div>`;
  } else if (
    run.status !== 'won' &&
    n !== undefined &&
    t !== undefined &&
    // A soft touchdown in a mission that is not about landing is not why it failed (it ran
    // out of time with the craft back on the ground): the goal's own reading says more.
    (wantsLanding(stage) || n / bounds.normal > 1 || t / bounds.tangent > 1)
  ) {
    const normalWorse = n / bounds.normal >= t / bounds.tangent;
    const value = normalWorse ? n : t,
      limit = normalWorse ? bounds.normal : bounds.tangent;
    measure = `<div class="result-measure"><span>${normalWorse ? '수직 속도' : '옆미끄럼'}</span><b>${value.toFixed(2)}<small> / 한계 ${limit.toFixed(2)} u/s</small></b><meter min="0" max="1.5" low="0.99" high="1" optimum="0" value="${Math.min(1.5, value / limit)}"></meter></div>`;
  } else if (run.status !== 'won' && run.rocket && part && /과열|구조/.test(run.reason)) {
    const isHeat = run.reason.includes('과열');
    const value = isHeat ? run.rocket.heat : run.rocket.stress;
    const limit = isHeat ? part.maxHeat : 0.2;
    measure = `<div class="result-measure"><span>${isHeat ? '기체 열' : '누적 공기힘'}</span><b>${value.toFixed(2)}<small> / 한계 ${limit.toFixed(2)}</small></b><meter min="0" max="1.5" low="0.99" high="1" optimum="0" value="${Math.min(1.5, value / limit)}"></meter></div>`;
  }

  const m = run.status !== 'won' ? options.miss : undefined;
  const before =
    m && options.previousMiss && options.previousMiss.targetName === m.targetName
      ? options.previousMiss
      : undefined;
  // Which way it was off, in words, beside the same fact from the flight before. Signed
  // facts are what let a player choose the next change; the game never picks it for them.
  const side = (d: number, more: string, less: string, unit: string) =>
    Math.abs(d) < 5e-4 ? '맞음' : `${Math.abs(d).toFixed(2)}${unit} ${d > 0 ? more : less}`;
  const row = (label: string, now: string, then?: string) =>
    `<div class="miss-row"><span>${label}</span><b>${now}</b>${then !== undefined ? `<i>직전 ${then}</i>` : ''}</div>`;
  const missRows = m
    ? [
        m.late !== undefined
          ? row(
              '도착',
              side(m.late, '늦음', '이름', '초'),
              before?.late !== undefined ? side(before.late, '늦음', '이름', '초') : undefined,
            )
          : '',
        m.craftHeight !== undefined && m.targetHeight !== undefined
          ? row(
              '높이',
              side(m.craftHeight - m.targetHeight, '높음', '낮음', ' u'),
              before?.craftHeight !== undefined && before.targetHeight !== undefined
                ? side(before.craftHeight - before.targetHeight, '높음', '낮음', ' u')
                : undefined,
            )
          : '',
        m.craftSpeed !== undefined && m.targetSpeed !== undefined && m.targetSpeed > 1e-6
          ? row(
              '속력',
              side(m.craftSpeed - m.targetSpeed, '빠름', '느림', ' u/s'),
              before?.craftSpeed !== undefined && before.targetSpeed !== undefined
                ? side(before.craftSpeed - before.targetSpeed, '빠름', '느림', ' u/s')
                : undefined,
            )
          : '',
        row(
          '가장 가까울 때',
          `${m.gap.toFixed(2)} u 떨어짐`,
          before ? `${before.gap.toFixed(2)} u` : undefined,
        ),
      ].join('')
    : '';
  const missBlock = m
    ? `<section class="result-miss"><h3>${escape(m.targetName)}에서 빗나간 쪽</h3><div class="result-miss-body">${missFigure(m.outward, m.ahead, Math.max(m.targetRadius, 1e-3), 132, before)}<div class="result-miss-text">${missRows}</div></div></section>`
    : '';
  // The last planned change before the moment it went wrong (closest pass, or contact): a
  // fact about order, with a button that opens it. It does not say what to change.
  const moment =
    run.status === 'won' || run.reason === '비행 중단'
      ? undefined
      : (m?.time ??
        run.frames?.find((f) => f.status === 'impact' || f.status === 'failed')?.time ??
        run.time);
  const lastChange =
    moment === undefined
      ? undefined
      : plannedChanges(run.initialPlan ?? run.plan, stage)
          .filter((c) => c.id !== 'launch' && c.time <= moment + 1e-9)
          .at(-1);
  const lastLine = lastChange
    ? `<p class="result-last"><span>그 전 마지막 예약</span><b>${escape(lastChange.label)}</b><i>${(moment! - lastChange.time).toFixed(1)}초 전</i><button id="result-fix" data-fix="${escape(lastChange.id)}">열기</button></p>`
    : '';
  // Reservations the flight never reached: a fact that often explains a flat result.
  const unfired = Object.entries(run.blackbox ?? {}).length
    ? ((run.initialPlan ?? run.plan).engineCommands
        ?.filter((c) => !run.blackbox?.[c.id] && !run.applied.has(c.id))
        .map((c) => nameOf(stage, c.id)) ?? [])
    : [];
  const unfiredLine = unfired.length
    ? `<p class="result-unfired">실행되지 않은 예약 · ${unfired.map(escape).join(', ')}</p>`
    : '';
  const medals = flightMedals(stage, run);
  const medalRow =
    run.status === 'won'
      ? `<div class="result-medals" aria-label="성공 메달">${[
          ['성공', medals.success],
          ['예산 안', medals.budget],
          ['무손상', medals.clean],
        ]
          .map(
            ([label, on], i) =>
              `<span class="medal ${on ? 'on' : 'off'}">${medalBadge((['success', 'budget', 'clean'] as const)[i], !!on, 26)}${label}</span>`,
          )
          .join('')}</div>`
      : '';

  const share = medals.initial > 0 ? Math.min(1, medals.used / medals.initial) : 0;
  // Fuel used only matters for the budget medal, so only on a success; the attempt count is
  // already on the records button.
  const stats =
    run.status === 'won'
      ? `<dl class="result-stats"><div><dt>${stage.rocket ? '연료 사용' : '추진 사용'}</dt><dd>${Math.round(share * 100)}%</dd></div></dl>`
      : '';

  const changes = previous
    ? planChanges(previous, run.initialPlan ?? run.plan, (id) => nameOf(stage, id))
    : [];
  // On a retry, what changed since the last flight; nothing to say on the first.
  const change = !previous
    ? ''
    : changes.length === 0
      ? '직전과 같은 계획'
      : changes.length === 1
        ? `바꾼 점 · ${changes[0].label} ${changes[0].before} → ${changes[0].after}`
        : `바꾼 점 ${changes.length}가지`;

  // The reason line only adds information beyond the stamp.
  const cause = run.status === 'won' || run.reason === '비행 중단' ? '' : run.reason;

  const actions = `<div class="result-actions">${run.status === 'won' && options.hasNext ? `<button id="result-next" class="primary">${options.nextLabel ?? '다음 임무'}</button>` : ''}<button id="result-retry" class="${run.status === 'won' && options.hasNext ? '' : 'primary'}">다시 발사 <kbd>R</kbd></button><button id="result-edit">계획으로</button><button id="result-moment">이 순간 보기</button></div>`;
  // A flight stopped by hand has nothing to analyse: stamp and actions only.
  if (run.status === 'aborted')
    return `<button id="result-close" aria-label="결과 닫기">×</button><div class="result-stamp ${seal.tone}">${escape(seal.text)}</div>${actions}`;
  return `<button id="result-close" aria-label="결과 닫기">×</button><div class="result-stamp ${seal.tone}">${escape(seal.text)}</div>${cause ? `<p class="result-cause">${escape(cause)}</p>` : ''}${measure}${missBlock}${lastLine}${unfiredLine}${goalRows.length > 1 || run.status !== 'won' ? `<ul class="result-goals">${goalRows.map((g) => g.html).join('')}</ul>` : ''}${medalRow}${probeTable(options.probes)}${stats}${change ? `<p class="result-change">${escape(change)}</p>` : ''}${actions}`;
}

/** 내 관측: the numbers the player chose to watch, this flight and the one before. */
function probeTable(rows?: { label: string; now: string; before?: string }[]) {
  if (!rows?.length) return '';
  return (
    `<section class="result-probes"><h3>내 관측</h3><ul>` +
    rows
      .map(
        (r) =>
          `<li><span class="probe-name">${escape(r.label)}</span><span class="probe-values"><b>${r.now}</b>${r.before !== undefined ? `<span class="before">직전 ${r.before}</span>` : ''}</span></li>`,
      )
      .join('') +
    '</ul></section>'
  );
}
