// "검은 별의 중력 우물" redesigned: a long ellipse around a black hole and one small push.
// Pushed at the far point it cannot escape; pushed at the closest point, where the craft is
// fastest, the same push is enough. Physics: the Oberth effect (energy gain = v · Δv).
import { server, parseStage, execute, randomCheck, humanCheck, saveDraft } from './lib.mjs';
import { readFile } from 'node:fs/promises';
const F = 'data/stages/4b8dc121-43af-4bdc-8eb7-7d3351e8ca93.json';
const raw = JSON.parse(await readFile(F, 'utf8'));
const bh = raw.bodies[0];
const RA = 4,
  RP = Number(process.env.RP ?? 0.8);
const a = (RA + RP) / 2;
const vApo = Math.sqrt(bh.mu * (2 / RA - 1 / a));
raw.bodies = [bh];
raw.objects = [];
delete raw.launchBodyId;
raw.spawn = { placed: true, position: { x: RA, y: 0 }, velocity: { x: 0, y: vApo } };
const BUDGET = Number(process.env.BUDGET ?? 0.25);
raw.rules = {
  ...raw.rules,
  launchLimit: 0,
  maneuverBudget: BUDGET,
  maxTime: 60,
  timelineDuration: 30,
  commandLimits: { ignite: 0, stop: 0, turn: 0, separate: 0, deploy: 0, push: 1 },
};
raw.description =
  '블랙홀을 길게 도는 탐사선이 단 한 번의 작은 추진으로 중력 우물을 벗어나게 하세요. 검은 경계 안으로 들어가면 돌아올 수 없습니다.';
raw.learning = {
  instruments: [],
  cues: [],
  briefing:
    '추진 예산은 멀리서 쓰면 블랙홀을 벗어나기에 턱없이 모자랍니다. 같은 추진이라도 가장 빠를 때, 곧 블랙홀에 가장 가까이 지날 때 쓰면 훨씬 많은 에너지를 얻습니다(오베르트 효과). 밀 순간과 세기를 바꿔 가며 멀어지다 돌아오는지, 끝까지 멀어지는지 비교하세요.',
};
const hold = {
  kind: 'hold',
  duration: 0.5,
  child: {
    kind: 'all',
    children: [
      {
        kind: 'compare',
        left: { kind: 'metric', metric: 'distance', targetId: bh.id },
        operator: 'gte',
        right: { kind: 'constant', value: 8 },
      },
      {
        kind: 'compare',
        left: { kind: 'metric', metric: 'energy', targetId: bh.id },
        operator: 'gt',
        right: { kind: 'constant', value: 0 },
      },
      {
        kind: 'compare',
        left: { kind: 'metric', metric: 'radialSpeed', targetId: bh.id },
        operator: 'gt',
        right: { kind: 'constant', value: 0 },
      },
    ],
  },
};
raw.goals = [
  {
    ...raw.goals[0],
    title: '한 번의 추진으로 블랙홀의 중력 우물 벗어나기',
    condition: hold,
    endTime: 60,
    display: undefined,
  },
];
delete raw.goals[0].display;
delete raw.goals[0].outcome;
raw.camera = { x: 1.5, y: 0, zoom: 95 };
const mk = (m) => ({
  impulses: [
    {
      id: 'p1',
      time: 1,
      vector: { x: 0, y: 0 },
      heading: { frame: 'prograde', angle: 0 },
      magnitude: m,
      at: 'periapsis',
    },
  ],
  launch: { x: 0, y: 0 },
});
raw.referencePlans = [mk(0.1)];
const s = parseStage(structuredClone(raw));
const wins = [];
for (let m = 0.05; m <= BUDGET + 1e-9; m += 0.005)
  if (execute(s, mk(+m.toFixed(3)), true).status === 'won') wins.push(+m.toFixed(3));
console.log('periapsis push wins', wins.join(' '));
// At the far point (apoapsis) the full budget must not be enough.
const apo = {
  impulses: [
    {
      id: 'p1',
      time: 1,
      vector: { x: 0, y: 0 },
      heading: { frame: 'prograde', angle: 0 },
      magnitude: BUDGET,
      at: 'apoapsis',
    },
  ],
  launch: { x: 0, y: 0 },
};
console.log('apoapsis full budget', execute(s, apo, true).status);
if (!wins.length) {
  await server.close();
  process.exit(1);
}
const M = wins[Math.floor(wins.length * 0.6)];
raw.referencePlans = [mk(M)];
console.log('ref', M);
console.log('random', randomCheck(raw));
console.log('human', humanCheck(raw));
console.log(await saveDraft(raw, '/tmp/drafts3'));
await server.close();
