import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseStage } from '../src/stages/validation';
import { defaultChapters } from '../src/stages/chapters';
import { defaultPlan } from '../src/stages/default-plan';
import { execute } from '../src/world/engine';
import { landingReading, LANDING_TILT } from '../src/world/landing';

const load = (id: string) => parseStage(JSON.parse(readFileSync(`data/stages/${id}.json`, 'utf8')));
const campaign = defaultChapters.flatMap((c) => c.stages).map(load);

// User, 2026-12-01: some missions were won without doing anything, and some looked won but
// were judged failed by a number the player never saw.
describe('캠페인 임무 품질', () => {
  for (const stage of campaign)
    it(`${stage.title}: 처음 계획 그대로는 성공하지 않고, 기준 계획은 성공한다`, () => {
      expect(execute(stage, defaultPlan(stage)).status).not.toBe('won');
      expect(execute(stage, stage.referencePlans[0]).status).toBe('won');
    });

  it('비행 중인 로켓의 처음 계획은 엔진을 끈 채 시작한다', () => {
    const lander = load('919de805-2d96-41aa-b665-3e5a56e7ffc4');
    expect(defaultPlan(lander).launch).toEqual({ x: 0, y: 0 });
  });

  it('기체가 안전하게 내려앉으면 착륙 목표도 성공이다 (숨은 더 엄격한 속력 없음)', () => {
    const stage = load('919de805-2d96-41aa-b665-3e5a56e7ffc4');
    const text = JSON.stringify(stage.goals);
    expect(text).not.toContain('touchdownSpeed');
    expect(text).not.toContain('touchdownTilt');
    expect(text).toContain('touchdownSafe');
    // A touchdown slower than the craft's limit but faster than the old goal's 0.1 wins.
    const plan = structuredClone(stage.referencePlans[0]);
    const stop = plan.engineCommands!.find((c) => c.throttle === 0 && c.at === 'speed')!;
    stop.altitude = 0.08;
    const run = execute(stage, plan);
    expect(run.landed).toBeTruthy();
    expect(run.status).toBe('won');
  });

  it('로켓은 크게 기운 채 닿으면 넘어지고, 착륙으로 치지 않는다', () => {
    const stage = load('919de805-2d96-41aa-b665-3e5a56e7ffc4');
    const body = stage.bodies[0];
    const up = { x: 1, y: 0 },
      at = { x: body.radius, y: 0 };
    const lean = (a: number) => ({ x: Math.cos(a), y: Math.sin(a) });
    expect(
      landingReading(stage, body, at, { x: -0.02, y: 0 }, lean(0.3), 0, 0.12, LANDING_TILT).safe,
    ).toBe(true);
    expect(
      landingReading(stage, body, at, { x: -0.02, y: 0 }, lean(1.0), 0, 0.12, LANDING_TILT).safe,
    ).toBe(false);
    void up;
  });

  it('부스터는 감속 없이 떨어지면 회수되지 않는다', () => {
    const stage = load('828dda53-5ef3-4326-b415-96c2937b8352');
    const plan = structuredClone(stage.referencePlans[0]);
    plan.engineCommands = plan.engineCommands!.filter((c) => !c.id.startsWith('k'));
    expect(execute(stage, plan).status).not.toBe('won');
  });

  it('단을 버리지 않고는 높이 띠에 닿지 않는다', () => {
    const stage = load('8bd96b65-4665-436c-b0da-e691771ac9e0');
    const plan = structuredClone(stage.referencePlans[0]);
    plan.engineCommands = plan.engineCommands!.filter((c) => !c.separate);
    expect(execute(stage, plan).status).not.toBe('won');
  });

  it('제동 중 이미 목표 속력보다 느리면 "속력에서 끄기"가 바로 끈다', () => {
    const stage = load('574342ee-254b-4d13-b91d-dfacceb34a25');
    const plan = structuredClone(stage.referencePlans[0]);
    const stop = plan.engineCommands!.at(-1)!;
    stop.altitude = 0.08;
    plan.engineCommands!.at(-2)!.altitude = 0.06;
    const run = execute(stage, plan);
    expect(run.status).toBe('won');
  });

  it('목표마다 지도에 보이는 표시가 있다(이벤트·관문 목표 제외)', () => {
    for (const stage of campaign)
      for (const goal of stage.goals) {
        const text = JSON.stringify(goal.condition);
        const visual =
          goal.display ||
          goal.marker ||
          /"event"|"goal"|"quantify"|"landed"|"touchdownSafe"|"orbitTurns"|"goalId"|ellipse/.test(
            text,
          );
        expect(visual, `${stage.title} · ${goal.title}`).toBeTruthy();
        expect(text, `${stage.title} · ${goal.title}: 숫자로만 보이는 에너지 목표`).not.toMatch(
          /"metric":"energy","targetId":"[^"]*"\},"operator":"between"/,
        );
      }
  });
});
