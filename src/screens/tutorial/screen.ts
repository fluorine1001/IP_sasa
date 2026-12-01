import './style.css';
import { backdrop, controls, prepare, type App, type Screen } from '../../app/core';
import { backKey, csIcon, CS_ICONS } from '../../ui/console-sheet';
import { medalBadge } from '../../ui/figures';

type Page = 'plan' | 'order' | 'launch' | 'result' | 'orbit' | 'medal' | 'keys';
/** The flight manual, one subject per tab, each a few name → meaning rows. */
const PAGES: [Page, string, string, [string, string][]][] = [
  [
    'plan',
    '계획',
    CS_ICONS.plan,
    [
      ['시간선 클릭', '그 시각에 예약을 놓습니다'],
      ['칩 클릭', '카드를 열어 값을 바꿉니다'],
      ['칩 끌기', '실행 시각을 옮깁니다'],
      ['방향', '지도의 화살표나 카드의 다이얼을 끌어 가리킵니다'],
      ['색 띠', '엔진이 타는 구간입니다'],
    ],
  ],
  [
    'order',
    '실행 순서',
    CS_ICONS.order,
    [
      ['순서', '예약은 시간선에 놓인 순서대로 실행됩니다'],
      ['기다림', '앞 예약이 늦어지면 뒤 예약은 그만큼 기다립니다'],
      ['순간 예약', '그 시각 뒤 처음 오는 근점 · 원점 · 높이 · 접근에 실행됩니다'],
      ['발사 끝', '발사 연소가 끝나는 순간입니다. 분리 등에 씁니다'],
    ],
  ],
  [
    'launch',
    '발사',
    CS_ICONS.launch,
    [
      ['발사 뒤', '계획을 바꿀 수 없습니다. 다시 발사하면 고칠 수 있습니다'],
      ['분리 뒤', '다음 단은 출력 예약이 있어야 엔진이 켜집니다'],
    ],
  ],
  [
    'result',
    '결과',
    CS_ICONS.result,
    [
      ['빗나간 쪽', '목표에서 늦음 · 이름, 높음 · 낮음, 빠름 · 느림으로 알려 줍니다'],
      ['나란히 보기', '직전 비행과 견주어 무엇이 움직였는지 보여 줍니다'],
      ['다시보기', '두 비행을 같은 시각으로 맞춰 비교합니다'],
    ],
  ],
  [
    'orbit',
    '궤도 계산',
    CS_ICONS.orbit,
    [
      [
        '<span class="info">하늘 점선</span>',
        '지금 궤도입니다. 가장 강한 천체 하나만 본 근사입니다',
      ],
      [
        '<span class="plan">주황 점선</span>',
        '예약한 추진을 반영한 궤도입니다. 직전 비행 기준입니다',
      ],
      ['넣지 않는 것', '다른 천체 · 공기 · 연소 중 변화'],
    ],
  ],
  [
    'medal',
    '메달',
    CS_ICONS.medal,
    [
      [
        `<span class="cs-medal">${medalBadge('success', true, 26)}성공</span>`,
        '성공 조건을 채웠습니다',
      ],
      [
        `<span class="cs-medal">${medalBadge('budget', true, 26)}예산 안</span>`,
        '연료 · 추진 사용이 90% 이하입니다',
      ],
      [
        `<span class="cs-medal">${medalBadge('clean', true, 26)}무손상</span>`,
        '예산 안이면서 하중 한계를 넘지 않았습니다',
      ],
    ],
  ],
  [
    'keys',
    '조작키',
    CS_ICONS.keys,
    [
      ['<kbd>Space</kbd>', '발사 · 일시정지'],
      ['<kbd>R</kbd>', '다시 발사'],
      ['<kbd>Esc</kbd>', '일시정지 메뉴'],
      ['<kbd>C</kbd>', '로켓 따라가기'],
      ['<kbd>Tab</kbd>', '분리된 단 선택'],
      ['<kbd>1</kbd> <kbd>4</kbd>', '1배속 · 4배속'],
      ['<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>', '지도 이동'],
      ['<kbd>휠</kbd>', '확대 · 축소'],
    ],
  ],
];

/** 비행 안내서: the settings screen's console sheet, one subject per tab (2026-12-01). */
export function helpScreen(app: App): Screen {
  const abort = new AbortController();
  let open: Page = 'plan';
  app.root.innerHTML = `<canvas class="space" aria-hidden="true"></canvas><main class="menu-sheet cs-sheet help-sheet"><header class="cs-head"><h1>비행 안내서</h1><button id="practice" class="ui-btn primary cs-action">튜토리얼에서 연습</button>${backKey()}</header><div class="cs-body"><nav class="cs-tabs" role="tablist" aria-label="안내서 분류">${PAGES.map(
    ([id, label, icon]) =>
      `<button role="tab" data-page="${id}" aria-selected="${id === open}">${csIcon(icon)}<span>${label}</span></button>`,
  ).join('')}</nav><section class="cs-plate" role="tabpanel">${PAGES.map(
    ([id, label, , rows]) =>
      `<div data-help="${id}"${id === open ? '' : ' hidden'}><h2 class="cs-sub">${label}</h2>${rows
        .map(([name, text]) => `<p class="cs-row"><b>${name}</b><span>${text}</span></p>`)
        .join('')}</div>`,
  ).join('')}</section></div></main>`;
  app.root.querySelector('.cs-tabs')!.addEventListener(
    'click',
    (e) => {
      const tab = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-page]');
      if (!tab) return;
      open = tab.dataset.page as Page;
      app.root
        .querySelectorAll<HTMLButtonElement>('[data-page]')
        .forEach((b) => b.setAttribute('aria-selected', String(b === tab)));
      app.root
        .querySelectorAll<HTMLElement>('[data-help]')
        .forEach((page) => (page.hidden = page.dataset.help !== open));
    },
    { signal: abort.signal },
  );
  controls(
    app.root,
    { back: () => app.go('title'), practice: () => app.go('tutorials') },
    abort.signal,
  );
  const canvas = app.root.querySelector<HTMLCanvasElement>('canvas.space')!;
  return {
    frame: () => {
      const { ctx, w, h } = prepare(canvas);
      backdrop(ctx, w, h, { x: 0, y: 0, zoom: 1 });
    },
    dispose: () => abort.abort(),
  };
}
