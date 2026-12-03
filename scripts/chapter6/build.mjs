// Chapter 6 · 끝없는 시간: missions with no time limit, built as stage files.
//   node scripts/chapter6/build.mjs --write
//
// No clock means the player decides when (user, 2026-12-03: "무제한이니만큼 자율성이 아주
// 높아야 해"). Each mission asks for a state, never a moment, and gives room for more than
// one way there: waiting laps for the right phase, long orbits that take minutes to come
// back, corrections on later laps. The timeline is an endless window that pans; automatic
// checks still stop at audit.timeLimit.
import { writeFileSync } from 'node:fs';

const C = (value) => ({ kind: 'constant', value });
const M = (metric, targetId = '', extra = {}) => ({ kind: 'metric', metric, targetId, ...extra });
const cmp = (left, operator, value) => ({ kind: 'compare', left, operator, right: C(value) });
const all = (...children) => ({ kind: 'all', children });
const hold = (duration, child) => ({ kind: 'hold', duration, child });
const seq = (...children) => ({ kind: 'sequence', children });

const MU = 0.08,
  R = 0.6;
const planet = {
  id: '1d90953f-82ca-41de-b596-c2f4b0e1892e',
  name: '행성 노을',
  kind: 'planet',
  position: { x: 0, y: 0 },
  radius: R,
  mu: MU,
  color: '#7f8fb8',
  hiddenGravity: false,
  estimateMu: MU,
};
const circular = (r) => Math.sqrt(MU / r);
const engine = (id, name, extra = {}) => ({
  id,
  name,
  area: 0.01,
  maxQ: 2,
  maxHeat: 2,
  turnRate: Math.PI,
  dryMass: 0.3,
  fuelMass: 0.25,
  thrust: 0.15,
  exhaustSpeed: 1.2,
  ignitionLimit: 8,
  ...extra,
});
/** Generous limits: the plan is the player's, not a fill-in form. */
const OPEN_LIMITS = { ignite: 8, stop: 8, turn: 8, separate: 0, push: 0 };

function stage(spec) {
  return {
    version: 2,
    launchAngle: 0,
    id: spec.id,
    title: spec.title,
    description: spec.description,
    order: spec.order,
    theme: 'frontier',
    bodies: spec.ownBodies ?? [planet, ...(spec.bodies ?? [])],
    objects: spec.objects ?? [],
    goals: spec.goals.map((g) => ({
      position: { x: 0, y: 0 },
      startTime: 0,
      endTime: 600,
      endTimeUnlimited: true,
      dependsOn: [],
      ...g,
    })),
    goalMode: 'all',
    spawn: spec.spawn,
    ...(spec.launchBodyId ? { launchBodyId: spec.launchBodyId } : {}),
    rules: {
      launchLimit: spec.launchLimit ?? 1,
      maneuverBudget: 0,
      maxTime: 600,
      maxTimeUnlimited: true,
      timelineDuration: 600,
      timelineUnlimited: true,
      commandLimits: { ...OPEN_LIMITS, ...spec.limits },
      worldRadius: 64,
      sensorSlots: 0,
      attempts: 3,
    },
    camera: { x: 0, y: 0, zoom: 60 },
    audit: { samples: 16, maxPassRate: 0.01, seed: spec.order * 7919, timeLimit: spec.auditTime },
    published: true,
    rocket: spec.rocket,
    learning: { instruments: [], cues: [], briefing: spec.briefing },
    referencePlans: [spec.reference],
  };
}

