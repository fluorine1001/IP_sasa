import { expect, it } from 'vitest';
import { savedBases } from '../src/editor/generator/saved-bases';
import { varySavedBase } from '../src/editor/generator/saved-variants';
import { generateCandidates } from '../src/editor/generator/generate';
import {
  validateRequest,
  type GenerationReport,
  type GenerationRequest,
} from '../src/editor/generator/protocol';
import { execute } from '../src/world/engine';
import { parseStage } from '../src/stages/validation';

const initial = JSON.stringify(savedBases);
const request: GenerationRequest = {
  source: 'saved',
  kind: 'varied',
  count: 6,
  seed: 7,
  margin: 'wide',
};
let first: GenerationReport;
function generated(input: GenerationRequest = request) {
  let final: GenerationReport;
  for (const report of generateCandidates(input)) final = report;
  return final!;
}
const batch = () => (first ??= generated());

it('기존 기본 임무의 목표·기체를 읽고 사본만 만들며 그림과 조건의 경계를 함께 바꾼다', () => {
  expect(savedBases.length).toBeGreaterThanOrEqual(14);
  expect(savedBases.some((base) => base.track === 'tutorial')).toBe(false);
  const base = savedBases.find((b) => b.order === 1)!;
  const { stage } = varySavedBase(base, 7, 0)!;
  parseStage(stage);
  expect(stage.id).not.toBe(base.id);
  expect(stage.published).toBe(false);
  expect(stage.rocket).toEqual(base.rocket);
  expect(stage.goals.map((g) => g.id)).toEqual(base.goals.map((g) => g.id));
  expect(stage.goals[0].condition).not.toEqual(base.goals[0].condition);
  expect(stage.objects[0].points).not.toEqual(base.objects[0].points);
  expect(stage.goals[0].display).not.toEqual(base.goals[0].display);
  const region = stage.goals[0].display!,
    radius = stage.bodies[0].radius;
  const altitudeBounds: number[] = [];
  const visit = (value: unknown): void => {
    if (!value || typeof value !== 'object') return;
    const node = value as Record<string, any>;
    if (node.kind === 'compare' && node.left?.metric === 'altitude')
      altitudeBounds.push(node.right.value);
    Object.values(node).forEach((v) => (Array.isArray(v) ? v.forEach(visit) : visit(v)));
  };
  visit(stage.goals[0].condition);
  expect(region.min - radius).toBeCloseTo(altitudeBounds[0]);
  expect(region.max - radius).toBeCloseTo(altitudeBounds[1]);
  expect(JSON.stringify(savedBases)).toBe(initial);
});

it('성공한 여섯 후보는 원본이 모두 다르고 태양·블랙홀·다단 귀환 등 서로 다른 구조를 유지한다', () => {
  const report = batch();
  expect(report.done).toBe(true);
  expect(report.candidates).toHaveLength(6);
  expect(new Set(report.candidates.map((c) => c.basis!.id)).size).toBe(6);
  expect(report.candidates.some((c) => c.stage.bodies.some((b) => b.kind === 'black-hole'))).toBe(
    true,
  );
  expect(report.candidates.some((c) => c.stage.bodies.some((b) => b.kind === 'star'))).toBe(true);
  expect(report.candidates.some((c) => (c.stage.rocket?.parts.length ?? 0) > 1)).toBe(true);
  for (const c of report.candidates) {
    const base = savedBases.find((b) => b.id === c.basis!.id)!;
    expect(c.stage.id).not.toBe(base.id);
    expect(c.stage.bodies).toEqual(base.bodies);
    expect(c.stage.rocket).toEqual(base.rocket);
    expect(c.basis!.changes.length).toBeGreaterThanOrEqual(2);
    expect(Number.isFinite(c.basis!.originalScore)).toBe(true);
    expect(Number.isFinite(c.assessment.score)).toBe(true);
    for (const method of c.methods) expect(execute(c.stage, method.plan).status).toBe('won');
    expect(execute(c.stage, { launch: { x: 0, y: 0 }, impulses: [] }).status).not.toBe('won');
    expect(c.stage.goals.length).toBe(base.goals.length);
    if (!base.launchBodyId) expect(c.stage.spawn).toEqual(base.spawn);
  }
  expect(JSON.stringify(savedBases)).toBe(initial);
}, 180000);

it('다음 묶음에서는 직전 원본을 뒤로 보내 새 임무 구조를 먼저 찾는다', () => {
  const oldIds = batch().candidates.map((c) => c.basis!.id);
  const next = generated({ ...request, seed: 8, count: 3, recentBases: oldIds });
  expect(next.candidates).toHaveLength(3);
  expect(
    next.candidates.filter((c) => !oldIds.includes(c.basis!.id)).length,
  ).toBeGreaterThanOrEqual(2);
}, 180000);

it('특정 원본의 여러 변형은 단순 회전 외의 목표 수치가 다르며 고정 번호는 같은 조건을 재현한다', () => {
  const base = savedBases.find((b) => b.order === 1)!;
  const input = { ...request, baseId: base.id, count: 2 };
  const first = generated(input),
    second = generated(input);
  expect(first.candidates).toHaveLength(2);
  expect(new Set(first.candidates.map((c) => c.fingerprint)).size).toBe(2);
  expect(first.candidates[0].stage.goals).not.toEqual(first.candidates[1].stage.goals);
  expect(first.candidates.map((c) => c.fingerprint)).toEqual(
    second.candidates.map((c) => c.fingerprint),
  );
  expect(first.candidates.map((c) => c.stage.id)).not.toEqual(
    second.candidates.map((c) => c.stage.id),
  );
  expect(JSON.stringify(savedBases)).toBe(initial);
}, 180000);

it('기본 임무 모드는 원본 조건을 우선하고 기존 생성 모드의 임무·난이도·숙달 선택은 유지한다', () => {
  const saved = validateRequest({
    ...request,
    difficulty: 'easy',
    mastery: { groups: 4, perGroup: 3 },
  });
  expect(saved.mastery).toBeUndefined();
  expect(saved.count).toBe(6);
  expect(
    validateRequest({ ...request, source: 'templates', kind: 'free-return', planetCount: 2 }).kind,
  ).toBe('free-return');
  expect(() => generated({ ...request, baseId: 'missing-stage' })).toThrow('기준 임무');
  expect(() => validateRequest({ ...request, count: 0 })).toThrow('1~12');
});

it('배포 제작소가 읽어 온 원본 기록을 사용하며 번들의 이전 기준으로 되돌아가지 않는다', () => {
  const base = structuredClone(savedBases.find((b) => b.order === 1)!);
  base.title = '서버의 최신 기본 임무';
  const report = generated({ ...request, count: 1, baseId: base.id, basisStages: [base] });
  expect(report.candidates).toHaveLength(1);
  expect(report.candidates[0].basis!.title).toBe(base.title);
  expect(
    execute(report.candidates[0].stage, report.candidates[0].stage.referencePlans[0]).status,
  ).toBe('won');
  expect(JSON.stringify(savedBases)).toBe(initial);
}, 180000);
