// The flight manual's pages (user, 2026-12-02: like a real manual, text and pictures working
// together). Each page: a lead that says what the subject is about, numbered cards that each
// pair one small picture with a name and a plain explanation, and a box of things worth
// knowing. Pictures are drawn in the game's own colours (help-figures.ts).
import { medalBadge } from '../../ui/figures';
import { C, HELP_FIGURES, arrowHead, chip, rocket, svg, text } from './help-figures';

export type HelpCard = { title: string; body: string; figure: string };
export type HelpPage = {
  lead: string;
  cards: HelpCard[];
  wide?: string;
  /** Name → meaning lines (the keys), grouped under small headings. */
  rows?: [string, [string, string][]][];
  tips?: string[];
};

const W = 300,
  H = 130;
const card = (body: string, label: string, h = H) => svg(W, h, body, label);
const track = (x = 14, y = 40, w = W - 28, h = 56) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="${C.track}"/>`;
const pointer = (x: number, y: number) =>
  `<path d="M${x} ${y} l12 14 -5 0 4 8 -3 1.5 -4 -8 -4 4z" fill="${C.text}" stroke="${C.ink}" stroke-width="1.2"/>`;
const ticks = (x0: number, x1: number, y: number, labels: string[]) =>
  labels
    .map((l, i) =>
      text(x0 + ((x1 - x0) * i) / (labels.length - 1), y, l, {
        size: 11,
        fill: C.dim,
        anchor: 'middle',
      }),
    )
    .join('');
const curve = (d: string, color = C.amber, id = 'a') =>
  `<path d="${d}" fill="none" stroke="${color}" stroke-width="2.5" marker-end="url(#hp-${id})"/>`;
const defs = (id = 'a', color = C.amber) => `<defs>${arrowHead('hp-' + id, color)}</defs>`;
const planet = (cx: number, cy: number, r: number) =>
  `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#3d7f6f" stroke="${C.ink}" stroke-width="2.5"/>`;

