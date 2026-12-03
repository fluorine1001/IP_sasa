// Chapter 1 teaching missions, built as stage files: node scripts/chapter1/build.mjs --write
//
// One new control per mission (plan v2, 2026-12-03): 처음 올라가기 teaches the launch burn,
// these two add the next ones — 다시 켜기 (light the engine again and cut it at a time) and
// 옆으로 (turn the nose, then burn). Both use the first mission's planet and rocket so only
// the new idea is new.
import { readFileSync, writeFileSync } from 'node:fs';

const base = JSON.parse(
  readFileSync('data/stages/03932525-ba06-485c-bbe4-b3544c9ca766.json', 'utf8'),
);
const earth = base.bodies[0];
const R = earth.radius;
const C = (value) => ({ kind: 'constant', value });
const M = (metric) => ({ kind: 'metric', metric, targetId: earth.id });
const cmp = (left, operator, value) => ({ kind: 'compare', left, operator, right: C(value) });
const band = (lo, hi) => ({
  kind: 'all',
  children: [cmp(M('altitude'), 'gte', lo), cmp(M('altitude'), 'lte', hi)],
});
const hold = (duration, child) => ({ kind: 'hold', duration, child });
const seq = (...children) => ({ kind: 'sequence', children });

function mission(spec) {
  const s = structuredClone(base);
  return {
    ...s,
    id: spec.id,
    order: spec.order,
    title: spec.title,
    description: spec.description,
    objects: spec.objects ?? [],
    goals: spec.goals.map((g) => ({
      position: { x: 0, y: 0 },
      startTime: 0,
      endTime: spec.maxTime,
      dependsOn: [],
      ...g,
    })),
    rules: {
      ...s.rules,
      maxTime: spec.maxTime,
      timelineDuration: spec.maxTime,
      commandLimits: { ignite: 0, stop: 0, turn: 0, separate: 0, push: 0, ...spec.limits },
    },
    learning: { instruments: [], cues: [], briefing: spec.briefing },
    referencePlans: [spec.reference],
  };
}

