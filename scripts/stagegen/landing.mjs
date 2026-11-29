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
  moon: {
    title: '달에 내려앉기',
    description: '천천히 떨어지는 착륙선을 달 표면에 부드럽게 내려놓으세요.',
    briefing:
      '달은 지구보다 훨씬 약하게 당겨서 떨어지는 속도가 천천히 붙습니다. 너무 일찍 엔진을 켜면 연료만 쓰고, 너무 늦으면 세게 닿습니다. 표면 가까이에서 엔진을 켜고, 거의 멈췄을 때 끄세요. 켜는 높이와 끄는 속력을 하나씩 바꿔 비교하세요.',
    body: { name: '달', radius: 0.5, mu: 0.025, color: '#b9b4a8' },
    spawn: { x: 1.3, vx: -0.03 },
    touchdown: 0.12,
    order: 15,
  },
  heavy: {
    title: '무거운 행성에 내리기',
    description: '강하게 끌어당기는 행성에 착륙선을 부드럽게 정착시키세요.',
    briefing:
      '이 행성은 아라보다 두 배 넘게 세게 당깁니다. 엔진의 힘이 무게를 겨우 이기므로 감속에 오래 걸립니다. 더 높은 곳에서 엔진을 켜야 하지만, 너무 높으면 연료가 모자랍니다. 켜는 높이와 끄는 속력을 하나씩 바꿔 비교하세요.',
    body: { name: '행성 브로', radius: 0.6, mu: 0.17, color: '#a3725a' },
    spawn: { x: 1.4, vx: -0.05 },
    touchdown: 0.11,
    order: 16,
  },
};
const which = process.argv[2];
const v = variants[which];
const t = await template(9);
const raw = fresh(t, { title: v.title, description: v.description, order: v.order });
raw.learning = { instruments: [], cues: [], ...(raw.learning ?? {}), briefing: v.briefing };
Object.assign(raw.bodies[0], v.body, { estimateMu: v.body.mu });
raw.goals[0].display.min = raw.goals[0].display.max = v.body.radius;
raw.spawn.position.x = v.spawn.x;
raw.spawn.velocity.x = v.spawn.vx;
raw.goals[0].condition.child.children[1].right.value = v.touchdown;
raw.goals[0].outcome.speed = v.touchdown;
const body = raw.bodies[0].id;
const make = ({ h, s }) => ({
  impulses: [],
  launch: { x: 0, y: 0 },
  engineCommands: [
    { id: 'brakea', time: 0, actorId: 'craft', heading: { frame: 'outward', angle: 0 } },
    { id: 'brakeb', time: 0, actorId: 'craft', throttle: 1, at: 'altitude', altitude: h },
    { id: 'brake', time: 0.01, actorId: 'craft', throttle: 0, at: 'speed', altitude: s, body },
  ],
});
const axes = {
  h: Array.from({ length: 40 }, (_, i) => +(0.02 + i * 0.01).toFixed(3)),
  s: Array.from({ length: 16 }, (_, i) => +(0.005 + i * 0.005).toFixed(3)),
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