const plan: HelpPage = {
  lead: '발사 버튼을 누르기 전에 할 일을 시간선에 칩으로 올려 둡니다. 로켓은 <b>올려 둔 칩대로만</b> 움직입니다.',
  cards: [
    {
      title: '시각 고르기',
      body: '시간선 빈 곳을 누르면 노란 세로선이 생깁니다. 다음 칩은 이 시각에 놓입니다.',
      figure: card(
        `${ticks(14, W - 14, 28, ['0초', '1초', '2초', '3초'])}${track()}<line x1="150" y1="40" x2="150" y2="96" stroke="${C.amber}" stroke-width="2.5"/><rect x="124" y="104" width="52" height="20" rx="10" fill="${C.amber}"/>${text(150, 119, '1.50초', { size: 12, fill: C.ink, anchor: 'middle' })}${pointer(152, 58)}`,
        '시간선 빈 곳을 눌러 시각을 고른다',
      ),
    },
    {
      title: '예약 놓기',
      body: '아래 줄에서 출력, 회전, 끄기, 분리 중 하나를 누르면 노란 선 자리에 칩이 생깁니다. 시간선으로 직접 끌어다 놓아도 됩니다. 도구 옆 숫자는 더 놓을 수 있는 개수입니다.',
      figure: card(
        `${defs('b')}${track(14, 14, W - 28, 44)}${chip(150, 24, 76, C.ignite, '출력 100%')}<g transform="translate(14 88)"><rect width="78" height="30" rx="6" fill="#2a2f36" stroke="${C.dim}" stroke-width="1.5"/>${text(39, 20, '회전 2/3', { size: 12, anchor: 'middle' })}<rect x="88" width="78" height="30" rx="6" fill="#2a2f36" stroke="${C.ignite}" stroke-width="2.5"/>${text(127, 20, '출력 4/4', { size: 12, anchor: 'middle' })}<rect x="176" width="80" height="30" rx="6" fill="#2a2f36" stroke="${C.dim}" stroke-width="1.5"/>${text(216, 20, '끄기 4/4', { size: 12, anchor: 'middle' })}</g>${curve('M141 86 Q 150 70 160 52', C.amber, 'b')}`,
        '도구를 눌러 고른 시각에 칩을 놓는다',
      ),
    },
    {
      title: '값 바꾸기',
      body: '칩을 누르면 설정 카드가 열립니다. 출력 세기와 방향은 여기서 바꿉니다. 방향은 지도 위 화살표를 끌어서 정해도 됩니다.',
      figure: card(
        `${chip(20, 18, 76, C.ignite, '출력 80%')}<path d="M100 29 h18" stroke="${C.dim}" stroke-width="2"/><g transform="translate(122 8)"><rect width="164" height="112" rx="8" fill="#3b414a" stroke="${C.ink}" stroke-width="2"/>${text(12, 22, '출력', { size: 13 })}${text(152, 22, '80%', { size: 13, fill: C.amber, anchor: 'end' })}<rect x="12" y="32" width="140" height="8" rx="4" fill="#0f1114"/><rect x="12" y="32" width="112" height="8" rx="4" fill="${C.ignite}"/><circle cx="124" cy="36" r="8" fill="#f7f3ea" stroke="${C.ink}" stroke-width="2"/>${text(12, 66, '방향', { size: 13 })}<circle cx="122" cy="80" r="22" fill="#0f1114" stroke="${C.dim}" stroke-width="1.5"/><path d="M122 80 l12 -14" stroke="${C.turn}" stroke-width="3"/>${text(12, 96, '기수에서 40°', { size: 12, fill: C.dim })}</g>`,
        '칩을 눌러 연 카드에서 출력과 방향을 바꾼다',
      ),
    },
    {
      title: '시각 옮기기',
      body: '칩을 옆으로 끌면 시각이 바뀝니다. 더 정확히 맞추려면 카드의 시각 막대를 쓰세요. 0.01초 단위로 움직입니다.',
      figure: card(
        `${defs('c')}${ticks(14, W - 14, 28, ['0초', '1초', '2초', '3초'])}${track()}<g opacity="0.35">${chip(70, 52, 70, C.turn, '회전', 96)}</g>${chip(180, 52, 70, C.turn, '회전', 96)}${curve('M110 112 Q 150 128 186 110', C.amber, 'c')}${pointer(200, 64)}`,
        '칩을 끌어 시각을 옮긴다',
      ),
    },
    {
      title: '엔진이 타는 구간',
      body: '출력 칩에서 끄기 칩까지 시간선 밑에 주황 띠가 깔립니다. 엔진이 켜져 있는 동안이니, 띠가 길면 그만큼 연료가 듭니다.',
      figure: card(
        `${ticks(14, W - 14, 28, ['0초', '1초', '2초', '3초'])}${track()}<rect x="60" y="88" width="160" height="7" rx="3" fill="${C.ignite}"/>${chip(60, 50, 64, C.ignite, '출력', 95)}${chip(220, 50, 50, C.stop, '끄기', 95)}${text(140, 120, '이 동안 엔진이 탐', { size: 12, fill: C.ignite, anchor: 'middle' })}`,
        '출력부터 끄기까지 주황 띠',
      ),
    },
    {
      title: '시간선 넘기기',
      body: '화면에 보이는 시간선은 임무의 일부입니다. 휠을 굴리거나 아래 막대의 틀을 끌어 옆으로 넘기세요. ‹ › 버튼도 됩니다. 임무 시간 안이라면 어디에든 칩을 놓을 수 있습니다.',
      figure: card(
        `${defs('d')}<rect x="20" y="30" width="260" height="14" rx="7" fill="#0f1114"/><rect x="40" y="27" width="80" height="20" rx="10" fill="#ffbe3d26" stroke="${C.amber}" stroke-width="2.5"/><rect x="66" y="34" width="3" height="6" fill="${C.ignite}"/><rect x="150" y="34" width="3" height="6" fill="${C.turn}"/><rect x="230" y="34" width="3" height="6" fill="${C.stop}"/>${curve('M86 60 Q 120 78 150 60', C.amber, 'd')}${text(150, 98, '보는 구간(틀)을 끌어 옮김', { size: 12, fill: C.dim, anchor: 'middle' })}${text(150, 118, '칩은 작은 표시로 보임', { size: 12, fill: C.dim, anchor: 'middle' })}`,
        '아래 막대의 틀을 끌어 시간선을 넘긴다',
      ),
    },
  ],
  tips: [
    '원점, 근점, 지면 접근 표시 위에 칩을 놓으면 정확한 초를 몰라도 그 순간에 실행됩니다. 자세한 건 <b>실행 순서</b> 쪽에 있습니다.',
    '칩이 놓인 자리와 실제로 실행될 자리가 다르면, 칩은 실행될 자리에 그려집니다.',
  ],
};

