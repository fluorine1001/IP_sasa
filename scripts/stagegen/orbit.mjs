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
const variants = {
  moonorbit: {
    title: '작은 달의 궤도',
    description: '약하게 당기는 작은 달에서 올라가 표시된 띠를 한 바퀴 도세요.',
    briefing:
      '작은 달은 약하게 당기므로 조금만 올라가도 높이 솟고, 옆으로 조금만 밀어도 궤도가 됩니다. 가장 높은 곳에서 옆으로 밀어 다시 내려오지 않게 하세요. 발사 연소와 옆으로 미는 시간을 하나씩 바꿔 비교하세요.',
    body: { name: '작은 달', radius: 0.5, mu: 0.04, color: '#b8b2a4' },
    band: [0.7, 1.8],
    order: 17,
    thrust: 0.35,
    V: [0.14, 0.32, 0.005],
    D: [0.1, 1.6, 0.03],
  },
  high: {
    title: '높은 궤도 띠',
    description: '지구 반지름의 네 배쯤 되는 높은 띠에서 한 바퀴를 도세요.',
    briefing:
      '높은 궤도로 갈수록 그 자리에서 도는 데 필요한 옆 속도는 작아지지만, 거기까지 올라가는 데 더 많은 연료가 듭니다. 높이 올라간 뒤 꼭대기에서 옆으로 밀어 띠에 머물게 하세요. 발사 연소와 옆으로 미는 시간을 하나씩 바꿔 비교하세요.',
    body: null,
    band: [2.8, 4.0],
    order: 18,
    maxTime: 190,
    V: [0.4, 0.62, 0.005],
    D: [0.05, 0.6, 0.01],
  },
};
const which = process.argv[2];
const v = variants[which];
const t = await template(2);
const [lo0, hi0] = [1.3, 2.9];
let text = JSON.stringify(t);
const swap = (a, b) => (text = text.split(`"value":${a}}`).join(`"value":${b}}`));
swap(lo0, '__LO__');
swap(hi0, '__HI__');
text = text.split('__LO__').join(String(v.band[0])).split('__HI__').join(String(v.band[1]));
const base = JSON.parse(text);
const raw = fresh(base, { title: v.title, description: v.description, order: v.order });
raw.learning.briefing = v.briefing;
if (v.body) Object.assign(raw.bodies[0], v.body, { estimateMu: v.body.mu });
if (v.thrust) raw.rocket.parts[0].thrust = v.thrust;
if (v.maxTime) {
  raw.rules.maxTime = v.maxTime;
  raw.goals[0].endTime = v.maxTime;
  if (raw.audit) raw.audit.timeLimit = v.maxTime;
}
const R = raw.bodies[0].radius;
raw.spawn.position.x = R + 0.005;
const g = raw.goals[0];
if (g.display) Object.assign(g.display, { min: v.band[0], max: v.band[1] });
const mid = (v.band[0] + v.band[1]) / 2;
for (const ins of raw.learning.instruments ?? [])
  if (ins.range)
    Object.assign(ins.range, {
      min: mid - (v.band[1] - v.band[0]) * 0.2,
      max: mid + (v.band[1] - v.band[0]) * 0.2,
    });
const range = ([a, b, s]) =>
  Array.from({ length: Math.round((b - a) / s) + 1 }, (_, i) => +(a + i * s).toFixed(4));
const axes = { V: range(v.V), D: range(v.D) };
const ref = t.referencePlans[0];
const make = ({ V, D }) => {
  const p = structuredClone(ref);
  p.launchDv = V;
  p.engineCommands.find((c) => c.id === 'c1').delay = D;
  return p;
};
const wins = grid(raw, make, axes);
console.log(which, 'wins', wins.length);
if (!wins.length) process.exit(1);
const c = central(wins, axes);
console.log('central', c.at, 'room', c.room);
raw.referencePlans = [c.plan];
console.log('random', randomCheck(raw));
console.log('human', humanCheck(raw));
console.log(await saveDraft(raw));
await server.close();
