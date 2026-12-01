// The training course, built as stage files: node scripts/tutorial/build.mjs --write
import { writeFileSync, readdirSync, readFileSync, unlinkSync } from 'node:fs';
import { uid, C, M, cmp, all, hold, seq, band, planet, part, goal, lesson } from './lib.mjs';

const P = (key) => planet(key, '훈련 행성', 0.6, 0.08, '#65978b');
const lessons = [];

// 1 · 발사하고 지켜보기 ------------------------------------------------------------
{
  const p = P('l1-planet');
  lessons.push(
    lesson({
      key: 'launch',
      lesson: 1,
      summary: '발사 연소 · 일시정지 · 배속 · 시점',
      title: '발사하고 지켜보기',
      description:
        '발사 연소를 줄여 가장 높은 곳이 높이 띠 안에 오게 하세요. 비행을 멈추고 배속과 시점도 바꿔 봅니다.',
      objective:
        '발사 칩에서 발사 연소의 크기를 정합니다. 비행 중에는 시간을 멈추고, 빠르게 보고, 시점을 옮길 수 있습니다.',
      briefing:
        '엔진을 끄면 로켓은 점점 느려지다가 가장 높은 곳에서 멈칫하고 다시 떨어집니다. 연료를 끝까지 태우면 띠보다 훨씬 높이 날아갑니다.',
      bodies: [p],
      goals: [
        goal('l1-goal', '높이 띠 안에서 3초 머무르기', hold(3, band('altitude', p.id, 0.9, 1.6)), {
          display: { targetId: p.id, min: 1.5, max: 2.2 },
          position: { x: 1.8, y: 0 },
        }),
      ],
      spawn: { position: { x: 0.605, y: 0 }, velocity: { x: 0, y: 0 } },
      launchBodyId: p.id,
      rocket: {
        payloadMass: 0.2,
        parts: [
          part('l1-engine', '훈련 엔진', {
            dryMass: 0.3,
            fuelMass: 0.4,
            thrust: 1.0,
            exhaustSpeed: 1.0,
          }),
        ],
      },
      rules: {
        maxTime: 30,
        timelineDuration: 12,
        commandLimits: { ignite: 0, stop: 0, turn: 0, separate: 0, push: 0 },
      },
      camera: { x: 1.1, y: 0, zoom: 170 },
      reference: { launch: { x: 1, y: 0 }, launchDv: 0.4, impulses: [] },
      steps: [
        {
          id: 'goals',
          label: '성공 조건 확인하기',
          detail:
            "왼쪽 위 '브리핑 · 성공 조건'을 누르면 무엇을 해야 성공인지 나옵니다. 지도에 점선으로 그려진 띠가 목표 높이입니다.",
          target: '#goal-details',
          check: { action: 'goals' },
        },
        {
          id: 'burn',
          label: '발사 연소 줄이기',
          detail:
            "시간선 맨 앞의 '발사' 칩을 누르세요. 카드의 '발사 연소'를 왼쪽으로 줄이면 연료를 덜 태웁니다. 끝까지 태우면 띠를 훨씬 지나칩니다.",
          target: '[data-edit="launch-dv"] || .timeline-event.fixed',
          check: { plan: 'launch-burn' },
        },
        {
          id: 'launch',
          label: '발사하기',
          detail:
            "오른쪽 아래 '발사'를 누르면 계획대로 날아갑니다. 발사한 뒤에는 계획을 바꿀 수 없습니다.",
          target: '#launch',
          check: { action: 'launch' },
        },
        {
          id: 'pause',
          label: '시간 멈추기',
          detail:
            '비행 중에 정지 버튼을 누르면 시간이 멈춥니다. 오른쪽 계기에서 속력과 높이를 읽어 보세요. 다시 누르면 이어집니다.',
          target: '#pause',
          check: { action: 'pause' },
        },
        {
          id: 'rate',
          label: '배속 바꾸기',
          detail: '배속 막대를 끌면 비행을 빠르게 또는 느리게 봅니다. 결과는 달라지지 않습니다.',
          target: '#rate-range || #rate',
          check: { action: 'rate' },
        },
        {
          id: 'follow',
          label: '시점 바꾸기',
          detail:
            "'시점' 버튼은 지도가 로켓을 따라가게 하거나 풀어 줍니다. 휠로 확대·축소, WASD로 지도를 옮길 수 있습니다.",
          target: '#follow',
          check: { action: 'follow' },
        },
        {
          id: 'win',
          label: '높이 띠에서 3초 머무르기',
          detail:
            "가장 높은 곳이 띠보다 낮으면 발사 연소를 늘리고, 지나치면 줄인 뒤 '다시 발사'(R)하세요.",
          target: '#world',
          check: { won: true },
        },
      ],
    }),
  );
}