const order: HelpPage = {
  lead: '칩은 왼쪽부터 <b>한 번에 하나씩</b> 실행됩니다. 앞 칩이 끝나기 전에는 다음 칩이 시작되지 않습니다.',
  wide: HELP_FIGURES.order(),
  cards: [
    {
      title: '순서대로',
      body: '시각이 이른 칩부터 실행됩니다. 같은 시각에 칩이 둘 있으면 먼저 놓은 칩이 먼저입니다.',
      figure: card(
        `${defs('e')}${track(14, 40, W - 28, 50)}${chip(30, 54, 62, C.ignite, '① 출력')}${chip(120, 54, 62, C.turn, '② 회전')}${chip(210, 54, 62, C.stop, '③ 끄기')}${curve('M94 65 L117 65', C.amber, 'e')}${curve('M184 65 L207 65', C.amber, 'e')}${text(150, 116, '왼쪽부터 하나씩', { size: 12, fill: C.amber, anchor: 'middle' })}`,
        '칩은 왼쪽부터 차례로 실행된다',
      ),
    },
    {
      title: '순간에 맞추기',
      body: '칩을 원점(가장 높은 곳)이나 근점(가장 낮은 곳), 높이, 접근 표시에 붙이면 시각 대신 그 순간을 기다립니다. 칩이 놓인 시각 이후 처음 오는 순간에 실행됩니다.',
      figure: card(
        `${defs('f')}<path d="M20 116 Q 150 -20 280 116" fill="none" stroke="${C.sky}" stroke-width="2" stroke-dasharray="6 5"/><circle cx="150" cy="48" r="7" fill="${C.amber}" stroke="${C.ink}" stroke-width="2"/>${text(150, 30, '원점', { size: 13, fill: C.sky, anchor: 'middle' })}${chip(184, 84, 96, C.ignite, '출력 · 원점')}${curve('M196 82 Q 180 56 160 50', C.amber, 'f')}`,
        '원점에 맞춘 출력은 가장 높은 곳에서 실행된다',
      ),
    },
    {
      title: '기다림',
      body: '앞 칩이 원점을 기다리는 동안에는 뒤 칩도 같이 기다립니다. 놓인 시각이 지났더라도 앞 칩이 끝난 뒤에 실행됩니다. 위 큰 그림의 회전 칩이 이런 경우입니다.',
      figure: card(
        `${track(14, 30, W - 28, 40)}${chip(30, 39, 84, C.ignite, '② 끄기 …')}${chip(130, 39, 64, C.turn, '③ 회전')}${text(162, 94, '②가 끝날 때까지 대기', { size: 12, fill: C.amber, anchor: 'middle' })}<path d="M162 66 v12" stroke="${C.amber}" stroke-width="2" stroke-dasharray="3 3"/>`,
        '앞 예약이 늦어지면 뒤 예약은 기다린다',
      ),
    },
    {
      title: '발사 끝',
      body: '발사 칩의 연소가 끝나는 순간입니다. 다 쓴 1단을 버리는 분리 칩을 여기에 많이 붙입니다.',
      figure: card(
        `${ticks(14, W - 14, 28, ['0초', '0.5초', '1초'])}${track()}<rect x="14" y="88" width="120" height="7" rx="3" fill="${C.ignite}"/>${chip(14, 50, 80, C.ignite, '발사 100%')}<line x1="134" y1="40" x2="134" y2="96" stroke="${C.sky}" stroke-width="2" stroke-dasharray="4 3"/>${text(134, 120, '발사 끝', { size: 12, fill: C.sky, anchor: 'middle' })}${chip(140, 50, 56, C.separate, '분리')}`,
        '발사 끝에 맞춘 분리',
      ),
    },
  ],
};

