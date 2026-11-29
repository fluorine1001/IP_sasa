import {
  server,
  template,
  fresh,
  parseStage,
  execute,
  grid,
  central,
  randomCheck,
  humanCheck,
  saveDraft,
} from './lib.mjs';
const variants = {
  low: {
    title: '낮은 위성과 만나기',
    description: '낮게 빠르게 도는 관측 위성 곁에 가서 함께 움직이세요.',
    briefing:
      '낮은 궤도의 위성은 빨리 돌아서 발사 시각이 조금만 어긋나도 멀어집니다. 위성이 알맞은 각도에 왔을 때 발사해 꼭대기에서 만나고, 곁에서 2단을 켜 속도를 맞추세요. 발사 연소(얼마나 높이)와 발사 창(언제 만나는지)을 하나씩 바꿔 비교하세요.',
    name: '관측 위성',
    R: 2.6,
    order: 19,
  },
  high: {
    title: '먼 궤도의 중계 위성',
    description: '높고 느리게 도는 중계 위성 곁에 가서 함께 움직이세요.',
    briefing:
      '높은 궤도의 위성은 느리게 돌지만, 거기까지 올라가는 길이 길어 발사 연소가 조금만 달라도 꼭대기 높이가 크게 바뀝니다. 위성이 알맞은 각도에 왔을 때 발사하고, 곁에서 2단을 켜 속도를 맞추세요. 하나씩 바꿔 비교하세요.',
    name: '중계 위성',
    R: 5,
    order: 20,
    maxTime: 90,
  },
};
const which = process.argv[2];
const v = variants[which];
const t = await template(5);
const raw = fresh(t, { title: v.title, description: v.description, order: v.order });
raw.learning.briefing = v.briefing;
raw.objects[0].name = v.name;
raw.objects[0].motion.radius = v.R;
if (v.maxTime) {
  raw.rules.maxTime = v.maxTime;
  for (const g of raw.goals) g.endTime = v.maxTime;
}
const sat = raw.objects[0].id;
const D = 0.2;
const mk = (V, A, L0) => ({
  impulses: [],
  launch: { x: 1, y: 0 },
  launchDv: V,
  launchHold: { at: 'phase', atAngle: A, phaseTarget: sat },
  engineCommands: [
    {
      id: 'c0',
      time: L0 + 0.37,
      actorId: 'craft',
      separate: true,
      at: 'after',
      ref: 'launch',
      delay: 0,
    },
    {
      id: 'c3a',
      time: L0 + 1.0,
      actorId: 'craft',
      heading: { frame: 'match', angle: 0, targetId: sat },
    },
    {
      id: 'c3b',
      time: L0 + 1.1,
      actorId: 'craft',
      throttle: 1,
      at: 'near',
      phaseTarget: sat,
      altitude: D,
    },
    {
      id: 'c3',
      time: L0 + 1.2,
      actorId: 'craft',
      throttle: 0,
      at: 'speed',
      altitude: 0.01,
      phaseTarget: sat,
    },
  ],
});
let s = parseStage(structuredClone(raw));
// 1) Launch Δv whose radial apex sits a little above the satellite.
const apex = (V) => {
  const r = execute(s, { ...mk(V, 0, 0), launchHold: undefined }, true);
  let m = 0;
  for (const f of r.frames) m = Math.max(m, Math.hypot(f.position.x, f.position.y));
  return m;
};
let lo = 1.0,
  hi = 1.85;
for (let i = 0; i < 30; i++) {
  const m = (lo + hi) / 2;
  apex(m) < v.R * 1.015 ? (lo = m) : (hi = m);
}
const V0 = +lo.toFixed(4);
console.log('V0', V0, 'apex', apex(V0).toFixed(3));
// 2) The satellite's phase is turned so the window opens about 1.6 s in; scan the window.
const scan = (V, L0) => {
  const out = [];
  for (let A = -180; A < 180; A += 2) {
    const r = execute(s, mk(V, A, L0), true);
    if (r.status === 'won') out.push(A);
  }
  return out;
};
let wins = scan(V0, 0);
console.log('raw window', wins.join(' '));
if (!wins.length) process.exit(1);
// Pick the longest run of consecutive winning angles.
const runs = [];
let cur = [wins[0]];
for (const a of wins.slice(1)) a - cur.at(-1) <= 2 ? cur.push(a) : (runs.push(cur), (cur = [a]));
runs.push(cur);
const run = runs.sort((a, b) => b.length - a.length)[0];
const A0 = run[Math.floor(run.length / 2)];
// Lift time for A0, then shift the satellite so it lifts ~1.6 s in.
const liftOf = (p) => {
  const r = execute(s, p, true);
  return r.firedAt?.['launch:hold'] ?? 0;
};
const lift = liftOf(mk(V0, A0, 0));
const w = Math.sqrt(1.05 / v.R ** 3);
raw.objects[0].motion.phase =
  (((raw.objects[0].motion.phase + w * (lift - 1.6)) % (2 * Math.PI)) + 2 * Math.PI) %
  (2 * Math.PI);
s = parseStage(structuredClone(raw));
const lift2 = liftOf(mk(V0, A0, 0));
console.log('A0', A0, 'run', run.length * 2, '° lift', lift.toFixed(2), '→', lift2.toFixed(2));
// 3) The centre of the winning (Δv, window) set: most room for error both ways.
const axes = {
  V: Array.from({ length: 33 }, (_, i) => +(V0 * (0.96 + i * 0.0025)).toFixed(4)),
  A: Array.from({ length: 31 }, (_, i) => A0 - 30 + i * 2),
};
const cw = central(
  grid(raw, (x) => mk(x.V, x.A, lift2), axes),
  axes,
);
console.log('centre', cw.at, 'room', cw.room);
const plan = mk(cw.at.V, cw.at.A, liftOf(mk(cw.at.V, cw.at.A, 0)));
const r = execute(s, plan, true);
console.log('ref', r.status, r.time.toFixed(1));
const end = r.firedAt?.launch ?? lift2 + 0.4;
plan.engineCommands[0].time = +(end + 0.01).toFixed(2);
raw.referencePlans = [plan];
console.log('ref2', execute(parseStage(structuredClone(raw)), plan, true).status);
console.log('random', randomCheck(raw));
console.log('human', humanCheck(raw));
console.log(await saveDraft(raw));
await server.close();