// 2 · 시간선에 예약하기 ----------------------------------------------------------
{
  const p = planet('l2-planet', '훈련 행성', 0.6, 0.15, '#65978b');
  lessons.push(
    lesson({
      key: 'timeline',
      lesson: 2,
      summary: '예약 추가 · 값 바꾸기 · 옮기기 · 지우기 · 연소 시간 끄기',
      title: '시간선에 예약하기',
      description: '떨어지는 로켓에 엔진 출력과 끄기를 예약해 위쪽 높이 띠까지 올려 보내세요.',
      objective:
        '조작은 시간선에 예약합니다. 칩을 눌러 값을 바꾸고, 끌어서 시각을 옮기고, 필요 없는 칩은 지웁니다. 발사하면 예약대로 실행됩니다.',
      briefing:
        '로켓은 공중에 멈춘 채 시작해 곧 떨어집니다. 엔진은 스스로 켜지지 않습니다. 언제 켜고 언제 끌지 시간선에 예약하세요.',
      bodies: [p],
      goals: [
        goal(
          'l2-goal',
          '높이 띠 안에서 2초 머무르기',
          hold(2, all(band('altitude', p.id, 0.45, 1.05), cmp(M('throttle'), 'eq', 0))),
          {
            display: { targetId: p.id, min: 1.05, max: 1.65 },
            position: { x: 1.3, y: 0 },
          },
        ),
      ],
      spawn: { position: { x: 0.9, y: 0 }, velocity: { x: 0, y: 0 } },
      rocket: {
        payloadMass: 0.1,
        parts: [
          part('l2-engine', '훈련 엔진', {
            dryMass: 0.5,
            fuelMass: 0.12,
            thrust: 0.24,
            exhaustSpeed: 6.0,
          }),
        ],
      },
      rules: {
        maxTime: 25,
        timelineDuration: 10,
        commandLimits: { ignite: 3, stop: 3, turn: 1, separate: 0, push: 0 },
      },
      camera: { x: 0.9, y: 0, zoom: 220 },
      startPlan: {
        launch: { x: 0, y: 0 },
        impulses: [],
        engineCommands: [
          { id: 'mistake', time: 0.3, actorId: 'craft', heading: { frame: 'inward', angle: 0 } },
        ],
      },
      reference: {
        launch: { x: 0, y: 0 },
        impulses: [],
        engineCommands: [
          { id: 'go', time: 0.3, actorId: 'craft', throttle: 1 },
          {
            id: 'cut',
            time: 0.4,
            actorId: 'craft',
            throttle: 0,
            at: 'after',
            ref: 'go',
            delay: 1.9,
          },
        ],
      },
      steps: [
        {
          id: 'remove',
          label: '잘못 놓인 회전 칩 지우기',
          detail:
            "시간선의 '회전' 칩은 기수를 행성 쪽으로 돌립니다. 칩을 눌러 카드 아래의 삭제를 누르세요.",
          target: '.timeline-event.turn',
          check: { plan: 'removed-start' },
        },
        {
          id: 'time',
          label: '시간선에서 시각 고르기',
          detail: '시간선의 빈 곳을 누르면 그 시각이 골라집니다. 위쪽 숫자가 고른 시각입니다.',
          target: '#timeline-track',
          check: { action: 'choose-time' },
        },
        {
          id: 'ignite',
          label: '출력 예약하기',
          detail: "아래 줄의 '출력'을 누르면 고른 시각에 엔진 켜기 칩이 생깁니다.",
          target: '[data-tool="ignite"]',
          check: { plan: 'ignite' },
        },
        {
          id: 'edit',
          label: '출력 세기 바꿔 보기',
          detail:
            '출력 칩을 누르고 카드의 출력 막대를 움직여 보세요. 100%가 가장 셉니다. 다 해 보면 다시 100%로 두세요.',
          target: '[data-edit="output"] || .timeline-event.ignite',
          check: { action: 'edit' },
        },
        {
          id: 'move',
          label: '칩을 끌어 시각 옮기기',
          detail:
            '출력 칩을 좌우로 끌면 실행 시각이 바뀝니다. 너무 늦으면 땅에 닿기 전에 못 올라갑니다.',
          target: '.timeline-event.ignite',
          check: { action: 'move' },
        },
        {
          id: 'stop',
          label: '끄기를 연소 시간으로 예약하기',
          detail:
            "'끄기'를 누르고 카드에서 '연소 시간'을 고르세요. 켠 뒤 몇 초 동안 태울지 정합니다. 엔진을 끄지 않으면 연료가 떨어질 때까지 올라갑니다.",
          target: '[data-cut="length"] || [data-tool="stop"]',
          check: { plan: 'stop-length' },
        },
        {
          id: 'launch',
          label: '발사하기',
          detail: "'발사'를 누르면 예약이 시간선 순서대로 실행됩니다.",
          target: '#launch',
          check: { action: 'launch' },
        },
        {
          id: 'win',
          label: '엔진을 끈 채 높이 띠에서 2초 머무르기',
          detail: '띠에 못 미치면 연소 시간을 늘리고, 지나치면 줄이세요.',
          target: '#world',
          check: { won: true },
        },
      ],
    }),
  );
}