const launch: HelpPage = {
  lead: '발사를 누르면 그때부터는 지켜보는 시간입니다. 멈추거나 빨리 감을 수는 있지만 계획은 고칠 수 없습니다.',
  cards: [
    {
      title: '발사 연소',
      body: '1단은 발사 칩에 적힌 연소 시간만큼 밀어 올립니다. 짧게 잡으면 남은 연료를 뒤에서 쓸 수 있습니다.',
      figure: card(
        `<g transform="translate(-30 0) scale(0.62)">${rocket(140, 8, { lower: true, lowerFlame: true })}</g><g transform="translate(150 40)"><rect width="130" height="14" rx="7" fill="#0f1114"/><rect width="78" height="14" rx="7" fill="${C.ignite}"/>${text(0, 36, '발사 연소 60%', { size: 13 })}${text(0, 56, '남은 연료는 나중에', { size: 12, fill: C.dim })}</g>`,
        '발사 연소만큼 1단이 민다',
      ),
    },
    {
      title: '비행 중에는 못 고침',
      body: '칩이 잠겨서 손댈 수 없습니다. 고치고 싶으면 <kbd>R</kbd>로 다시 발사하세요. 같은 조건에서 처음부터 다시 날아갑니다.',
      figure: card(
        `${track(14, 30, W - 28, 44)}${chip(40, 41, 70, C.turn, '회전')}${chip(150, 41, 64, C.stop, '끄기')}<g transform="translate(236 34)"><rect x="4" y="14" width="28" height="22" rx="4" fill="${C.amber}" stroke="${C.ink}" stroke-width="2"/><path d="M10 14 v-6 a8 8 0 0 1 16 0 v6" fill="none" stroke="${C.amber}" stroke-width="3"/></g><rect x="110" y="92" width="40" height="30" rx="6" fill="#3b414a" stroke="${C.ink}" stroke-width="2"/>${text(130, 113, 'R', { size: 14, anchor: 'middle' })}${text(160, 112, '다시 발사', { size: 12, fill: C.amber })}`,
        '비행 중에는 계획이 잠기고 R로 다시 발사한다',
      ),
    },
    {
      title: '분리',
      body: '연료를 다 쓴 아래 단을 떼어 냅니다. 가벼워진 만큼 남은 단이 잘 나갑니다. 떨어진 단에도 따로 칩을 줄 수 있습니다.',
      figure: card(
        `<g transform="translate(40 -6) scale(0.62)">${rocket(120, 14, { lower: true, lowerFall: true })}</g>${text(200, 50, '빈 1단', { size: 13, fill: C.dim })}${text(200, 70, '떨어져 나감', { size: 12, fill: C.dim })}`,
        '분리하면 빈 단이 떨어진다',
      ),
    },
    {
      title: '다음 단 점화',
      body: '분리만 하면 다음 단 엔진은 꺼진 채로 있습니다. 분리 칩 뒤에 <b>출력 칩</b>을 하나 더 놓으세요.',
      figure: card(
        `<g transform="translate(-10 0) scale(0.62)">${rocket(90, 16, {})}</g>${text(48, 120, '예약 없음', { size: 12, fill: C.dim, anchor: 'middle' })}<g transform="translate(110 0) scale(0.62)">${rocket(90, 16, { upperFlame: true })}</g>${text(166, 124, '출력 예약', { size: 12, fill: C.amber, anchor: 'middle' })}${chip(200, 24, 52, C.separate, '분리')}${chip(212, 54, 56, C.ignite, '출력')}`,
        '분리 뒤에 출력을 예약해야 다음 단이 켜진다',
      ),
    },
  ],
  tips: [
    '<kbd>Space</kbd>로 멈춰 놓고 계기를 천천히 읽어도 됩니다. 배속을 바꿔도 비행 결과는 그대로입니다.',
    '시점 버튼을 누르면 로켓, 떨어진 단, 자유 시점 순으로 바뀝니다.',
  ],
};

