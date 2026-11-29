// "처음 올라가기": one launch burn, the craft coasts up into a height band and lingers at its
// top. Physics: how high a vertical throw goes depends on its speed (energy).
import {
  server,
  template,
  fresh,
  grid,
  central,
  randomCheck,
  humanCheck,
  saveDraft,
} from './lib.mjs';
const t = await template(2);
const raw = fresh(t, {
  title: '처음 올라가기',
  description: '로켓을 곧게 올려 표시된 높이 띠에 3초 동안 머무르세요.',
  order: 22,
});
const body = raw.bodies[0].id;
const [lo, hi] = [1.0, 1.6]; // altitude above the surface
raw.learning = {
  briefing:
    '위로 던진 공처럼, 로켓도 엔진을 끄면 점점 느려지다 가장 높은 곳에서 잠깐 멈추고 다시 떨어집니다. 발사 연소를 길게 할수록 더 높이 올라갑니다. 가장 높은 곳이 표시된 띠 안에 오도록 발사 연소만 바꿔 보세요.',
  instruments: [
    {
      id: 'peak',
      label: '가장 높이 올라간 곳',
      value: { kind: 'metric', metric: 'altitude', targetId: body },
      when: {
        kind: 'compare',
        left: { kind: 'metric', metric: 'time', targetId: body },
        operator: 'gte',
        right: { kind: 'constant', value: 0 },
      },
      summary: 'max',
      range: {
        min: lo,
        max: hi,
        below: '띠까지 못 올라감',
        inside: '띠 안에 도달',
        above: '띠보다 높이 올라감',
      },
    },
  ],
  cues: [],
};
raw.goals = [
  {
    ...t.goals[0],
    title: '높이 띠 안에서 3초 머무르기',
    condition: {
      kind: 'hold',
      duration: 3,
      child: {
        kind: 'all',
        children: [
          {
            kind: 'compare',
            left: { kind: 'metric', metric: 'altitude', targetId: body },
            operator: 'gte',
            right: { kind: 'constant', value: lo },
          },
          {
            kind: 'compare',
            left: { kind: 'metric', metric: 'altitude', targetId: body },
            operator: 'lte',
            right: { kind: 'constant', value: hi },
          },
        ],
      },
    },
    display: { targetId: body, min: raw.bodies[0].radius + lo, max: raw.bodies[0].radius + hi },
    endTime: 30,
  },
];
delete raw.goals[0].outcome;
raw.rules = {
  ...raw.rules,
  maxTime: 30,
  timelineDuration: 20,
  commandLimits: { ignite: 1, stop: 1, turn: 1, separate: 0, push: 0 },
};
const axes = { V: Array.from({ length: 81 }, (_, i) => +(0.2 + i * 0.005).toFixed(3)) };
const make = ({ V }) => ({ impulses: [], launch: { x: 1, y: 0 }, launchDv: V, engineCommands: [] });
const wins = grid(raw, make, axes);
console.log('wins', wins.map((w) => w.at.V).join(' '));
const c = central(wins, axes);
raw.referencePlans = [c.plan];
console.log('ref', c.at, 'room', c.room);
console.log('random', randomCheck(raw));
console.log('human', humanCheck(raw));
console.log(await saveDraft(raw, '/tmp/drafts2'));
await server.close();
