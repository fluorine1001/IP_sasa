// The training course, built as stage files: node scripts/tutorial/build.mjs --write
//
// Only the axioms (user, 2026-12-03): what a player cannot work out alone. Everything
// else — separation, flight moments, other craft, launch timing, comparing flights — is
// left to find in the missions. Two short lessons:
//   1 · 로켓 비행 — the plan is chips on a timeline; a chip opens a card; a turn turns the
//       nose and the engine pushes where the nose points; after launch the plan is fixed.
//   2 · 냉가스 기체와 비행 기록 — a craft with no engine pushes in short puffs; a flight is
//       kept as a record, watched again, and the plan is fixed one change at a time.
import { writeFileSync, readdirSync, readFileSync, unlinkSync } from 'node:fs';
import { uid, M, cmp, all, hold, planet, part, goal, lesson } from './lib.mjs';

const lessons = [];

// 1 · 로켓 비행 ---------------------------------------------------------------------
{
  const p = planet('r1-planet', '훈련 행성', 0.6, 0.08, '#65978b');
  const rocket = part('r1-rocket', '훈련 로켓', {
    dryMass: 0.2,
    fuelMass: 0.3,
    thrust: 0.3,
    exhaustSpeed: 1.0,
  });
  const A = '1부 · 계획',
    B = '2부 · 비행';
  lessons.push(
    lesson({
      key: 'rocket-flight',
      lesson: 1,
      summary: '시간선 · 칩과 카드 · 회전 · 출력과 끄기 · 발사',
      title: '로켓 비행',
      description: '로켓을 높이 띠까지 올려 그 안에서 2초 머무르게 하세요.',
      objective:
        '로켓은 시간선에 예약한 대로만 납니다. 칩을 누르면 카드에서 값을 바꾸거나 지웁니다. 엔진은 기수가 향한 쪽으로 밀고, 발사한 뒤에는 계획을 바꿀 수 없습니다.',
      briefing: '발사만으로는 띠에 못 미칩니다. 하늘에서 엔진을 한 번 더 켰다가 알맞을 때 끄세요.',
      bodies: [p],
      goals: [
        goal(
          'r1-band-goal',
          '높이 띠 안에서 2초 머무르기',
          hold(2, all(cmp(M('altitude', p.id), 'gte', 0.9), cmp(M('altitude', p.id), 'lte', 1.6))),
          {
            display: { targetId: p.id, min: 1.5, max: 2.2 },
            position: { x: 1.9, y: 0 },
          },
        ),
      ],
      spawn: { position: { x: 0.605, y: 0 }, velocity: { x: 0, y: 0 } },
      launchBodyId: p.id,
      rocket: { payloadMass: 0.02, parts: [rocket] },
      rules: {
        maxTime: 30,
        timelineDuration: 14,
        commandLimits: { ignite: 3, stop: 3, turn: 3, separate: 0, push: 0 },
      },
      camera: { x: 1.1, y: 0, zoom: 150 },
      startPlan: {
        launch: { x: 1, y: 0 },
        launchDv: 0.2,
        impulses: [],
        engineCommands: [{ id: 'mistake', time: 0.3, actorId: 'craft', rotate: 180 }],
      },
      reference: {
        launch: { x: 1, y: 0 },
        launchDv: 0.2,
        impulses: [],
        engineCommands: [
          { id: 'go', time: 0.8, actorId: 'craft', throttle: 1 },
          { id: 'cut', time: 1.2, actorId: 'craft', throttle: 0 },
        ],
      },
      steps: [
        {
          part: A,
          id: 'goals',
          label: '성공 조건 확인하기',
          detail: "왼쪽 위 '브리핑 · 성공 조건'을 누르면 무엇을 해야 성공인지 나옵니다.",
          target: '#goal-details',
          check: { action: 'goals' },
        },
        {
          part: A,
          id: 'remove',
          label: '회전 칩 지우기',
          detail:
            "계획은 시간선 위의 칩입니다. 칩을 누르면 카드가 열립니다. 이 '회전' 칩은 기수를 180° 돌려 행성 쪽으로 향하게 합니다(원판 위쪽이 그 순간의 기수). 엔진은 기수 쪽으로 미니, 카드에서 지우세요.",
          target: '.timeline-event.turn',
          check: { plan: 'removed-start' },
        },
        {
          part: A,
          id: 'ignite',
          label: '출력 예약하기',
          detail:
            "시간선의 빈 곳을 눌러 시각을 고르고 아래 줄의 '출력'을 누르세요. 그 시각에 엔진이 켜집니다.",
          target: '[data-tool="ignite"]',
          check: { plan: 'ignite' },
        },
        {
          part: A,
          id: 'stop',
          label: '끄기 예약하기',
          detail:
            "출력 뒤쪽 시각을 고르고 '끄기'를 누르세요. 끄지 않으면 연료가 바닥날 때까지 탑니다. 칩은 끌어서 옮길 수 있습니다.",
          target: '[data-tool="stop"]',
          check: { plan: 'stop' },
        },
        {
          part: B,
          id: 'launch',
          label: '발사하기',
          detail:
            "'발사'를 누르면 예약이 순서대로 실행됩니다. 발사한 뒤에는 계획을 바꿀 수 없습니다.",
          target: '#launch',
          check: { action: 'launch' },
        },
        {
          part: B,
          id: 'win',
          label: '띠 안에서 2초 머무르기',
          detail: "못 미치면 더 오래 켜고, 지나치면 일찍 끄세요. 고친 뒤 '다시 발사'(R)합니다.",
          target: '#world',
          check: { won: true },
        },
      ],
    }),
  );
}