const result: HelpPage = {
  lead: '비행이 끝나면 결과 카드가 뜹니다. 실패했다면 어디서 어긋났는지 카드에 적혀 있습니다. 날린 비행은 모두 기록에 남습니다.',
  cards: [
    {
      title: '빗나간 쪽',
      body: '목표보다 높았는지 낮았는지, 늦었는지 일렀는지, 빨랐는지 느렸는지가 나옵니다. 다음 계획을 어느 쪽으로 고칠지 정하는 데 씁니다.',
      figure: card(
        `<circle cx="110" cy="70" r="36" fill="#ffd98a14" stroke="${C.amber}" stroke-width="2" stroke-dasharray="6 4"/><circle cx="110" cy="70" r="5" fill="${C.amber}"/>${text(110, 26, '높음', { size: 12, anchor: 'middle' })}${text(110, 124, '낮음', { size: 12, anchor: 'middle' })}${text(66, 74, '늦음', { size: 12, anchor: 'end' })}${text(154, 74, '이름', { size: 12 })}<path d="M10 120 Q 6 6 186 12" fill="none" stroke="${C.text}" stroke-width="2.2"/><circle cx="186" cy="12" r="5" fill="${C.text}"/>${text(200, 64, '→ 높고', { size: 13, fill: C.amber })}${text(200, 84, '이르게 지남', { size: 13, fill: C.amber })}`,
        '목표에서 높고 이르게 빗나감',
      ),
    },
    {
      title: '나란히 보기',
      body: '바로 전 비행이 회색 점선으로 같이 그려집니다. 칩 하나를 바꿨을 때 길이 얼마나 달라지는지 눈으로 비교하세요.',
      figure: card(
        `${planet(40, 110, 26)}<path d="M58 92 Q 120 10 280 20" fill="none" stroke="${C.dim}" stroke-width="2.5" stroke-dasharray="6 5"/><path d="M58 92 Q 130 50 285 58" fill="none" stroke="${C.amber}" stroke-width="2.5"/>${text(200, 14, '지난 비행', { size: 12, fill: C.dim })}${text(210, 80, '이번 비행', { size: 12, fill: C.amber })}`,
        '지난 비행과 이번 비행을 겹쳐 본다',
      ),
    },
    {
      title: '기록과 다시보기',
      body: '기록 화면에서 지난 비행을 골라 재생할 수 있습니다. 시간선을 끌면 원하는 순간으로 바로 갑니다.',
      figure: card(
        `<g transform="translate(14 14)"><rect width="120" height="100" rx="8" fill="#3b414a" stroke="${C.ink}" stroke-width="2"/>${text(12, 24, '2차 비행', { size: 13 })}${text(12, 44, '28.4초 · 실패', { size: 11, fill: C.dim })}<rect x="12" y="62" width="44" height="26" rx="5" fill="${C.amber}"/>${text(34, 80, '▶ 재생', { size: 11, fill: C.ink, anchor: 'middle' })}<rect x="64" y="62" width="44" height="26" rx="5" fill="#2a2f36" stroke="${C.dim}"/>${text(86, 80, '복사', { size: 11, anchor: 'middle' })}</g><g transform="translate(150 48)"><rect width="136" height="10" rx="5" fill="#0f1114"/><rect width="80" height="10" rx="5" fill="${C.sky}"/><circle cx="80" cy="5" r="8" fill="#f7f3ea" stroke="${C.ink}" stroke-width="2"/>${text(0, 36, '끌어서 순간 찾기', { size: 12, fill: C.dim })}</g>`,
        '기록 카드에서 재생하고 시간을 끌어 찾는다',
      ),
    },
    {
      title: '복사해서 한 가지만 고치기',
      body: '기록 카드의 복사를 누르면 그 비행의 칩이 그대로 지금 계획에 들어옵니다. 여러 개를 한꺼번에 바꾸면 무엇 때문에 달라졌는지 알기 어렵습니다. 한 번에 하나씩 바꿔 보세요.',
      figure: card(
        `${defs('g')}<g transform="translate(14 30)"><rect width="100" height="64" rx="8" fill="#3b414a" stroke="${C.ink}" stroke-width="2"/>${text(50, 26, '2차 계획', { size: 12, anchor: 'middle' })}${text(50, 48, '각도 0°', { size: 12, fill: C.dim, anchor: 'middle' })}</g>${curve('M120 62 h40', C.amber, 'g')}<g transform="translate(170 30)"><rect width="116" height="64" rx="8" fill="#3b414a" stroke="${C.amber}" stroke-width="2.5"/>${text(58, 26, '지금 계획', { size: 12, anchor: 'middle' })}${text(58, 48, '각도 −30° 만 바꿈', { size: 12, fill: C.amber, anchor: 'middle' })}</g>`,
        '지난 계획을 복사해 한 가지만 바꾼다',
      ),
    },
  ],
  tips: [
    '다시보기의 시간별 비교 막대를 움직이면 두 비행이 같은 시각에 각각 어디 있었는지 보입니다.',
  ],
};