export function build(p = {}) {
  const out = [];
  // 1 · 멀리 갔다 돌아오기 — a long ellipse: minutes out and minutes back.
  {
    const r0 = 1.2;
    out.push(
      stage({
        id: '3d9c12f4-3d75-4ed7-80dc-554733e7accd',
        order: 26,
        title: '멀리 갔다 돌아오기',
        description:
          '행성에서 6 u 넘게 멀어졌다가, 엔진을 쓰든 안 쓰든 다시 행성 1.6 u 안쪽으로 돌아오세요.',
        briefing:
          '이 임무에는 시간 제한이 없습니다. 멀리 간 기체는 한참 뒤에야 돌아옵니다. 너무 세게 밀면 다시는 돌아오지 않고, 약하면 6 u에 못 미칩니다. 어디서 밀어야 같은 연료로 더 멀리 가는지도 비교해 보세요.',
        spawn: { placed: true, position: { x: r0, y: 0 }, velocity: { x: 0, y: circular(r0) } },
        rocket: {
          payloadMass: 0.05,
          parts: [engine('8e9dc892-a7c0-4361-9a45-bf387e0ec1d6', '장거리 엔진')],
        },
        goals: [
          {
            id: '36a39a80-bbb9-4cfe-aceb-8b22c04c9775',
            title: '6 u 밖까지 갔다가 1.6 u 안으로 돌아오기',
            condition: seq(
              cmp(M('distance', planet.id), 'gte', 6),
              cmp(M('distance', planet.id), 'lte', 1.6),
            ),
            display: { targetId: planet.id, min: 6, max: 6 },
          },
        ],
        auditTime: 420,
        reference: {
          launch: { x: 0, y: 0 },
          impulses: [],
          engineCommands: [
            { id: 'aim', time: 0, actorId: 'craft', rotate: 90 },
            { id: 'go', time: 0.6, actorId: 'craft', throttle: 1 },
            {
              id: 'cut',
              time: 0.7,
              actorId: 'craft',
              throttle: 0,
              at: 'apo-height',
              altitude: p.apo ?? 6.2 - R,
              body: planet.id,
            },
          ],
        },
      }),
    );
  }
  // 2 · 기다렸다 만나기 — the station comes round when it comes round.
  {
    const r1 = 1.4,
      r2 = 2.6;
    const station = '93001791-02af-4571-b846-3fe9aa25fe0a';
    out.push(
      stage({
        id: 'cc8c1ab8-b6a3-43fd-9165-04b2422abe8d',
        order: 27,
        title: '기다렸다 만나기',
        description: '바깥 궤도의 정거장 곁(0.3 u 안)으로 가서 속도를 맞춰 2초 함께 도세요.',
        briefing:
          '시간 제한이 없으니 몇 바퀴든 기다릴 수 있습니다. 정거장이 알맞게 앞서 있을 때 떠나면 반 바퀴 뒤 바깥 궤도에서 만납니다. 떠나는 때는 시각으로 정해도, 정거장이 앞선 각도로 정해도 됩니다. 도착한 곳에서 다시 밀어 정거장과 같은 궤도에 올라야 곁에 머뭅니다.',
        spawn: { placed: true, position: { x: r1, y: 0 }, velocity: { x: 0, y: circular(r1) } },
        objects: [
          {
            id: station,
            kind: 'station',
            name: '바깥 정거장',
            position: { x: 0, y: 0 },
            radius: 0.03,
            angle: 0,
            sensor: 'gravity',
            physicalRadius: 0.025,
            motion: { parentId: planet.id, radius: r2, phase: (p.phase0 ?? 258) * (Math.PI / 180) },
          },
        ],
        rocket: {
          payloadMass: 0.05,
          parts: [engine('e2ea236e-a755-4cc1-9c28-3e5ad4240919', '랑데부 엔진', { thrust: 0.02 })],
        },
        goals: [
          {
            id: '9590e80b-a27d-4696-b332-729ad24a57fe',
            title: '정거장 곁에서 속도를 맞춰 2초 함께 돌기',
            condition: hold(
              2,
              all(cmp(M('distance', station), 'lte', 0.3), cmp(M('speed', station), 'lte', 0.02)),
            ),
            display: { targetId: station, min: 0, max: 0.3 },
            outcome: {
              kind: 'rendezvous',
              targetId: station,
              max: 0.3,
              speed: 0.02,
              duration: 2,
              actorId: 'craft',
            },
          },
        ],
        auditTime: 300,
        reference: {
          launch: { x: 0, y: 0 },
          impulses: [],
          engineCommands: [
            { id: 'aim', time: 0, actorId: 'craft', rotate: 90 },
            {
              id: 'go',
              time: 0.5,
              actorId: 'craft',
              throttle: 1,
              at: 'phase',
              // A human-checked centre (2026-12-03): far point a little above the station's
              // height, then round at its height; one slider step either way still meets.
              atAngle: p.lead ?? 70,
              phaseTarget: station,
              body: planet.id,
            },
            {
              id: 'cut',
              time: 0.6,
              actorId: 'craft',
              throttle: 0,
              at: 'apo-height',
              altitude: p.apo2 ?? r2 - R + 0.1,
              body: planet.id,
            },
            // Halfway out, turn round for the second burn at the far side.
            { id: 'flip', time: 45, actorId: 'craft', rotate: 180 },
            {
              id: 'go2',
              time: 46,
              actorId: 'craft',
              throttle: 1,
              at: 'apoapsis',
              body: planet.id,
            },
            {
              id: 'cut2',
              time: 46.1,
              actorId: 'craft',
              throttle: 0,
              at: 'peri-height',
              altitude: p.peri2 ?? r2 - R,
              body: planet.id,
            },
          ],
        },
      }),
    );
  }
  // 3 · 한 바퀴 내내 둥글게 — climb from the ground to a band and keep in it for a lap.
  {
    out.push(
      stage({
        id: '8f77bfc8-93bc-4bd3-a626-e95bfd72ceb1',
        order: 28,
        title: '한 바퀴 내내 둥글게',
        description:
          '지상에서 올라 행성 중심에서 1.5~1.95 u 띠 안에 들어가, 엔진을 끈 채 한 바퀴(60초) 내내 띠를 벗어나지 마세요.',
        briefing:
          '시간 제한이 없으니 띠에 한 번에 들어가지 못해도 됩니다. 띠를 벗어나 버리면 엔진을 끄고 다시 들어와 60초를 처음부터 채우면 됩니다. 높이 올라간 쪽과 낮게 내려온 쪽을 지도에서 보고, 어디서 밀어야 궤도가 둥글어지는지 찾으세요.',
        spawn: { position: { x: R + 0.005, y: 0 }, velocity: { x: 0, y: 0 } },
        launchBodyId: planet.id,
        limits: { separate: 1 },
        rocket: {
          payloadMass: 0.05,
          parts: [
            engine('4bf99b45-7ac8-4140-81e8-2c699b8a31ea', '1단 상승 엔진', {
              area: 0.02,
              dryMass: 0.4,
              fuelMass: 0.6,
              thrust: 1.2,
              exhaustSpeed: 1.0,
              ignitionLimit: 4,
            }),
            engine('e14a4665-34f0-43c4-99cc-a91d1a7d576d', '2단 궤도 엔진', {
              dryMass: 0.15,
              fuelMass: 0.15,
              thrust: 0.2,
              exhaustSpeed: 1.2,
            }),
          ],
        },
        goals: [
          {
            id: '2917f2f6-b196-44f0-8261-04322f8a5a05',
            title: '엔진을 끈 채 띠 안에서 60초',
            condition: hold(
              60,
              all(
                cmp(M('distance', planet.id), 'gte', 1.5),
                cmp(M('distance', planet.id), 'lte', 1.95),
                cmp(M('throttle', ''), 'eq', 0),
              ),
            ),
            display: { targetId: planet.id, min: 1.5, max: 1.95 },
          },
        ],
        auditTime: 300,
        reference: p.ref3 ?? {
          launch: { x: 1, y: 0 },
          launchDv: p.ldv ?? 0.34,
          impulses: [],
          engineCommands: [
            { id: 'drop', time: 1, actorId: 'craft', separate: true },
            { id: 'aim', time: 1.1, actorId: 'craft', rotate: 90 },
            { id: 'go', time: 1.2, actorId: 'craft', throttle: 1, at: 'apoapsis', body: planet.id },
            {
              id: 'cut',
              time: 1.3,
              actorId: 'craft',
              throttle: 0,
              at: 'peri-height',
              altitude: p.peri3 ?? 1.03,
              body: planet.id,
            },
          ],
        },
      }),
    );
  }
  // 4 · 오르트 구름까지 — Voyager 1's road out, shortened to a game's scale.
  {
    const sun = {
      id: 'd5ac0ae3-4817-4a74-8c19-94652629886b',
      name: '태양',
      kind: 'star',
      position: { x: 0, y: 0 },
      radius: 0.5,
      mu: 1,
      color: '#ffcf6b',
      hiddenGravity: false,
      estimateMu: 1,
    };
    const giant = {
      id: 'b53b2b79-cc73-4c76-919c-cf13ed55c9e6',
      name: '거대 행성',
      kind: 'planet',
      position: { x: 0, y: 0 },
      radius: 0.22,
      mu: p.giantMu ?? 0.05,
      color: '#c99a6b',
      hiddenGravity: false,
      estimateMu: p.giantMu ?? 0.05,
      motion: { parentId: sun.id, radius: 6, phase: (p.giantPhase ?? 140) * (Math.PI / 180) },
    };
    const r0 = 2;
    out.push(
      stage({
        id: '97f60c04-7985-4775-8a6c-f2f24a663f69',
        order: 29,
        title: '오르트 구름까지',
        description:
          '보이저 1호의 길을 따라, 태양에서 12 u의 태양권 계면을 지나 30 u의 오르트 구름 안쪽 가장자리까지 가세요. 연료만으로는 태양을 벗어나지 못합니다.',
        briefing:
          '보이저 1호는 1977년에 떠나 목성과 토성 곁을 지나며 속도를 얻었고, 2012년 8월 태양풍이 닿는 끝인 태양권 계면을 넘었습니다. 그래도 아직 태양계 안입니다. 혜성들의 고향인 오르트 구름의 안쪽 가장자리에 닿기까지 약 300년, 그 구름을 다 지나는 데는 수만 년이 걸립니다. 이 임무도 시간 제한이 없습니다(거리는 게임에 맞게 크게 줄였습니다). 태양의 중력을 벗어날 만큼 빠르게 떠나면 언젠가는 닿고, 조금이라도 모자라면 멀리 갔다가 다시 떨어집니다. 이 기체의 연료로는 모자라니, 나머지는 거대 행성 곁을 지나며 얻어야 합니다.',
        ownBodies: [sun, giant],
        spawn: {
          placed: true,
          position: { x: r0, y: 0 },
          velocity: { x: 0, y: Math.sqrt(sun.mu / r0) },
        },
        rocket: {
          payloadMass: 0.05,
          parts: [
            engine('e7be34ad-2e86-4b7a-ade9-eb3f1f9aa79e', '심우주 엔진', {
              // Not enough to leave the sun alone (user, 2026-12-03: make it harder): the
              // giant planet's pull has to make up the rest, as Jupiter and Saturn did.
              fuelMass: p.oortFuel ?? 0.08,
            }),
          ],
        },
        goals: [
          {
            id: 'bdfe49f1-be6e-440a-88e0-31af50c73896',
            title: '태양권 계면(12 u)을 지나 오르트 구름(30 u)에 닿기',
            condition: seq(
              cmp(M('distance', sun.id), 'gte', 12),
              cmp(M('distance', sun.id), 'gte', 30),
            ),
            display: { targetId: sun.id, min: 12, max: 30 },
          },
        ],
        // The flung path is slow: a few hundred seconds to the cloud's edge.
        auditTime: 600,
        reference: {
          launch: { x: 0, y: 0 },
          impulses: [],
          engineCommands: [
            { id: 'aim', time: 0, actorId: 'craft', rotate: 90 },
            // Leave when the giant is this far round, burn everything, and let it fling.
            {
              id: 'go',
              time: 0.6,
              actorId: 'craft',
              throttle: 1,
              at: 'phase',
              atAngle: p.oortLead ?? -138,
              phaseTarget: giant.id,
              body: sun.id,
            },
          ],
        },
      }),
    );
  }
  return out;
}

if (process.argv.includes('--write'))
  for (const s of build()) {
    writeFileSync(`data/stages/${s.id}.json`, JSON.stringify(s, null, 2) + '\n');
    console.log('6장', s.order, s.title, s.id);
  }
