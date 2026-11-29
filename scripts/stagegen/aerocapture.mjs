// "대기로 붙잡히기": a probe arrives too fast to stay. Dipping into the upper atmosphere at the
// right depth lets air drag take away just enough speed to be captured into orbit, with no
// braking burn. Too shallow and it flies past; too deep and it burns up or falls.
// Physics: aerocapture / aerobraking.
import {
  server,
  template,
  fresh,
  parseStage,
  execute,
  randomCheck,
  humanCheck,
  saveDraft,
} from './lib.mjs';
const t = await template(9);
const raw = fresh(t, {
  title: '대기로 붙잡히기',
  description: '너무 빠르게 다가오는 탐사선을 엔진 제동 없이 대기에 스쳐 궤도에 붙잡히게 하세요.',
  order: 25,
});
const body = raw.bodies[0];
Object.assign(body, {
  name: '행성 네바',
  radius: 1,
  mu: 0.12,
  estimateMu: 0.12,
  color: '#6f8fb0',
  atmosphere: { height: 0.6, density: 1.2, scaleHeight: 0.15 },
});
const part = raw.rocket.parts[0];
Object.assign(part, {
  name: '탐사선',
  area: Number(process.env.AREA ?? 0.05),
  maxHeat: 3,
  maxQ: 3,
  fuelMass: 0.08,
  thrust: Number(process.env.THRUST ?? 0.05),
});
const VY = Number(process.env.VY ?? 0.09);
raw.spawn = { placed: true, position: { x: 6, y: 0 }, velocity: { x: -0.25, y: VY } };
raw.rules = {
  ...raw.rules,
  launchLimit: 0,
  maneuverBudget: 0,
  maxTime: 60,
  timelineDuration: 30,
  commandLimits: { ignite: 1, stop: 1, turn: 1, separate: 0, deploy: 0, push: 0 },
};
raw.camera = { x: 1.5, y: 0, zoom: 70 };
raw.audit = { ...(raw.audit ?? {}), timeLimit: 60, samples: 256 };
const B = body.id;
const cmp = (metric, op, v) => ({
  kind: 'compare',
  left: { kind: 'metric', metric, targetId: B },
  operator: op,
  right: { kind: 'constant', value: v },
});
raw.goals = [
  {
    ...t.goals[0],
    title: '대기를 스친 뒤 알맞은 크기의 궤도에 붙잡히기',
    condition: {
      kind: 'hold',
      duration: 1,
      child: {
        kind: 'all',
        children: [
          cmp('energy', 'lt', Number(process.env.EHI ?? -0.022)),
          cmp('energy', 'gt', Number(process.env.ELO ?? -0.04)),
          cmp('distance', 'gte', 1.7),
          cmp('radialSpeed', 'gt', 0),
        ],
      },
    },
    endTime: 60,
  },
];
delete raw.goals[0].display;
delete raw.goals[0].outcome;
raw.learning = {
  instruments: [
    {
      id: 'low',
      label: '가장 낮게 내려간 높이',
      value: { kind: 'metric', metric: 'altitude', targetId: B },
      when: {
        kind: 'compare',
        left: { kind: 'metric', metric: 'time', targetId: '' },
        operator: 'gte',
        right: { kind: 'constant', value: 0 },
      },
      summary: 'min',
      range: {
        min: 0.2,
        max: 0.45,
        below: '너무 깊이(타거나 추락)',
        inside: '알맞게 스침',
        above: '너무 얕게(그냥 지나감)',
      },
    },
  ],
  cues: [],
  briefing:
    '이 탐사선은 너무 빨라서 그대로는 행성을 지나쳐 버리고, 제동할 연료도 없습니다. 대기 윗부분을 스치면 공기 저항이 속도를 덜어 줍니다. 너무 얕으면 그냥 지나가고, 너무 깊으면 타거나 떨어집니다. 처음의 짧은 분사 하나로 지나가는 높이를 바꿔 가며, 가장 낮게 내려간 높이를 비교하세요.',
};
const HEAD = Number(process.env.HEAD ?? 90);
const mk = (L) => ({
  impulses: [],
  launch: { x: 0, y: 0 },
  engineCommands: [
    { id: 'a0', time: 0, actorId: 'craft', heading: { frame: 'outward', angle: HEAD } },
    { id: 'a1b', time: 0.6, actorId: 'craft', throttle: 1 },
    { id: 'a1', time: 0.61, actorId: 'craft', throttle: 0, at: 'after', ref: 'a1b', delay: L },
  ],
});
raw.referencePlans = [mk(0.01)];
const s = parseStage(structuredClone(raw));
const res = [];
for (let m = 0.15; m <= 0.35; m += 0.005) {
  const r = execute(s, mk(+m.toFixed(3)), true);
  let low = 1e9;
  for (const f of r.frames) low = Math.min(low, Math.hypot(f.position.x, f.position.y) - 1);
  res.push(`${m.toFixed(3)}:${r.status === 'won' ? 'W' : r.reason?.slice(0, 6)}:${low.toFixed(2)}`);
}
console.log(res.join('  '));
const wins = res.filter((x) => x.includes(':W:')).map((x) => +x.split(':')[0]);
if (!wins.length) {
  await server.close();
  process.exit(1);
}
const M = wins[Math.floor(wins.length / 2)];
raw.referencePlans = [mk(M)];
console.log('ref', M);
console.log('random', randomCheck(raw));
console.log('human', humanCheck(raw));
console.log(await saveDraft(raw, '/tmp/drafts5'));
await server.close();
