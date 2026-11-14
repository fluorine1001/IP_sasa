import { issues } from './validation';
import { execute } from '../world/engine';
import { planRegion, orthogonalityWarnings } from './region';
import { planMargin } from './margin';
import type { Stage, RoutePlan } from '../world/types';

/** Explicit publication check of creator-supplied flights, never solution search.
 * No random/simple/nearby launches are generated. The server independently
 * replays the supplied witness against the CURRENT document before release. */
export function manualPublication(stage: Stage, options: { margins?: boolean } = {}) {
  const result = {
    done: true,
    checked: 0,
    total: stage.referencePlans.length,
    referenceWins: 0,
    randomWins: 0,
    simpleWins: [] as string[],
    errors: issues(stage),
    warnings: [] as string[],
    successes: [] as RoutePlan[],
  };
  if (result.errors.length) return result;
  for (const plan of stage.referencePlans) {
    result.checked++;
    if (execute(stage, plan).status === 'won') {
      result.referenceWins++;
      result.successes.push(plan);
      break;
    }
  }
  if (!result.referenceWins)
    result.errors.push(
      '직접 시험 비행에서 목표를 완료한 기록이 필요합니다. 현재 장면으로 다시 시험하세요.',
    );
  // A stage is a puzzle only if a player can reason to it: nudge each value of the winning
  // flight by the precision a player works in; it must still win, or win again after
  // re-aiming the last correction from the record. Otherwise the result is luck.
  else if (options.margins) {
    const region = planRegion(stage, result.successes[0], { stopWhenPassed: true });
    result.warnings.push(...orthogonalityWarnings(stage, result.successes[0]));
    if (region.limited)
      result.errors.push(
        '성공 폭 검사 예산을 넘었습니다. 비행 시간과 예약 수를 줄여 다시 검사하세요.',
      );
    for (const width of region.widths.filter((w) => !w.passed))
      result.errors.push(
        `성공 폭 검사: ${width.label} ${(width.share * 100).toFixed(1)}% — 초기 입력의 연속 성공 폭은 슬라이더 범위의 5% 이상이어야 합니다.`,
      );
    const bad = planMargin(stage, result.successes[0], {
      reaimLast: true,
      calculatedPrecision: true,
      stopAfter: 3,
      maxMilliseconds: 30000,
    }).filter((c) => !c.won);
    if (bad.some((c) => c.timeLimited))
      result.errors.push('흔들림 검사 시간 예산을 넘었습니다. 일부 조작은 확인하지 못했습니다.');
    else if (bad.length)
      result.errors.push(
        `흔들림 검사: ${bad
          .slice(0, 3)
          .map((c) => `${c.knob} ${c.delta}`)
          .join(
            ', ',
          )}에서 검사 예산 안에 성공하는 마지막 수정을 찾지 못했습니다. 이 값 근처의 성공 폭과 후반 조작을 다시 점검하세요.`,
      );
  }
  return result;
}
