// "달을 돌아 돌아오기": launch past the Moon and let its pull swing the craft back toward
// Earth with no engine at all. Physics/history: the free-return trajectory (Apollo 13).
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
const t = await template(6);
const raw = fresh(t, {
  title: '달을 돌아 돌아오기',
  description: '엔진 없이 달의 중력만으로 방향을 돌려 지구 가까이로 되돌아오세요.',
  order: 24,
});
const earth = raw.bodies[0].id,
  moon = raw.bodies[1].id;
raw.objects = [];
raw.rules = {
  ...raw.rules,
  maxTime: 60,
  timelineDuration: 60,
  maneuverBudget: 0,
  commandLimits: { ...(raw.rules.commandLimits ?? {}), push: 0 },
};
const near = (id, op, v) => ({
  kind: 'compare',
  left: { kind: 'metric', metric: 'distance', targetId: id },
  operator: op,
  right: { kind: 'constant', value: v },
});
const g0 = t.goals[0];
raw.goals = [
  {
    ...g0,
    id: g0.id,
    title: '달 가까이(0.6 u 안)를 지나기',
    condition: near(moon, 'lte', 0.6),
    dependsOn: [],
    endTime: 60,
  },
  {
    ...g0,
    id: t.goals[1].id,
    title: '그 뒤 지구 대기 가까이(지구 위 0.3 u 안)로 돌아오기',
    condition: {
      kind: 'all',
      children: [
        near(earth, 'lte', raw.bodies[0].radius + 0.3),
        {
          kind: 'compare',
          left: { kind: 'metric', metric: 'radialSpeed', targetId: earth },
          operator: 'lt',
          right: { kind: 'constant', value: 0 },
        },
      ],
    },
    dependsOn: [g0.id],
    endTime: 60,
  },
];
for (const g of raw.goals) {
  delete g.display;
  delete g.outcome;
}
raw.goalMode = 'all';
// Free returns are many (that is why Apollo 13 could use one); random launches hit one
// slightly more often than the usual 1 % bar, so this mission allows 2 %.
raw.audit = { ...(raw.audit ?? {}), maxPassRate: 0.02 };
raw.learning = {
  instruments: [
    {
      id: 'moon',
      label: '달에 가장 가까웠던 거리',
      value: { kind: 'metric', metric: 'distance', targetId: moon },
      when: {
        kind: 'compare',
        left: { kind: 'metric', metric: 'time', targetId: '' },
        operator: 'gte',
        right: { kind: 'constant', value: 0 },
      },
      summary: 'min',
      range: {
        min: 0.2,
        max: 0.6,
        below: '너무 가까움',
        inside: '달이 길을 꺾을 거리',
        above: '멀리 지나감',
      },
    },
  ],
  cues: [],
  briefing:
    '고장 난 아폴로 13호는 엔진을 거의 쓰지 않고 달 뒤를 돌아 지구로 돌아왔습니다. 달의 뒤편, 곧 지구에서 볼 때 달 너머를 알맞은 거리로 지나면 달이 길을 반대로 꺾어 줍니다. 발사 창으로 달을 지나는 쪽과 거리를, 발사 세기로 도착 시각을 하나씩 바꿔 비교하세요.',
};
const ref = t.referencePlans[0];
const TH = (45 * Math.PI) / 180;
const make = ({ V, A }) => ({
  ...ref,
  launch: { x: +(V * Math.sin(TH)).toFixed(5), y: +(V * Math.cos(TH)).toFixed(5) },
  launchHold: { ...ref.launchHold, atAngle: A },
});
const axes = {
  V: Array.from({ length: 31 }, (_, i) => +(1.42 + i * 0.006).toFixed(3)),
  A: Array.from({ length: 90 }, (_, i) => -180 + i * 4),
};
const wins = grid(raw, make, axes);
console.log('wins', wins.length);
if (!wins.length) {
  await server.close();
  process.exit(1);
}
const c = central(wins, axes);
console.log('central', c.at, 'room', c.room);
raw.referencePlans = [c.plan];
console.log('random', randomCheck(raw));
console.log('human', humanCheck(raw));
console.log(await saveDraft(raw, '/tmp/drafts4'));
await server.close();