// 3 · 방향 돌리기 ---------------------------------------------------------------
{
  const p = P('l3-planet');
  lessons.push(
    lesson({
      key: 'turn',
      lesson: 3,
      summary: '회전 · 진행 방향 · 관성 비행',
      title: '방향 돌리기',
      description:
        '행성을 도는 로켓의 기수를 진행 방향으로 돌린 뒤 밀어서 바깥 띠까지 궤도를 키우세요.',
      objective:
        '회전은 기체가 향하는 쪽만 바꿉니다. 엔진은 기수가 향한 쪽으로 밉니다. 진행 방향으로 밀면 궤도의 반대편이 높아집니다.',
      briefing:
        '로켓은 지금 움직이는 방향의 반대쪽을 보고 있습니다. 그대로 엔진을 켜면 느려져 행성으로 떨어집니다. 먼저 돌리고, 다 돌아간 뒤에 켜세요.',
      bodies: [p],
      goals: [
        goal(
          'l3-goal',
          '엔진을 끈 채 바깥 띠에서 2초 머무르기',
          hold(2, all(band('distance', p.id, 1.5, 1.8), cmp(M('throttle'), 'eq', 0))),
          {
            display: { targetId: p.id, min: 1.5, max: 1.8 },
            position: { x: -1.65, y: 0 },
          },
        ),
      ],
      spawn: { position: { x: 1.0, y: 0 }, velocity: { x: 0, y: Math.sqrt(0.08) } },
      launchAngle: -Math.PI / 2,
      rocket: {
        payloadMass: 0.1,
        parts: [
          part('l3-engine', '궤도 엔진', {
            dryMass: 0.4,
            fuelMass: 0.1,
            thrust: 0.03,
            exhaustSpeed: 3.0,
          }),
        ],
      },
      rules: {
        maxTime: 30,
        timelineDuration: 12,
        commandLimits: { ignite: 3, stop: 3, turn: 3, separate: 0, push: 0 },
      },
      camera: { x: 0, y: 0, zoom: 140 },
      reference: {
        launch: { x: 0, y: 0 },
        impulses: [],
        engineCommands: [
          { id: 'aim', time: 0.2, actorId: 'craft', heading: { frame: 'prograde', angle: 0 } },
          { id: 'go', time: 2.0, actorId: 'craft', throttle: 1 },
          {
            id: 'cut',
            time: 2.1,
            actorId: 'craft',
            throttle: 0,
            at: 'after',
            ref: 'go',
            delay: 1.2,
          },
        ],
      },
      steps: [
        {
          id: 'turn',
          label: '회전 예약하기',
          detail: "아래 줄의 '회전'을 누르면 기수를 돌리는 칩이 생깁니다.",
          target: '[data-tool="turn"]',
          check: { plan: 'turn' },
        },
        {
          id: 'prograde',
          label: "방향을 '진행 방향'으로",
          detail:
            "회전 카드의 '방향'에서 '진행 방향'을 고르세요. 로켓이 움직이는 쪽으로 기수를 맞추고 그대로 유지합니다. 지도 위 화살표를 끌어 직접 가리킬 수도 있습니다.",
          target: 'select[data-pick="frame"] || .timeline-event.turn',
          check: { plan: 'turn-prograde' },
        },
        {
          id: 'ignite',
          label: '회전 뒤에 출력 예약하기',
          detail:
            '회전 칩보다 뒤에 출력을 놓으세요. 출력은 회전이 끝나 기수가 맞춰진 뒤에 켜집니다.',
          target: '[data-tool="ignite"]',
          check: { plan: 'ignite' },
        },
        {
          id: 'stop',
          label: '끄기 예약하기',
          detail: '짧게 밀고 끄세요. 오래 밀수록 궤도의 반대편이 더 높아집니다.',
          target: '[data-tool="stop"]',
          check: { plan: 'stop' },
        },
        {
          id: 'launch',
          label: '발사하기',
          detail: "'발사'로 계획을 실행합니다.",
          target: '#launch',
          check: { action: 'launch' },
        },
        {
          id: 'coast',
          label: '엔진을 끈 뒤의 움직임 보기',
          detail:
            '엔진이 꺼져도 로켓은 계속 나아가고, 행성의 중력이 길을 휘게 합니다. 밀었던 곳의 반대편에서 가장 높아집니다.',
          target: '#world',
          check: { flight: 'coast' },
        },
        {
          id: 'win',
          label: '엔진을 끈 채 바깥 띠에서 2초 머무르기',
          detail: '띠에 못 미치면 더 오래, 지나치면 더 짧게 미세요.',
          target: '#world',
          check: { won: true },
        },
      ],
    }),
  );
}