export function build(p = {}) {
  const out = [];
  // 2 · 다시 켜기 — stay low for a while, then climb to the high band: one launch burn
  // cannot do both (its peak is in one band or the other), so the engine is lit again.
  out.push(
    mission({
      id: 'b6f2a0c4-1d7e-4a3b-9c58-2e4f7a91d0b3',
      order: 30,
      title: '다시 켜기',
      description: '낮은 띠에서 3초 머문 뒤, 높은 띠까지 올라가 1.5초 머무르세요.',
      briefing:
        '엔진은 껐다가 다시 켤 수 있습니다. 낮은 띠에서 머문 다음 엔진을 다시 켜고, 알맞을 때 끄세요.',
      maxTime: 30,
      limits: { ignite: 2, stop: 2 },
      goals: [
        {
          id: '5b0c9e2a-7f41-4c6d-8a3e-1d2b9f60c7a4',
          title: '낮은 띠에서 3초, 그다음 높은 띠에서 1.5초',
          condition: seq(
            hold(3, band(p.lowLo ?? 0.2, p.lowHi ?? 0.9)),
            hold(1.5, band(p.highLo ?? 1.7, p.highHi ?? 2.5)),
          ),
          display: { targetId: earth.id, min: R + (p.highLo ?? 1.7), max: R + (p.highHi ?? 2.5) },
        },
      ],
      reference: {
        launch: { x: 1, y: 0 },
        launchDv: p.L ?? 0.38,
        impulses: [],
        engineCommands: [
          {
            id: 'r1',
            time: p.T ?? 4.9,
            actorId: 'craft',
            throttle: p.out ?? 0.4,
          },
          { id: 'r2', time: (p.T ?? 4.9) + (p.D ?? 1.5), actorId: 'craft', throttle: 0 },
        ],
      },
    }),
  );
  // 4 · 옆으로 — a gate off to the side: going straight up misses it; the nose is turned
  // first and the engine pushes the way the nose points.
  const a = ((p.gateDeg ?? 35) * Math.PI) / 180,
    rg = R + (p.gateAlt ?? 0.9);
  out.push(
    mission({
      id: 'e3a7c1d9-5b2f-4e8a-b6c4-9d0f2a7e1c35',
      order: 31,
      title: '옆으로',
      description: '곧게 올라가면 닿지 않는 옆쪽 관문을 지나가세요.',
      briefing: '엔진은 기수가 향한 쪽으로 밉니다. 기수를 돌린 다음 엔진을 켜 보세요.',
      maxTime: 30,
      limits: { ignite: 2, stop: 2, turn: 2 },
      objects: [
        {
          id: '7c2e9a41-3f5b-4d8c-a1e6-0b9d4f2c8a57',
          kind: 'gate',
          name: '옆쪽 관문',
          position: { x: Math.cos(a) * rg, y: Math.sin(a) * rg },
          radius: p.gateR ?? 0.4,
          angle: a + Math.PI / 2,
          sensor: 'gravity',
        },
      ],
      goals: [
        {
          id: '2f8d4b1c-6a3e-4c9f-b2d7-8e1a5c0f3b96',
          title: '옆쪽 관문 지나기',
          condition: {
            kind: 'event',
            event: 'gate',
            targetId: '7c2e9a41-3f5b-4d8c-a1e6-0b9d4f2c8a57',
          },
        },
      ],
      reference: {
        launch: { x: 1, y: 0 },
        launchDv: p.L2 ?? 0.35,
        impulses: [],
        engineCommands: [
          { id: 's1', time: p.T2 ?? 1.9, actorId: 'craft', rotate: p.rot ?? 88 },
          { id: 's2', time: (p.T2 ?? 1.9) + 0.7, actorId: 'craft', throttle: 1 },
          { id: 's3', time: (p.T2 ?? 1.9) + 0.7 + (p.D2 ?? 0.8), actorId: 'craft', throttle: 0 },
        ],
      },
    }),
  );
  // 시험장 — two flights with every chip of the rocket open and goals that ask little:
  // a place to try things out (plan v2, decision 2, 2026-12-03: a proper mission, so a
  // try is a recorded flight like any other, never a free rehearsal of another mission).
  const all = { ignite: 8, stop: 8, turn: 8 };
  out.push(
    mission({
      id: 'a91c4e27-0d3b-4f6a-8e15-7b2c9d0e4f61',
      order: 32,
      title: '시험 비행 · 높이',
      description: '2.5–3.5 u 높이에서 2초 머물러 보세요. 칩은 마음대로 써도 됩니다.',
      briefing: '칩을 마음대로 써 보는 비행입니다.',
      maxTime: 60,
      limits: all,
      goals: [
        {
          id: '3e6b1f80-9c2d-4a57-b4e8-1d0c7a2f5e93',
          title: '높이 띠에서 2초 머무르기',
          condition: hold(2, band(2.5, 3.5)),
          display: { targetId: earth.id, min: R + 2.5, max: R + 3.5 },
        },
      ],
      reference: {
        launch: { x: 1, y: 0 },
        launchDv: p.LP ?? 0.64,
        impulses: [],
        engineCommands: [],
      },
    }),
  );
  const orbitBase = JSON.parse(
    readFileSync('data/stages/aefa2afd-1717-4954-9413-a63c077320e8.json', 'utf8'),
  );
  const lap = structuredClone(orbitBase.goals[0]);
  // Any orbit that clears the ground and stays near: a much wider band than the mission's.
  lap.condition.children[0].children[0].right.value = 1.05;
  lap.condition.children[0].children[1].right.value = 4.5;
  const walk = (n) => {
    if (n && typeof n === 'object') {
      if (n.kind === 'compare' && n.left?.metric === 'distance') {
        if (n.operator === 'gte') n.right.value = 1.05;
        if (n.operator === 'lte') n.right.value = 4.5;
      }
      Object.values(n).forEach(walk);
    }
  };
  walk(lap.condition);
  out.push(
    mission({
      id: 'c5d82b19-6e4a-4f03-9a7c-2b8e1f6d0a48',
      order: 33,
      title: '시험 비행 · 궤도',
      description: '땅에 닿지 않는 궤도로 한 바퀴 돌아 보세요. 높이는 상관없습니다.',
      briefing: '칩을 마음대로 써 보는 비행입니다.',
      maxTime: 150,
      limits: all,
      goals: [
        {
          ...lap,
          id: '8b2f0d64-1a7e-4c39-a5d1-6e9c3b0f2a77',
          title: '땅에 닿지 않고 관성으로 한 바퀴',
          display: { targetId: earth.id, min: 1.05, max: 4.5 },
        },
      ],
      reference: structuredClone(orbitBase.referencePlans[0]),
    }),
  );
  return out;
}

if (process.argv.includes('--write'))
  for (const s of build()) {
    writeFileSync(`data/stages/${s.id}.json`, JSON.stringify(s, null, 2) + '\n');
    console.log('1장', s.order, s.title, s.id);
  }
