// The training course, built as stage files: node scripts/tutorial/build.mjs --write
//
// Two lessons cover every control in the game (user, 2026-12-01: at most two tutorial
// stages, the whole system split between them as well as possible). The split follows the
// two kinds of craft the missions use:
//   1 · 로켓 비행 — an engine rocket: the plan and the timeline, staging, steering, flight
//       moments, two craft at once and a powered landing, then watching the flight.
//   2 · 냉가스 기체와 비행 기록 — a craft with no engine: launch direction, launching at
//       the right moment, pushes and matching speed; then the record loop that fixes a
//       plan one change at a time.
// Each lesson's steps carry a `part`, so the guide shows where the player is in it.
import { writeFileSync, readdirSync, readFileSync, unlinkSync } from 'node:fs';
import { uid, M, cmp, all, hold, planet, part, goal, lesson } from './lib.mjs';

const lessons = [];

// 1 · 로켓 비행 ---------------------------------------------------------------------
{
  const p = planet('r1-planet', '훈련 행성', 0.6, 0.08, '#65978b');
  const booster = part('r1-booster', '회수 부스터', {
    dryMass: 0.3,
    fuelMass: 0.45,
    thrust: 1.2,
    exhaustSpeed: 1.0,
    maxLandingSpeed: 0.12,
  });
  const upper = part('r1-upper', '2단 · 위쪽 엔진', {
    dryMass: 0.1,
    fuelMass: 0.07,
    thrust: 0.15,
    exhaustSpeed: 1.0,
  });
  const satId = uid('r1-satellite');
  const A = '1부 · 계획 다루기',
    B = '2부 · 두 번째 단',
    C = '3부 · 부스터 회수',
    D = '4부 · 비행';
  lessons.push(
    lesson({
      key: 'rocket-flight',
      lesson: 1,
      summary: '시간선 · 단 분리 · 회전 · 비행 순간 · 두 기체 · 착륙 · 비행 보기',
      title: '로켓 비행',
      description:
        '두 단 로켓으로 위성을 높이 띠까지 올려 내놓고, 떼어 낸 부스터는 엔진으로 속도를 줄여 발사대 곁에 내려앉히세요.',
      objective:
        '로켓은 시간선에 예약한 대로만 납니다. 예약은 시각이나 비행의 순간에 붙고, 떼어 낸 단에도 따로 줄 수 있습니다. 발사한 뒤에는 지켜보며 시간과 시점을 다룹니다.',
      briefing:
        '1단(회수 부스터)이 로켓을 밀어 올리고, 떨어져 나간 뒤 2단이 위성을 더 높이 올립니다. 발사 연소를 조금 남겨야 부스터가 내려올 때 쓸 연료가 있습니다.',
      bodies: [p],
      goals: [
        goal(
          'r1-satellite-goal',
          '위성이 높이 띠 안에서 2초 머무르기',
          hold(
            2,
            all(
              cmp(M('altitude', p.id, { actorId: satId }), 'gte', 0.9),
              cmp(M('altitude', p.id, { actorId: satId }), 'lte', 1.6),
            ),
          ),
          {
            display: { targetId: p.id, min: 1.5, max: 2.2 },
            position: { x: 1.9, y: 0 },
          },
        ),
        goal(
          'r1-booster-goal',
          '회수 부스터를 안전하게 착륙',
          hold(
            0.2,
            all(
              cmp(M('landed', p.id, { actorId: booster.id }), 'gte', 1),
              cmp(M('touchdownSafe', '', { actorId: booster.id }), 'gte', 1),
            ),
          ),
          {
            display: { targetId: p.id, min: 0.6, max: 0.6 },
            position: { x: 0.6, y: 0 },
          },
        ),
      ],
      spawn: { position: { x: 0.605, y: 0 }, velocity: { x: 0, y: 0 } },
      launchBodyId: p.id,
      rocket: {
        payloadMass: 0.05,
        payloads: [{ id: satId, name: '훈련 위성', mass: 0.05, area: 0.001, releaseSpeed: 0 }],
        parts: [booster, upper],
      },
      rules: {
        maxTime: 30,
        timelineDuration: 14,
        commandLimits: { ignite: 4, stop: 4, turn: 3, separate: 1, push: 0 },
      },
      camera: { x: 1.1, y: 0, zoom: 150 },
      startPlan: {
        launch: { x: 1, y: 0 },
        launchDv: 0.45,
        impulses: [],
        engineCommands: [
          { id: 'mistake', time: 0.3, actorId: 'craft', heading: { frame: 'inward', angle: 0 } },
        ],
      },
      reference: {
        launch: { x: 1, y: 0 },
        launchDv: 0.25,
        impulses: [],
        engineCommands: [
          { id: 'drop', time: 0.6, actorId: 'craft', separate: true },
          { id: 'aim', time: 0.65, actorId: 'craft', heading: { frame: 'prograde', angle: 0 } },
          { id: 'up', time: 0.7, actorId: 'craft', throttle: 1 },
          {
            id: 'ucut',
            time: 0.8,
            actorId: 'craft',
            throttle: 0,
            at: 'apo-height',
            altitude: 1.3,
            body: p.id,
          },
          { id: 'sat', time: 3, actorId: 'craft', releasePayload: satId },
          {
            id: 'bturn',
            time: 0.7,
            actorId: booster.id,
            heading: { frame: 'retrograde', angle: 0 },
            at: 'apoapsis',
            body: p.id,
          },
          {
            id: 'bgo',
            time: 0.8,
            actorId: booster.id,
            throttle: 1,
            at: 'altitude',
            altitude: 0.08,
            body: p.id,
          },
          { id: 'bcut', time: 0.9, actorId: booster.id, throttle: 0, at: 'speed', altitude: 0.01 },
          {
            id: 'bstand',
            time: 1.0,
            actorId: booster.id,
            heading: { frame: 'outward', angle: 0 },
          },
        ],
      },
      steps: [
        {
          part: A,
          id: 'goals',
          label: '성공 조건 확인하기',
          detail:
            "왼쪽 위 '브리핑 · 성공 조건'을 누르면 무엇을 해야 성공인지 나옵니다. 이 훈련은 위성과 부스터, 두 목표를 모두 채워야 합니다.",
          target: '#goal-details',
          check: { action: 'goals' },
        },
        {
          part: A,
          id: 'remove',
          label: '잘못 놓인 회전 칩 지우기',
          detail:
            "시간선의 '회전' 칩은 기수를 행성 쪽으로 돌립니다. 칩을 눌러 카드 아래의 삭제를 누르세요.",
          target: '.timeline-event.turn',
          check: { plan: 'removed-start' },
        },
        {
          part: A,
          id: 'burn',
          label: '발사 연소 줄이기',
          detail:
            "시간선 맨 앞의 '발사' 칩을 누르고 '발사 연소'를 절반쯤으로 줄이세요. 남은 연료는 부스터가 내려올 때 씁니다.",
          target: '[data-edit="launch-dv"] || .timeline-event.fixed',
          check: { plan: 'launch-burn' },
        },
        {
          part: A,
          id: 'time',
          label: '시간선에서 시각 고르기',
          detail:
            '시간선의 빈 곳을 누르면 그 시각이 골라집니다. 위쪽 숫자가 고른 시각입니다. 발사 연소가 끝난 뒤(0.6초쯤)를 골라 보세요.',
          target: '#timeline-track',
          check: { action: 'choose-time' },
        },
        {
          part: B,
          id: 'separate',
          label: '분리 예약하기',
          detail:
            "아래 줄의 '분리'를 누르면 고른 시각에 1단을 떼어 냅니다. 다 탄 단을 달고 가면 무겁기만 합니다.",
          target: '[data-tool="separate"]',
          check: { plan: 'separate' },
        },
        {
          part: B,
          id: 'turn',
          label: '회전 예약하기',
          detail:
            "분리 칩 조금 뒤를 고르고 '회전'을 누르세요. 회전은 기체가 향하는 쪽만 바꿉니다. 엔진은 기수가 향한 쪽으로 밉니다.",
          target: '[data-tool="turn"]',
          check: { plan: 'turn' },
        },
        {
          part: B,
          id: 'prograde',
          label: "방향을 '진행 방향'으로",
          detail:
            "회전 카드의 '방향'에서 '진행 방향'을 고르세요. 로켓이 움직이는 쪽으로 기수를 맞추고 그대로 유지합니다. 지도 위 화살표를 끌어 직접 가리킬 수도 있습니다.",
          target: 'select[data-pick="frame"] || .timeline-event.turn',
          check: { plan: 'turn-prograde' },
        },
        {
          part: B,
          id: 'ignite',
          label: '2단 출력 예약하기',
          detail: "'출력'을 누르면 고른 시각에 엔진 켜기 칩이 생깁니다.",
          target: '[data-tool="ignite"]',
          check: { plan: 'ignite' },
        },
        {
          part: B,
          id: 'after-separate',
          label: '출력이 분리 뒤에 오게 하기',
          detail:
            '출력 칩이 분리 칩보다 뒤에 있어야 2단 엔진이 켜집니다. 다음 단의 엔진은 스스로 켜지지 않습니다.',
          target: '.timeline-event.ignite',
          check: { plan: 'ignite-after-separate' },
        },
        {
          part: B,
          id: 'edit',
          label: '출력 세기 바꿔 보기',
          detail:
            '출력 칩을 누르고 카드의 출력 막대를 움직여 보세요. 100%가 가장 셉니다. 다 해 보면 다시 100%로 두세요.',
          target: '[data-edit="output"] || .timeline-event.ignite',
          check: { action: 'edit' },
        },
        {
          part: B,
          id: 'move',
          label: '칩을 끌어 시각 옮기기',
          detail:
            '칩을 좌우로 끌면 실행 시각이 바뀝니다. 출력 칩이 분리 칩보다 앞으로 가지 않게 하세요.',
          target: '.timeline-event.ignite || .timeline-event',
          check: { action: 'move' },
        },
        {
          part: B,
          id: 'stop',
          label: '끄기 예약하기',
          detail:
            "'끄기'를 누르세요. 처음에는 '시각'으로 놓여, 칩을 놓은 시각에 엔진을 끕니다. 출력 칩과는 따로 움직입니다.",
          target: '[data-tool="stop"]',
          check: { plan: 'stop' },
          passing: true,
        },
        {
          part: B,
          id: 'orbit-cut',
          label: '끄기를 궤도 높이로 바꾸기',
          detail:
            "끄기 카드에서 '궤도 높이' → '먼 끝(원지점)'을 고르고 1.3쯤으로 정하세요. 2단이 날아갈 가장 높은 곳이 그 높이에 이르는 순간 꺼집니다.",
          target: '[data-cut="orbit"] || [data-cut="apo"] || .timeline-event.stop',
          check: { plan: 'stop-orbit' },
        },
        {
          part: B,
          id: 'deploy',
          label: '위성 분리 예약하기',
          detail:
            "2단이 가장 높이 오를 무렵(3초쯤)을 고르고 '위성 분리'를 누르세요. 실려 있는 위성을 그 순간의 길에 내놓습니다.",
          target: '[data-tool="deploy"]',
          check: { plan: 'deploy' },
        },
        {
          part: C,
          id: 'booster',
          label: '부스터에게 회전 예약 주기',
          detail:
            "'회전'을 하나 더 예약하고 카드의 '조작할 기체'를 '회수 부스터'로 바꾸세요. 떼어 낸 단도 따로 조작할 수 있습니다.",
          target: '[data-edit="actor"] || [data-tool="turn"]',
          check: { plan: 'other-actor' },
        },
        {
          part: C,
          id: 'retro',
          label: "부스터 기수를 '진행 반대'로",
          detail:
            "같은 카드의 '방향'에서 '진행 반대'를 고르세요. 움직임 반대쪽으로 밀어야 느려집니다.",
          target: 'select[data-pick="frame"] || .timeline-event.turn',
          check: { plan: 'turn-retrograde' },
        },
        {
          part: C,
          id: 'apoapsis',
          label: '부스터 회전을 원점에 붙이기',
          detail:
            "회전 칩을 시간선의 '원점' 표시 위로 끌어 놓으세요(카드의 '순간에 맞추기'도 됩니다). 몇 초인지 몰라도 부스터가 가장 높은 곳에 닿아 떨어지기 시작하는 순간 돕니다.",
          target: '.moment.apoapsis || [data-match] || .timeline-event.turn',
          check: { plan: 'attach-apoapsis' },
        },
        {
          part: C,
          id: 'low',
          label: '부스터 출력을 지면 접근에 붙이기',
          detail:
            "부스터에게 출력을 예약하고 칩을 '지면 접근' 표시 위에 놓으세요. 카드의 '내려오며 지날 높이'로 몇 u 위에서 켤지 정합니다(0.05~0.1쯤).",
          target: '.moment.low || [data-match] || [data-tool="ignite"]',
          check: { plan: 'attach-altitude' },
        },
        {
          part: C,
          id: 'speed-cut',
          label: '부스터 끄기를 속력으로 정하기',
          detail:
            "부스터에게 끄기를 예약하고 카드에서 '속력'을 고른 뒤 거의 멈출 만큼 작게 정하세요. 느려지면 엔진이 꺼집니다.",
          target: '[data-cut="speed"] || [data-tool="stop"]',
          check: { plan: 'stop-speed' },
        },
        {
          part: C,
          id: 'upright',
          label: "끈 뒤에 '바깥쪽'으로 세우기",
          detail:
            "부스터에게 회전을 하나 더 예약해 방향을 '바깥쪽'으로 고르세요. 똑바로 서서 닿습니다. 크게 기운 채 닿으면 넘어집니다.",
          target: '[data-tool="turn"] || select[data-pick="frame"]',
          check: { plan: 'turn-outward' },
        },
        {
          part: D,
          id: 'launch',
          label: '발사하기',
          detail:
            "오른쪽 아래 '발사'를 누르면 예약이 순서대로 실행됩니다. 발사한 뒤에는 계획을 바꿀 수 없습니다.",
          target: '#launch',
          check: { action: 'launch' },
        },
        {
          part: D,
          id: 'pause',
          label: '시간 멈추기',
          detail:
            '정지 버튼을 누르면 시간이 멈춥니다. 오른쪽 계기에서 속력과 높이를 읽어 보세요. 다시 누르면 이어집니다.',
          target: '#pause',
          check: { action: 'pause' },
        },
        {
          part: D,
          id: 'rate',
          label: '배속 바꾸기',
          detail: '배속 막대를 끌면 비행을 빠르게 또는 느리게 봅니다. 결과는 달라지지 않습니다.',
          target: '#rate-range || #rate',
          check: { action: 'rate' },
        },
        {
          part: D,
          id: 'drop',
          label: '1단이 떨어지고 2단이 켜지는 것 보기',
          detail: '분리되는 순간 빈 1단이 떨어져 나가고, 예약한 출력으로 2단이 불을 뿜습니다.',
          target: '#world',
          check: { action: 'upper-engine' },
        },
        {
          part: D,
          id: 'view',
          label: '시점 바꾸기',
          detail:
            "'시점' 버튼을 누를 때마다 본체 → 떨어진 부스터·내놓은 위성 → 자유 시점으로 바뀝니다. 휠로 확대·축소, WASD로 지도를 옮길 수 있습니다.",
          target: '#follow',
          check: { action: 'follow' },
        },
        {
          part: D,
          id: 'win',
          label: '위성은 띠 안에, 부스터는 땅 위에',
          detail:
            "위성이 띠에 못 미치면 끄는 높이를 올리세요. 부스터가 부딪히면 더 높이서, 공중에서 멈추면 더 낮게 켜세요. 고친 뒤 '다시 발사'(R)합니다.",
          target: '#landing-readout || #world',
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
  const plan = (hold) => ({
    launch: { x: 0.4 * Math.cos(Math.PI / 4), y: 0.4 * Math.sin(Math.PI / 4) },
    ...(hold === undefined
      ? {}
      : { launchHold: { at: 'phase', atAngle: hold, phaseTarget: beaconId } }),
    impulses: [
      {
        id: 'match',
        time: 3,
        vector: { x: 0.1, y: 0 },
        heading: { frame: 'match', angle: 0, targetId: beaconId },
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
      summary: '발사 방향 · 발사 시점 · 추진 · 속도 맞추기 · 다시보기 · 비교',
      title: '냉가스 기체와 비행 기록',
      description:
        '행성을 도는 표지가 알맞은 곳에 올 때 발사하고, 가까워지면 표지와 속도를 맞춰 곁에 머무르세요. 빗나가면 기록을 보고 한 가지만 고칩니다.',
      objective:
        '엔진 없는 냉가스 기체는 발사 방향과 세기를 직접 정하고, 짧은 추진으로 속도를 바꿉니다. 비행은 기록으로 남습니다. 다시보기로 살피고 계획을 복사해 한 가지만 바꾸면 무엇이 결과를 바꿨는지 분명해집니다.',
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
      reference: plan(-30),
      steps: [
        {
          part: A,
          id: 'angle',
          label: '발사 방향 정하기',
          detail:
            "'발사' 칩을 누르고 다이얼이나 막대로 방향을 바꾸세요. 위(바깥쪽)에서 진행 방향으로 45°쯤 기울이면 비스듬히 날아갑니다. 엔진이 없으니 발사가 곧 가장 큰 밀기입니다.",
          target: '[data-edit="launch-angle"] || .timeline-event.fixed',
          check: { plan: 'launch-angle' },
        },
        {
          part: A,
          id: 'hold',
          label: '발사를 목표 각도에 맞추기',
          detail:
            "같은 카드에서 발사를 '목표 각도에서'로 바꾸세요. 표지가 정한 각도만큼 앞설 때까지 발사대에서 기다립니다. 각도는 우선 그대로 두세요. 맞는 값은 2부에서 찾습니다.",
          target: '[data-seg-pick="hold"][data-value="phase"] || .timeline-event.fixed',
          check: { plan: 'launch-hold' },
        },
        {
          part: A,
          id: 'push',
          label: '추진 예약하기',
          detail: "아래 줄의 '추진'을 누르세요. 냉가스를 짧게 뿜어 속도를 바꿉니다.",
          target: '[data-tool="push"]',
          check: { plan: 'push' },
        },
        {
          part: A,
          id: 'match',
          label: "방향을 '목표와 속도 맞추기'로",
          detail:
            "추진 카드의 방향에서 '목표와 속도 맞추기'를 고르세요. 표지에 대한 움직임을 줄이는 쪽으로 뿜습니다.",
          target: 'select[data-pick="frame"] || .timeline-event.push',
          check: { plan: 'push-match' },
        },
        {
          part: A,
          id: 'near',
          label: '추진을 접근 순간에 붙이기',
          detail:
            "추진 칩을 시간선의 '근접' 표시 위에 놓으세요. 카드에서 표지에 얼마나 다가갔을 때 뿜을지 정합니다(0.3 u쯤). 세기는 처음 값 그대로 두세요.",
          target: '.moment.near || [data-match] || .timeline-event.push',
          check: { plan: 'attach-near' },
        },
        {
          part: A,
          id: 'launch',
          label: '발사하기',
          detail: '표지가 정한 각도에 올 때까지 기다렸다가 떠납니다. 배속을 올려도 됩니다.',
          target: '#launch',
          check: { action: 'launch' },
        },
        {
          part: B,
          id: 'end',
          label: '비행 끝내기',
          detail:
            "표지와 엇갈렸으면 '비행 종료'로 끝내세요. 끝까지 지켜봐도 됩니다. 비행은 기록으로 남습니다.",
          target: '#abort || #world',
          check: { action: 'observe' },
        },
        {
          part: B,
          id: 'records',
          label: '비행 기록 열기',
          detail: "'기록' 버튼을 누르면 지난 비행들이 카드로 남아 있습니다.",
          target: '#notes',
          check: { action: 'records' },
        },
        {
          part: B,
          id: 'replay',
          label: '지난 비행 다시보기',
          detail: '기록 카드의 재생 버튼을 누르세요. 지난 비행이 그대로 다시 재생됩니다.',
          target: '[data-trial-replay] || #notes',
          check: { action: 'replay' },
        },
        {
          part: B,
          id: 'seek',
          label: '재생 막대로 순간 찾기',
          detail:
            '시간선을 끌어 표지에 가장 가까웠던 순간을 찾으세요. 표지보다 먼저 왔는지 늦게 왔는지 보면, 표지가 얼마나 앞서 있을 때 떠나야 할지 감이 옵니다.',
          target: '#flight-scrub || #timeline-track',
          check: { action: 'seek' },
        },
        {
          part: B,
          id: 'copy',
          label: '그 계획을 복사해 오기',
          detail: '기록 카드의 복사 버튼은 그 비행의 계획을 지금 계획으로 가져옵니다.',
          target: '[data-trial-copy] || #replay-exit || #notes',
          check: { action: 'copy' },
        },
        {
          part: B,
          id: 'change',
          label: '발사 각도만 바꿔 다시 발사',
          detail:
            '발사 칩의 목표 각도만 바꾸고 발사하세요. 처음 값(0°)으로는 표지와 엇갈립니다. −30°쯤으로 바꿔 보세요. 하나만 바꿔야 무엇이 결과를 바꿨는지 알 수 있습니다.',
          target: '.timeline-event.fixed || #launch',
          check: { action: 'single-change' },
        },
        {
          part: B,
          id: 'compare',
          label: '두 비행 비교하기',
          detail: "기록의 '시간별 비교' 막대를 움직이면 같은 시각의 두 비행이 나란히 보입니다.",
          target: '#replay-time || #notes',
          check: { action: 'compare' },
        },
        {
          part: B,
          id: 'win',
          label: '표지 곁에서 속도 맞춰 머무르기',
          detail: '아직 엇갈리면 각도를 조금 더 고치고, 곁을 스쳐 지나가면 추진 세기를 바꾸세요.',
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