// 4 · 비행 순간에 맞추기 ---------------------------------------------------------
{
  const p = P('l4-planet');
  lessons.push(
    lesson({
      key: 'moments',
      lesson: 4,
      summary: '원점에 붙이기 · 궤도 높이로 끄기',
      title: '비행 순간에 맞추기',
      description:
        '타원 궤도의 가장 먼 곳(원점)에서 엔진을 켜고, 궤도의 가까운 끝이 충분히 올라오면 끄세요. 둥근 궤도가 됩니다.',
      objective:
        '예약은 시각 대신 비행의 순간(원점·근점·접근·높이)에 붙일 수 있습니다. 끄기는 연소 시간 대신 속력이나 궤도 높이로 정할 수 있습니다.',
      briefing:
        '로켓은 길쭉한 궤도를 돕니다. 가장 먼 곳에서 진행 방향으로 밀면 반대편(가까운 끝)이 올라옵니다. 언제 원점에 닿는지 몰라도, 예약을 원점에 붙이면 그 순간에 실행됩니다.',
      bodies: [p],
      goals: [
        goal(
          'l4-goal',
          '엔진을 끈 채 둥근 띠에서 15초 머무르기',
          hold(15, all(band('distance', p.id, 1.85, 2.15), cmp(M('throttle'), 'eq', 0))),
          {
            display: { targetId: p.id, min: 1.85, max: 2.15 },
            position: { x: -2, y: 0 },
          },
        ),
      ],
      spawn: { position: { x: 1.0, y: 0 }, velocity: { x: 0, y: Math.sqrt((2 * 0.08 * 2) / 3) } },
      launchAngle: Math.PI / 2,
      rocket: {
        payloadMass: 0.1,
        parts: [
          part('l4-engine', '궤도 엔진', {
            dryMass: 0.4,
            fuelMass: 0.1,
            thrust: 0.012,
            exhaustSpeed: 3.0,
          }),
        ],
      },
      rules: {
        maxTime: 60,
        timelineDuration: 30,
        commandLimits: { ignite: 3, stop: 3, turn: 3, separate: 0, push: 0 },
      },
      camera: { x: -0.5, y: 0, zoom: 110 },
      reference: {
        launch: { x: 0, y: 0 },
        impulses: [],
        engineCommands: [
          { id: 'aim', time: 1, actorId: 'craft', heading: { frame: 'prograde', angle: 0 } },
          { id: 'go', time: 2, actorId: 'craft', throttle: 1, at: 'apoapsis' },
          {
            id: 'cut',
            time: 2.1,
            actorId: 'craft',
            throttle: 0,
            at: 'peri-height',
            altitude: 1.35,
            body: p.id,
          },
        ],
      },
      steps: [
        {
          id: 'prograde',
          label: '기수를 진행 방향으로 돌리기',
          detail:
            "회전을 예약하고 방향을 '진행 방향'으로 고르세요. 원점에 닿을 무렵 기수가 앞을 보고 있어야 합니다.",
          target: '[data-tool="turn"] || select[data-pick="frame"]',
          check: { plan: 'turn-prograde' },
        },
        {
          id: 'apo',
          label: '출력을 원점에 붙이기',
          detail:
            "출력을 예약한 뒤 칩을 시간선의 '원점' 표시 위로 끌어 놓으세요(카드의 '순간에 맞추기'도 됩니다). 몇 초인지 몰라도 실제로 원점에 닿는 순간 켜집니다.",
          target: '.moment.apoapsis || [data-match] || [data-tool="ignite"]',
          check: { plan: 'attach-apoapsis' },
        },
        {
          id: 'orbit-cut',
          label: '끄기를 궤도 높이로 정하기',
          detail:
            "끄기 카드에서 '궤도 높이' → '가까운 끝(근지점)'을 고르고, 가까운 끝이 띠 높이에 올라왔을 때 꺼지게 하세요.",
          target: '[data-cut="orbit"] || [data-cut="peri"] || [data-tool="stop"]',
          check: { plan: 'stop-orbit' },
        },
        {
          id: 'launch',
          label: '발사하기',
          detail: '원점까지는 시간이 걸립니다. 배속을 올려도 됩니다.',
          target: '#launch',
          check: { action: 'launch' },
        },
        {
          id: 'win',
          label: '둥근 띠에서 15초 머무르기',
          detail: '궤도가 띠보다 안쪽으로 처지면 끄는 높이를 올리고, 바깥으로 나가면 낮추세요.',
          target: '#world',
          check: { won: true },
        },
      ],
    }),
  );
}

// 5 · 단 분리와 다음 엔진 --------------------------------------------------------
{
  const p = planet('l5-planet', '훈련 행성', 0.6, 0.15, '#65978b');
  lessons.push(
    lesson({
      key: 'staging',
      lesson: 5,
      summary: '단 분리 · 다음 단 점화 · 떨어진 단 보기',
      title: '빈 단 떼고 다음 엔진 켜기',
      description:
        '연료를 다 쓴 1단을 떼어 내고 2단 엔진을 켜서 1단만으로는 닿지 않는 높이 띠까지 올라가세요.',
      objective:
        '분리는 다 쓴 단을 버려 기체를 가볍게 합니다. 다음 단 엔진은 스스로 켜지지 않으니 분리 뒤에 출력을 예약합니다.',
      briefing: '1단만 태우면 띠 아래에서 멈춥니다. 1단이 다 타면 떼어 내고, 그 뒤에 2단을 켜세요.',
      bodies: [p],
      goals: [
        goal(
          'l5-goal',
          '엔진을 끈 채 높이 띠에서 3초 머무르기',
          hold(3, all(band('altitude', p.id, 1.0, 1.8), cmp(M('throttle'), 'eq', 0))),
          {
            display: { targetId: p.id, min: 1.6, max: 2.4 },
            position: { x: 2, y: 0 },
          },
        ),
      ],
      spawn: { position: { x: 0.605, y: 0 }, velocity: { x: 0, y: 0 } },
      launchBodyId: p.id,
      rocket: {
        payloadMass: 0.1,
        parts: [
          part('l5-stage1', '1단 · 상승 부스터', {
            dryMass: 0.4,
            fuelMass: 0.25,
            thrust: 1.2,
            exhaustSpeed: 1.0,
          }),
          part('l5-stage2', '2단 · 위쪽 엔진', {
            dryMass: 0.1,
            fuelMass: 0.06,
            thrust: 0.4,
            exhaustSpeed: 1.0,
          }),
        ],
      },
      rules: {
        maxTime: 30,
        timelineDuration: 12,
        commandLimits: { ignite: 2, stop: 2, turn: 0, separate: 1, push: 0 },
      },
      camera: { x: 1.2, y: 0, zoom: 140 },
      reference: {
        launch: { x: 1, y: 0 },
        impulses: [],
        engineCommands: [
          { id: 'drop', time: 0.8, actorId: 'craft', separate: true },
          { id: 'go', time: 1.0, actorId: 'craft', throttle: 1 },
        ],
      },
      steps: [
        {
          id: 'separate',
          label: '분리 예약하기',
          detail: "1단은 발사 직후 금방 다 탑니다. '분리'를 눌러 1단이 다 탄 뒤의 시각에 놓으세요.",
          target: '[data-tool="separate"]',
          check: { plan: 'separate' },
        },
        {
          id: 'upper',
          label: '분리 뒤에 2단 출력 예약하기',
          detail: '분리 칩보다 뒤에 출력을 놓으세요. 다음 단의 엔진은 스스로 켜지지 않습니다.',
          target: '[data-tool="ignite"]',
          check: { plan: 'ignite-after-separate' },
        },
        {
          id: 'launch',
          label: '발사하기',
          detail: "'발사'로 계획을 실행합니다.",
          target: '#launch',
          check: { action: 'launch' },
        },
        {
          id: 'drop',
          label: '1단이 떨어지는 것 보기',
          detail: '분리되는 순간 빈 1단이 떨어져 나가고 로켓이 가벼워집니다.',
          target: '#world',
          check: { action: 'separate' },
        },
        {
          id: 'upper-on',
          label: '2단 엔진이 켜지는 것 보기',
          detail: '분리 뒤 예약한 출력으로 2단이 불을 뿜습니다.',
          target: '#world',
          check: { action: 'upper-engine' },
        },
        {
          id: 'vehicle',
          label: '떨어진 1단으로 시점 옮기기',
          detail: "'시점' 버튼을 여러 번 누르면 본체 → 떨어진 단 → 자유 시점 순서로 바뀝니다.",
          target: '#follow',
          check: { action: 'vehicle' },
        },
        {
          id: 'win',
          label: '엔진을 끈 채 높이 띠에서 3초 머무르기',
          detail: '분리가 늦으면 1단의 빈 무게를 오래 끌고 갑니다. 다 탄 뒤 곧 떼어 내세요.',
          target: '#world',
          check: { won: true },
        },
      ],
    }),
  );
}

