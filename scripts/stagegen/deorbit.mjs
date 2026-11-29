// "궤도에서 내려오기": the lander starts in a circular orbit. It must first kill its orbital
// (sideways) speed, turn upright while falling, then brake near the ground. Physics: an orbit
// is falling while moving sideways fast enough; take the sideways speed away and it falls.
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
const t = await template(9);
const raw = fresh(t, {
  title: '궤도에서 내려오기',
  description: '행성을 도는 착륙선의 옆 속도를 없애고 표면에 부드럽게 내려앉으세요.',
  order: 23,
});
const body = raw.bodies[0];
const r0 = body.radius + 0.35;
const vc = Math.sqrt(body.mu / r0);
raw.spawn = { placed: true, position: { x: r0, y: 0 }, velocity: { x: 0, y: vc } };
raw.rules = { ...raw.rules, maxTime: 20, timelineDuration: 20 };
raw.goals[0].endTime = 20;
if (raw.audit) raw.audit.timeLimit = 20;
raw.learning = {
  instruments: [],
  cues: [],
  briefing:
    '궤도를 도는 것은 옆으로 아주 빠르게 움직이며 계속 떨어지는 것입니다. 진행 반대 방향으로 엔진을 켜 옆 속도를 거의 없애면 곧장 떨어지기 시작합니다. 떨어지는 동안 기체를 똑바로 세우고, 표면 가까이에서 다시 엔진을 켜 부드럽게 내려앉으세요. 옆 속도를 남기는 정도, 다시 켜는 높이, 끄는 속력을 하나씩 바꿔 비교하세요.',
};
const B = body.id;
const make = ({ s1, h, s2 }) => ({
  impulses: [],
  launch: { x: 0, y: 0 },
  engineCommands: [
    { id: 'd0', time: 0, actorId: 'craft', heading: { frame: 'retrograde', angle: 0 } },
    { id: 'd1b', time: 0.3, actorId: 'craft', throttle: 1 },
    { id: 'd1', time: 0.31, actorId: 'craft', throttle: 0, at: 'speed', altitude: s1, body: B },
    { id: 'd2', time: 1.6, actorId: 'craft', heading: { frame: 'outward', angle: 0 } },
    { id: 'd3b', time: 1.7, actorId: 'craft', throttle: 1, at: 'altitude', altitude: h },
    { id: 'd3', time: 1.71, actorId: 'craft', throttle: 0, at: 'speed', altitude: s2, body: B },
  ],
});
const range = (a, b, s) =>
  Array.from({ length: Math.round((b - a) / s) + 1 }, (_, i) => +(a + i * s).toFixed(4));
const axes = {
  s1: range(0.0, 0.1, 0.01),
  h: range(0.01, 0.2, 0.01),
  s2: range(0.005, 0.06, 0.005),
};
const wins = grid(raw, make, axes);
console.log('wins', wins.length);
const cnt = (k) => {
  const m = {};
  for (const w of wins) m[w.at[k]] = (m[w.at[k]] ?? 0) + 1;
  return JSON.stringify(m);
};
console.log(cnt('s1'), cnt('h'), cnt('s2'));
if (!wins.length) {
  await server.close();
  process.exit(1);
}
const c = central(wins, axes);
console.log('central', c.at, 'room', c.room);
raw.referencePlans = [c.plan];
console.log('random', randomCheck(raw));
console.log('human', humanCheck(raw));
console.log(await saveDraft(raw, '/tmp/drafts3'));
await server.close();