// 2 · 냉가스 기체와 비행 기록 ----------------------------------------------------------
{
  const p = planet('r2-planet', '훈련 행성', 0.6, 0.08, '#65978b');
  const beaconId = uid('r2-beacon');
  const A = '1부 · 엔진 없는 기체',
    B = '2부 · 기록으로 고치기';
  const plan = (hold, rotate) => ({
    launch: { x: 0.4 * Math.cos(Math.PI / 4), y: 0.4 * Math.sin(Math.PI / 4) },
    ...(hold === undefined
      ? {}
      : { launchHold: { at: 'phase', atAngle: hold, phaseTarget: beaconId } }),
    impulses: [
      {
        id: 'match',
        time: 3,
        vector: { x: 0.1, y: 0 },
        rotate,
        magnitude: 0.1,
        at: 'near',
        altitude: 0.3,
        phaseTarget: beaconId,
      },
    ],
  });
  lessons.push(
    lesson({
      key: 'cold-gas-records',
      lesson: 2,
      summary: '추진 · 기록 · 다시보기 · 하나씩 고치기',
      title: '냉가스 기체와 비행 기록',
      description:
        '행성을 도는 표지가 알맞은 곳에 올 때 발사하고, 가까워지면 표지와 속도를 맞춰 곁에 머무르세요. 빗나가면 기록을 보고 한 가지만 고칩니다.',
      objective:
        '엔진 없는 냉가스 기체는 짧은 추진으로 속도를 바꿉니다. 비행은 기록으로 남습니다. 다시보기로 살피고 한 가지씩 바꾸면 무엇이 결과를 바꿨는지 분명해집니다.',
      briefing:
        '표지는 계속 행성을 돕니다. 지금 바로 발사하면 엇갈립니다. 표지가 얼마나 앞서 있을 때 떠나야 만나는지는 한 번 날려 보고 기록에서 찾으세요.',
      bodies: [p],
      objects: [
        {
          id: beaconId,
          kind: 'station',
          name: '훈련 표지',
          position: { x: 0, y: 0 },
          radius: 0.03,
          angle: 0,
          sensor: 'gravity',
          physicalRadius: 0.008,
          motion: { parentId: p.id, radius: 1.1, phase: -0.6 },
        },
      ],
      goals: [
        goal(
          'r2-goal',
          '표지 곁(0.3 u 안)에서 속도를 맞춰 1초 머무르기',
          hold(
            1,
            all(cmp(M('distance', beaconId), 'lte', 0.3), cmp(M('speed', beaconId), 'lte', 0.06)),
          ),
          {
            display: { targetId: beaconId, min: 0, max: 0.3 },
            position: { x: 0, y: 1.1 },
          },
        ),
      ],
      spawn: { position: { x: 0.605, y: 0 }, velocity: { x: 0, y: 0 } },
      launchBodyId: p.id,
      rules: {
        launchLimit: 0.5,
        maneuverBudget: 0.4,
        maxTime: 40,
        timelineDuration: 30,
        commandLimits: { push: 3 },
      },
      camera: { x: 0, y: 0, zoom: 150 },
      startPlan: plan(0, 0),
      reference: plan(-30, 90),
      steps: [
        {
          part: A,
          id: 'push-dial',
          label: '추진 방향 돌리기',
          detail:
            "이 기체는 엔진 없이 냉가스를 짧게 뿜어 속도를 바꿉니다. '추진' 칩을 눌러 원판을 돌리세요. 위쪽이 기수이고, 아직 뿜지 않은 기체는 행성 바깥쪽을 향합니다. 표지가 도는 쪽으로 뿜게 하세요.",
          target: '.timeline-event.push',
          check: { plan: 'push-aimed' },
        },
        {
          part: A,
          id: 'launch',
          label: '발사하기',
          detail: '발사 칩은 표지가 정한 각도만큼 앞설 때까지 기다렸다가 떠납니다.',
          target: '#launch',
          check: { action: 'launch' },
        },
        {
          part: B,
          id: 'replay',
          label: '기록에서 다시보기',
          detail:
            "비행이 끝나면('비행 종료'로 끝내도 됩니다) '기록'을 열고 재생을 누르세요. 시간선을 끌어 표지와 어떻게 엇갈렸는지 찾습니다.",
          target: '[data-trial-replay] || #notes || #abort',
          check: { action: 'replay' },
        },
        {
          part: B,
          id: 'change',
          label: '하나만 바꿔 다시 발사',
          detail:
            '계획에서 한 가지만 바꾸고 발사하세요. 떠나는 때가 문제였다면 발사 칩의 목표 각도를, 뿜는 쪽이 문제였다면 추진 원판을 고칩니다. 하나씩 바꿔야 무엇이 결과를 바꿨는지 알 수 있습니다.',
          target: '.timeline-event.fixed || #launch',
          check: { action: 'single-change' },
        },
        {
          part: B,
          id: 'win',
          label: '표지 곁에서 속도 맞춰 머무르기',
          detail: '다시보기로 살피고 한 가지씩 고치기를 되풀이하세요.',
          target: '#world',
          check: { won: true },
        },
      ],
    }),
  );
}

export { lessons };
if (process.argv.includes('--write')) {
  for (const f of readdirSync('data/stages'))
    if (JSON.parse(readFileSync('data/stages/' + f, 'utf8'))?.track === 'tutorial')
      unlinkSync('data/stages/' + f);
  for (const s of lessons) {
    writeFileSync(`data/stages/${s.id}.json`, JSON.stringify(s, null, 2) + '\n');
    console.log('훈련', s.tutorial.lesson, s.title, s.id);
  }
}