// 6 · 속도 줄여 내려앉기 --------------------------------------------------------
{
  const m = planet('l6-moon', '훈련 위성', 0.3, 0.008, '#a7a39a', { kind: 'moon' });
  lessons.push(
    lesson({
      key: 'landing',
      lesson: 6,
      summary: '진행 반대 · 지면 접근 점화 · 속력으로 끄기 · 세우기',
      title: '속도 줄여 내려앉기',
      description:
        '떨어지는 로켓을 움직임 반대쪽으로 돌리고, 지면 가까이에서 엔진을 켜 천천히 내려앉으세요.',
      objective:
        '진행 반대로 밀면 느려집니다. 점화는 "지면 위 높이까지 내려올 때"에, 끄기는 "속력"에 맞출 수 있습니다. 착륙 계기가 속력과 기울기를 한계와 함께 보여 줍니다.',
      briefing:
        '그대로 떨어지면 너무 빨리 부딪칩니다. 기체 한계(속력·기울기) 안에서 닿아야 착륙입니다.',
      bodies: [m],
      goals: [
        goal(
          'l6-goal',
          '훈련 위성에 안전하게 착륙',
          hold(0.2, all(cmp(M('landed', m.id), 'gte', 1), cmp(M('touchdownSafe'), 'gte', 1))),
          {
            display: { targetId: m.id, min: 0.3, max: 0.3 },
            position: { x: 0.3, y: 0 },
          },
        ),
      ],
      spawn: { position: { x: 0.95, y: 0 }, velocity: { x: -0.04, y: 0.03 } },
      launchAngle: 2.45,
      rocket: {
        payloadMass: 0.1,
        parts: [
          part('l6-lander', '착륙선', {
            dryMass: 0.3,
            fuelMass: 0.1,
            thrust: 0.12,
            exhaustSpeed: 2.0,
            maxLandingSpeed: 0.1,
          }),
        ],
      },
      rules: {
        maxTime: 30,
        timelineDuration: 12,
        commandLimits: { ignite: 3, stop: 3, turn: 3, separate: 0, push: 0 },
      },
      camera: { x: 0.4, y: 0.2, zoom: 260 },
      reference: {
        launch: { x: 0, y: 0 },
        impulses: [],
        engineCommands: [
          { id: 'aim', time: 0.3, actorId: 'craft', heading: { frame: 'retrograde', angle: 0 } },
          {
            id: 'go',
            time: 1,
            actorId: 'craft',
            throttle: 1,
            at: 'altitude',
            altitude: 0.2,
            body: m.id,
          },
          { id: 'cut', time: 1.1, actorId: 'craft', throttle: 0, at: 'speed', altitude: 0.02 },
          { id: 'upright', time: 1.2, actorId: 'craft', heading: { frame: 'outward', angle: 0 } },
        ],
      },
      steps: [
        {
          id: 'retro',
          label: "기수를 '진행 반대'로 돌리기",
          detail:
            "회전을 예약하고 방향을 '진행 반대'로 고르세요. 움직임 반대쪽으로 밀면 느려집니다.",
          target: '[data-tool="turn"] || select[data-pick="frame"]',
          check: { plan: 'turn-retrograde' },
        },
        {
          id: 'low',
          label: '출력을 지면 접근에 붙이기',
          detail:
            "출력을 예약해 시간선의 '지면 접근' 표시 위에 놓으세요. 카드의 '내려오며 지날 높이'로 몇 u 위에서 켤지 정합니다.",
          target: '.moment.low || [data-match] || [data-tool="ignite"]',
          check: { plan: 'attach-altitude' },
        },
        {
          id: 'speed-cut',
          label: '끄기를 속력으로 정하기',
          detail:
            "끄기 카드에서 '속력'을 고르고 거의 멈출 만큼 작게 정하세요. 느려지면 엔진이 꺼집니다.",
          target: '[data-cut="speed"] || [data-tool="stop"]',
          check: { plan: 'stop-speed' },
        },
        {
          id: 'upright',
          label: "끈 뒤에 '바깥쪽'으로 세우기",
          detail:
            "회전을 하나 더 예약해 방향을 '바깥쪽'으로 고르세요. 기체가 똑바로 서서 닿습니다. 크게 기운 채 닿으면 넘어집니다.",
          target: '[data-tool="turn"] || select[data-pick="frame"]',
          check: { plan: 'turn-outward' },
        },
        {
          id: 'launch',
          label: '발사하기',
          detail:
            "오른쪽 계기 아래 '지면 상대속도' 판이 내려올 때의 속력과 기울기를 한계와 함께 보여 줍니다.",
          target: '#launch',
          check: { action: 'launch' },
        },
        {
          id: 'win',
          label: '훈련 위성에 안전하게 착륙',
          detail: '너무 빨리 닿으면 더 높이서 켜고, 공중에서 멈춘 뒤 떨어지면 더 낮게 켜세요.',
          target: '#landing-readout || #world',
          check: { won: true },
        },
      ],
    }),
  );
}