const orbit: HelpPage = {
  lead: '지도의 점선은 앞으로 갈 길을 어림한 것입니다. 계획을 세울 때 참고만 하세요. 실제 비행은 점선보다 훨씬 자세하게 계산됩니다.',
  cards: [
    {
      title: '하늘색 점선 · 지금 궤도',
      body: '아무것도 안 하고 그대로 두면 갈 길입니다. 가장 세게 끌어당기는 천체 하나만 넣고 계산했습니다.',
      figure: card(
        `${planet(150, 66, 28)}<ellipse cx="150" cy="66" rx="90" ry="48" fill="none" stroke="${C.sky}" stroke-width="2.5" stroke-dasharray="6 6"/><circle cx="240" cy="66" r="6" fill="#e9ecef" stroke="${C.ink}" stroke-width="2"/>`,
        '하늘색 점선은 지금 궤도',
      ),
    },
    {
      title: '주황 점선 · 예약을 반영한 궤도',
      body: '놓아 둔 칩대로 엔진을 썼을 때의 길입니다. 바로 전 비행 기록을 바탕으로 그립니다.',
      figure: card(
        `${planet(130, 66, 26)}<ellipse cx="130" cy="66" rx="70" ry="42" fill="none" stroke="${C.sky}" stroke-width="2" stroke-dasharray="6 6"/><ellipse cx="160" cy="66" rx="120" ry="56" fill="none" stroke="${C.amber}" stroke-width="2.5" stroke-dasharray="9 6"/><circle cx="200" cy="66" r="6" fill="#e9ecef" stroke="${C.ink}" stroke-width="2"/><path d="M200 58 v-22" stroke="${C.ignite}" stroke-width="3"/><path d="M194 40l6 -10 6 10z" fill="${C.ignite}"/>`,
        '주황 점선은 예약한 추진을 반영한 궤도',
      ),
    },
    {
      title: '점선에 넣지 않는 것',
      body: '다른 천체의 끌림, 공기 저항, 엔진이 타는 동안 생기는 변화는 점선에 빠져 있습니다. 그래서 실제 비행은 점선과 조금씩 어긋납니다.',
      figure: card(
        `${planet(80, 66, 28)}<g opacity="0.6"><circle cx="220" cy="50" r="18" fill="#9aa3ab" stroke="${C.ink}" stroke-width="2"/><path d="M204 34 l32 32 M236 34 l-32 32" stroke="#e5484d" stroke-width="3"/></g>${text(220, 96, '다른 천체', { size: 12, fill: C.dim, anchor: 'middle' })}<g opacity="0.6"><path d="M40 112 q 20 -8 40 0 t 40 0" fill="none" stroke="${C.sky}" stroke-width="2"/></g>${text(80, 126, '공기', { size: 12, fill: C.dim, anchor: 'middle' })}`,
        '다른 천체와 공기는 점선 계산에 넣지 않는다',
      ),
    },
  ],
  tips: ['점선과 실제 길이 많이 다르면 다시보기에서 어디부터 갈라졌는지 찾아보세요.'],
};

