// "앞선 정거장 따라잡기" (redesign of 궤도 위의 동행): same orbit as the station, which is ahead.
// Speeding up would raise the orbit and fall behind; the way to catch up is to slow down
// into a lower, shorter orbit, then match speed one lap later. Physics: orbital phasing.
import { server, parseStage, execute, randomCheck, humanCheck, saveDraft } from './lib.mjs';
import { readFile } from 'node:fs/promises';
const F = 'data/stages/1e0d4c42-347c-45b3-887b-4dee0562498b.json';
const raw = JSON.parse(await readFile(F, 'utf8'));
const st = raw.objects[0];
const body = raw.bodies[0];
const R = st.motion.radius;
const vc = Math.sqrt(body.mu / R);
const PHI = (Number(process.env.PHI ?? 60) * Math.PI) / 180;
raw.title = '앞선 정거장 따라잡기';
raw.description = '같은 궤도에서 앞서가는 정거장을 따라잡아 곁에서 함께 도세요.';
raw.rocket.parts[0].thrust = Number(process.env.THRUST ?? 0.06);
raw.spawn = { placed: true, position: { x: R, y: 0 }, velocity: { x: 0, y: vc } };
st.motion.phase = PHI;
raw.rules = { ...raw.rules, maxTime: 140, timelineDuration: 140 };
for (const g of raw.goals) g.endTime = 140;
raw.learning = {
  instruments: [],
  cues: [],
  briefing:
    '앞선 정거장을 쫓아 앞으로 밀면 궤도가 커져 한 바퀴가 더 오래 걸리고 오히려 뒤처집니다. 진행 반대로 잠깐 엔진을 켜 낮고 짧은 궤도로 들어가면, 한 바퀴 뒤 처음 자리로 돌아올 때 정거장에 더 가까워집니다. 그때 정거장과 속도를 맞추세요. 첫 감속의 길이를 바꾸며 한 바퀴 뒤 얼마나 앞서거나 뒤지는지 비교하세요.',
};
const S = st.id;
const make = (L) => ({
  impulses: [],
  launch: { x: 0, y: 0 },
  engineCommands: [
    { id: 'p0', time: 0, actorId: 'craft', heading: { frame: 'retrograde', angle: 0 } },
    { id: 'p1b', time: 0.5, actorId: 'craft', throttle: 1 },
    { id: 'p1', time: 0.51, actorId: 'craft', throttle: 0, at: 'after', ref: 'p1b', delay: L },
    { id: 'p2', time: 10, actorId: 'craft', heading: { frame: 'match', angle: 0, targetId: S } },
    { id: 'p3b', time: 20, actorId: 'craft', throttle: 1, at: 'apoapsis' },
    {
      id: 'p3',
      time: 20.01,
      actorId: 'craft',
      throttle: 0,
      at: 'speed',
      altitude: 0.004,
      phaseTarget: S,
    },
  ],
});
const s = parseStage(structuredClone(raw));
const wins = [];
for (let L = 0.02; L <= 0.6; L += 0.002) {
  const r = execute(s, make(+L.toFixed(3)), true);
  if (r.status === 'won') wins.push(+L.toFixed(3));
}
console.log('wins', wins.join(' '));
if (!wins.length) {
  await server.close();
  process.exit(1);
}
const L0 = wins[Math.floor(wins.length / 2)];
raw.referencePlans = [make(L0)];
console.log('ref L', L0, execute(s, make(L0), true).time.toFixed(1));
console.log('random', randomCheck(raw));
console.log('human', humanCheck(raw));
console.log(await saveDraft(raw, '/tmp/drafts3'));
await server.close();