// 7 · 두 기체 조작: 부스터와 위성 -------------------------------------------------
{
  const p = planet('l7-planet', '훈련 행성', 0.6, 0.08, '#65978b');
  const booster = part('l7-booster', '회수 부스터', {
    dryMass: 0.3,
    fuelMass: 0.45,
    thrust: 1.2,
    exhaustSpeed: 1.0,
    maxLandingSpeed: 0.12,
  });
  const upper = part('l7-upper', '2단 · 위쪽 엔진', {
    dryMass: 0.1,
    fuelMass: 0.035,
    thrust: 0.4,
    exhaustSpeed: 1.0,
  });
  const satId = uid('l7-satellite');
  lessons.push(
    lesson({
      key: 'two-craft',
      lesson: 7,
      summary: '부스터 조작 · 위성 분리',
      title: '두 기체 다루기',
      description:
        '떼어 낸 부스터를 따로 조작해 안전하게 내려앉히고, 위로 올라간 로켓에서 높이 띠 안에 위성을 내놓으세요.',
      objective:
        '분리된 부스터에도 예약을 줄 수 있습니다(카드의 "조작할 기체"). 위성 분리는 실려 있는 위성을 그 순간의 궤도에 내놓습니다.',
      briefing:
        '발사 연소를 조금 남겨야 부스터가 내려올 때 쓸 연료가 있습니다. 부스터는 위를 향한 채 떨어지니, 지면 가까이에서 켜면 느려집니다.',
      bodies: [p],
      goals: [
        goal(
          'l7-satellite-goal',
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
          'l7-booster-goal',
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
        commandLimits: { ignite: 4, stop: 4, turn: 2, separate: 1, push: 0 },
      },
      camera: { x: 1.1, y: 0, zoom: 150 },
      reference: {
        launch: { x: 1, y: 0 },
        launchDv: 0.2,
        impulses: [],
        engineCommands: [
          { id: 'drop', time: 0.5, actorId: 'craft', separate: true },
          { id: 'up', time: 0.6, actorId: 'craft', throttle: 1 },
          {
            id: 'bgo',
            time: 1.0,
            actorId: booster.id,
            throttle: 1,
            at: 'altitude',
            altitude: 0.05,
            body: p.id,
          },
          { id: 'bcut', time: 1.1, actorId: booster.id, throttle: 0, at: 'speed', altitude: 0.01 },
          { id: 'sat', time: 5, actorId: 'craft', releasePayload: satId },
        ],
      },
      steps: [
        {
          id: 'burn',
          label: '발사 연소 줄여 부스터 연료 남기기',
          detail: "발사 칩의 '발사 연소'를 줄이세요. 남은 연료가 부스터가 내려올 때 쓰입니다.",
          target: '[data-edit="launch-dv"] || .timeline-event.fixed',
          check: { plan: 'launch-burn' },
        },
        {
          id: 'separate',
          label: '분리 예약하기',
          detail: '발사 연소가 끝난 뒤에 부스터를 떼어 내세요.',
          target: '[data-tool="separate"]',
          check: { plan: 'separate' },
        },
        {
          id: 'upper',
          label: '분리 뒤 2단 출력 예약하기',
          detail: '위로 올라갈 2단의 엔진을 켭니다.',
          target: '[data-tool="ignite"]',
          check: { plan: 'ignite-after-separate' },
        },
        {
          id: 'booster',
          label: '부스터에게 예약 주기',
          detail:
            "출력 칩을 하나 더 만들고 카드의 '조작할 기체'를 '회수 부스터'로 바꾸세요. 지면 접근에 붙이고, 끄기도 부스터로 정해 속력으로 끄면 됩니다.",
          target: '[data-edit="actor"] || [data-tool="ignite"]',
          check: { plan: 'other-actor' },
        },
        {
          id: 'deploy',
          label: '위성 분리 예약하기',
          detail:
            "'위성 분리'를 눌러 로켓이 띠 안에 있을 시각에 놓으세요. 위성은 그 순간의 길을 따라갑니다.",
          target: '[data-tool="deploy"]',
          check: { plan: 'deploy' },
        },
        {
          id: 'launch',
          label: '발사하기',
          detail: "'발사'로 계획을 실행합니다.",
          target: '#launch',
          check: { action: 'launch' },
        },
        {
          id: 'vehicle',
          label: '부스터로 시점 옮기기',
          detail: "'시점'을 눌러 떨어지는 부스터를 따라가 보세요. Tab으로도 기체를 바꿉니다.",
          target: '#follow',
          check: { action: 'vehicle' },
        },
        {
          id: 'win',
          label: '위성은 띠 안에, 부스터는 땅 위에',
          detail:
            '두 목표가 모두 끝나야 성공입니다. 부스터가 부딪히면 더 높이서, 공중에서 멈추면 더 낮게 켜세요.',
          target: '#world',
          check: { won: true },
        },
      ],
    }),
  );
}

// 8 · 냉가스 기체: 발사 방향·발사 시점·추진 -----------------------------------------
{
  const p = P('l8-planet');
  const beaconId = uid('l8-beacon');
  lessons.push(
    lesson({
      key: 'cold-gas',
      lesson: 8,
      summary: '발사 방향 · 발사 시점 · 추진 · 속도 맞추기',
      title: '발사 시점과 추진',
      description:
        '행성을 도는 표지가 알맞은 곳에 올 때 발사하고, 가까워지면 표지와 속도를 맞추는 추진으로 곁에 머무르세요.',
      objective:
        '엔진 없는 냉가스 기체는 발사 방향과 세기를 직접 정하고, 짧은 추진으로 속도를 바꿉니다. 발사를 "목표가 앞선 각도"에 맞추면 움직이는 목표와 시점을 맞출 수 있습니다.',
      briefing:
        '표지는 계속 행성을 돕니다. 지금 바로 발사하면 엇갈립니다. 표지가 얼마나 앞서 있을 때 떠나야 만나는지 정하세요.',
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
          motion: { parentId: p.id, radius: 1.3, phase: -0.6 },
        },
      ],
      goals: [
        goal(
          'l8-goal',
          '표지 곁(0.25 u 안)에서 속도를 맞춰 1초 머무르기',
          hold(
            1,
            all(cmp(M('distance', beaconId), 'lte', 0.25), cmp(M('speed', beaconId), 'lte', 0.04)),
          ),
          {
            display: { targetId: beaconId, min: 0, max: 0.25 },
            position: { x: 0, y: 1.3 },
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
      reference: {
        launch: { x: 0.4 * Math.cos(Math.PI / 4), y: 0.4 * Math.sin(Math.PI / 4) },
        launchHold: { at: 'phase', atAngle: -10, phaseTarget: beaconId },
        impulses: [
          {
            id: 'match',
            time: 3,
            vector: { x: 0.11, y: 0 },
            heading: { frame: 'match', angle: 0, targetId: beaconId },
            magnitude: 0.11,
            at: 'near',
            altitude: 0.3,
            phaseTarget: beaconId,
          },
        ],
      },
      steps: [
        {
          id: 'angle',
          label: '발사 방향 정하기',
          detail:
            "'발사' 칩을 누르고 다이얼이나 막대로 방향을 바꾸세요. 위(바깥쪽)에서 진행 방향으로 기울이면 비스듬히 날아갑니다.",
          target: '[data-edit="launch-angle"] || .timeline-event.fixed',
          check: { plan: 'launch-angle' },
        },
        {
          id: 'hold',
          label: '발사를 목표 각도에 맞추기',
          detail:
            "같은 카드에서 발사를 '목표 각도에서'로 바꾸세요. 표지가 정한 각도만큼 앞설 때까지 발사대에서 기다립니다.",
          target: '[data-seg-pick="hold"][data-value="phase"] || .timeline-event.fixed',
          check: { plan: 'launch-hold' },
        },
        {
          id: 'push',
          label: '추진 예약하기',
          detail: "아래 줄의 '추진'을 누르세요. 냉가스를 짧게 뿜어 속도를 바꿉니다.",
          target: '[data-tool="push"]',
          check: { plan: 'push' },
        },
        {
          id: 'match',
          label: "방향을 '목표와 속도 맞추기'로",
          detail:
            "추진 카드의 방향에서 '목표와 속도 맞추기'를 고르세요. 표지에 대한 움직임을 줄이는 쪽으로 뿜습니다.",
          target: 'select[data-pick="frame"] || .timeline-event.push',
          check: { plan: 'push-match' },
        },
        {
          id: 'near',
          label: '추진을 접근 순간에 붙이기',
          detail:
            "추진 칩을 시간선의 '근접' 표시 위에 놓으세요. 카드에서 표지에 얼마나 다가갔을 때 뿜을지 정합니다(0.2~0.3 u쯤).",
          target: '.moment.near || [data-match] || .timeline-event.push',
          check: { plan: 'attach-near' },
        },
        {
          id: 'launch',
          label: '발사하기',
          detail: '표지가 알맞은 곳에 올 때까지 기다렸다가 떠납니다.',
          target: '#launch',
          check: { action: 'launch' },
        },
        {
          id: 'win',
          label: '표지 곁에서 속도 맞춰 머무르기',
          detail:
            '표지를 앞지르거나 뒤처지면 발사 각도를 고치고, 곁을 스쳐 지나가면 추진 세기를 바꾸세요.',
          target: '#world',
          check: { won: true },
        },
      ],
    }),
  );
}

// 9 · 기록으로 고치기 -------------------------------------------------------------
{
  const p = P('l9-planet');
  const gateId = uid('l9-gate');
  const plan = (angle) => ({
    launch: { x: 1, y: 0 },
    launchDv: 0.3,
    impulses: [],
    engineCommands: [
      { id: 'tilt', time: 1.0, actorId: 'craft', rotate: angle },
      { id: 'go', time: 1.6, actorId: 'craft', throttle: 1 },
      { id: 'cut', time: 1.7, actorId: 'craft', throttle: 0, at: 'after', ref: 'go', delay: 0.6 },
    ],
  });
  lessons.push(
    lesson({
      key: 'records',
      lesson: 9,
      summary: '다시보기 · 복사 · 한 가지만 바꾸기 · 비교',
      title: '기록으로 고치기',
      description:
        '준비된 계획으로 먼저 날려 보고, 기록을 다시 보며 무엇을 바꿀지 찾으세요. 한 가지만 바꿔 다시 날리고 두 비행을 비교합니다.',
      objective:
        '비행은 기록으로 남습니다. 다시보기로 그때를 살피고, 계획을 복사해 한 가지만 바꾸면 무엇이 달라졌는지 분명해집니다.',
      briefing:
        '계획은 거의 맞지만 기수를 돌리는 각도가 맞지 않아 관문을 비껴갑니다. 첫 비행을 보고 어느 쪽으로 얼마나 빗나갔는지 확인하세요.',
      bodies: [p],
      objects: [
        {
          id: gateId,
          kind: 'gate',
          name: '옆 관문',
          position: { x: 1.65, y: 0.6 },
          radius: 0.12,
          angle: 0.83,
          sensor: 'gravity',
        },
      ],
      goals: [
        goal(
          'l9-goal',
          '옆 관문 지나기',
          { kind: 'event', event: 'gate', targetId: gateId },
          { position: { x: 1.65, y: 0.6 } },
        ),
      ],
      spawn: { position: { x: 0.605, y: 0 }, velocity: { x: 0, y: 0 } },
      launchBodyId: p.id,
      rocket: {
        payloadMass: 0.1,
        parts: [
          part('l9-engine', '훈련 엔진', {
            dryMass: 0.3,
            fuelMass: 0.4,
            thrust: 0.8,
            exhaustSpeed: 1.0,
            ignitionLimit: 3,
          }),
        ],
      },
      rules: {
        maxTime: 20,
        timelineDuration: 10,
        commandLimits: { ignite: 2, stop: 2, turn: 2, separate: 0, push: 0 },
      },
      camera: { x: 1.1, y: 0.4, zoom: 170 },
      startPlan: plan(20),
      reference: plan(50),
      steps: [
        {
          id: 'launch',
          label: '준비된 계획 그대로 발사',
          detail: "계획이 이미 놓여 있습니다. 먼저 '발사'로 날려 보세요.",
          target: '#launch',
          check: { action: 'launch' },
        },
        {
          id: 'end',
          label: '비행 끝내기',
          detail: "관문을 비껴갔으면 '비행 종료'로 끝내도 됩니다. 비행은 기록으로 남습니다.",
          target: '#abort || #world',
          check: { action: 'observe' },
        },
        {
          id: 'records',
          label: '비행 기록 열기',
          detail: "'기록' 버튼을 누르면 지난 비행들이 카드로 남아 있습니다.",
          target: '#notes',
          check: { action: 'records' },
        },
        {
          id: 'replay',
          label: '지난 비행 다시보기',
          detail: '기록 카드의 재생 버튼을 누르세요. 지난 비행이 그대로 다시 재생됩니다.',
          target: '[data-trial-replay] || #notes',
          check: { action: 'replay' },
        },
        {
          id: 'seek',
          label: '재생 막대로 순간 찾기',
          detail:
            '시간선을 끌어 회전이 끝난 뒤 어느 쪽으로 향했는지, 관문을 어느 쪽으로 비껴갔는지 보세요.',
          target: '#flight-scrub || #timeline-track',
          check: { action: 'seek' },
        },
        {
          id: 'copy',
          label: '그 계획을 복사해 오기',
          detail: '기록 카드의 복사 버튼은 그 비행의 계획을 지금 계획으로 가져옵니다.',
          target: '[data-trial-copy] || #replay-exit || #notes',
          check: { action: 'copy' },
        },
        {
          id: 'change',
          label: '한 가지만 바꿔 다시 발사',
          detail:
            "'회전' 칩의 각도만 바꾸고 발사하세요. 하나만 바꿔야 무엇이 결과를 바꿨는지 알 수 있습니다.",
          target: '.timeline-event.turn || #launch',
          check: { action: 'single-change' },
        },
        {
          id: 'compare',
          label: '두 비행 비교하기',
          detail: "기록의 '시간별 비교' 막대를 움직이면 같은 시각의 두 비행이 나란히 보입니다.",
          target: '#replay-time || #notes',
          check: { action: 'compare' },
        },
        {
          id: 'win',
          label: '옆 관문 지나기',
          detail: '관문 왼쪽(아래)으로 비껴가면 더 많이, 오른쪽(위)으로 넘치면 덜 돌리세요.',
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