const medalCard = (kind: 'success' | 'budget' | 'clean', extra = '') =>
  card(
    `<g transform="translate(108 10)">${medalBadge(kind, true, 84).replace('<svg', '<svg x="0" y="0"')}</g>${extra}`,
    kind,
  );
const medal: HelpPage = {
  lead: '임무마다 메달이 셋 있습니다. 다음 임무는 성공 메달만 있으면 열립니다. 나머지 둘은 더 아껴서, 더 부드럽게 날았다는 표시입니다.',
  cards: [
    {
      title: '성공',
      body: '성공 조건을 다 채우면 받습니다. 조건은 왼쪽 위 브리핑을 열면 나옵니다.',
      figure: medalCard('success'),
    },
    {
      title: '예산 안',
      body: '성공하면서 연료를 <b>90% 이하</b>로 쓰면 받습니다. 얼마나 썼는지는 오른쪽 계기에 나옵니다.',
      figure: medalCard(
        'budget',
        `<g transform="translate(40 104)"><rect width="220" height="12" rx="6" fill="#0f1114"/><rect width="160" height="12" rx="6" fill="${C.ignite}"/><line x1="198" y1="-5" x2="198" y2="17" stroke="${C.amber}" stroke-width="2.5"/></g>`,
      ),
    },
    {
      title: '무손상',
      body: '예산 안 메달 조건에 더해, 비행 내내 기체가 버틸 수 있는 <b>하중 한계</b>를 넘지 않아야 받습니다. 갑자기 크게 꺾거나 출력을 확 올리면 넘기 쉽습니다.',
      figure: medalCard('clean'),
    },
  ],
};

const keys: HelpPage = {
  lead: '자주 쓰는 조작은 단축키로 할 수 있습니다.',
  wide: HELP_FIGURES.keys(),
  cards: [],
  rows: [
    [
      '비행',
      [
        ['<kbd>Space</kbd>', '발사 · 일시정지'],
        ['<kbd>R</kbd>', '다시 발사'],
        ['<kbd>Esc</kbd>', '일시정지 메뉴'],
        ['<kbd>1</kbd> <kbd>4</kbd>', '1배속 · 4배속'],
        ['<kbd>Delete</kbd>', '고른 예약 지우기'],
        ['<kbd>Ctrl</kbd> <kbd>S</kbd>', '진행 저장: 계획과 비행 기록을 저장해 다음에 이어서'],
        ['<kbd>←</kbd> <kbd>→</kbd>', '고른 예약 0.05초씩 옮기기, Shift를 누르면 1초씩'],
      ],
    ],
    [
      '시점과 지도',
      [
        ['<kbd>C</kbd>', '로켓 따라가기'],
        ['<kbd>Tab</kbd>', '분리된 단 고르기'],
        ['<kbd>H</kbd>', '패널 모두 접기 · 펴기 (패널마다 접기 단추도 있음)'],
        ['<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>', '지도 이동'],
        ['<kbd>휠</kbd>', '지도 위에서 확대 · 축소, 시간선 위에서 옆으로 넘기기'],
      ],
    ],
  ],
};

export const HELP_PAGES: Record<string, HelpPage> = {
  plan,
  order,
  launch,
  result,
  orbit,
  medal,
  keys,
};
