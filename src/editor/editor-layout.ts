/** Move existing controls, retaining handlers and IDs; no extra render/worker loop. */
import { markerGuides, markerDiagram, markerGuide } from './marker-guide';
import type { GoalMarker } from '../stages/goal-marker';
import { commandMenu } from './command-menu';
/**
 * The workshop is laid out in the order a stage is made:
 *   top bar  — the document (보관함 · 새 문서 · 저장 · 파일 · 규칙), editing (실행 취소 · 다시
 *              실행 · 편집), then checking and publishing (시험 비행 · 공개 · 기지);
 *   left     — the selection tool, then three numbered steps: ① 장면 ② 로켓 ③ 목표,
 *              and the scene list beneath them;
 *   right    — what is selected (nothing selected: the stage rules);
 *   bottom   — the checks a stage must pass and its recorded test flights.
 * Existing controls are moved, keeping their IDs and handlers.
 */
export function organizeEditor(root: HTMLElement, signal: AbortSignal) {
  const top = root.querySelector<HTMLElement>('.editor-top')!,
    palette = root.querySelector<HTMLElement>('.editor-palette')!;
  const byId = (id: string) => root.querySelector<HTMLElement>('#' + id);
  // Every placement tool, found once: they move into the step panes below.
  const tools = new Map(
    [...palette.querySelectorAll<HTMLElement>('[data-tool]')].map((node) => [
      node.dataset.tool!,
      node,
    ]),
  );
  const tool = (id: string) => tools.get(id) ?? null;
  const element = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = '') => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  };

  // ---------------- top bar ----------------
  const title = top.querySelector('.badge');
  if (title) title.textContent = '제작소';
  const documentGroup = element('div', 'top-group top-document'),
    editGroup = element('div', 'top-group top-edit'),
    shipGroup = element('div', 'top-group top-ship');
  documentGroup.setAttribute('aria-label', '문서');
  editGroup.setAttribute('aria-label', '편집');
  shipGroup.setAttribute('aria-label', '시험과 공개');
  for (const id of ['open-library', 'new-stage', 'save-stage']) {
    const node = byId(id);
    if (node) documentGroup.append(node);
  }
  const menu = (label: string, ids: string[], destination: HTMLElement) => {
    const controls = ids.map((id) => byId(id)).filter((node) => node !== null);
    commandMenu(label, controls, destination, signal);
  };
  menu('스테이지 파일', ['stage-source', 'import-stage', 'export-stage'], documentGroup);
  const rules = byId('stage-properties');
  if (rules) documentGroup.append(rules);
  for (const id of ['undo', 'redo']) {
    const node = byId(id);
    if (node) editGroup.append(node);
  }
  menu(
    '편집',
    [
      'duplicate',
      'copy-selection',
      'paste-selection',
      'delete',
      'focus-selection',
      'clear-references',
    ],
    editGroup,
  );
  for (const id of ['test-stage', 'publish-stage', 'exit-editor']) {
    const node = byId(id);
    if (node) shipGroup.append(node);
  }
  top.append(documentGroup, editGroup, element('span', 'top-spacer'), shipGroup);
  const label = (id: string, text: string, hint?: string) => {
    const node = byId(id);
    if (!node) return;
    node.textContent = text;
    if (hint) node.title = hint;
  };
  label('open-library', '보관함', '저장한 스테이지와 공유 서버');
  label('new-stage', '＋ 새 문서');
  label('save-stage', '초안 저장');
  label('stage-properties', '스테이지 규칙', '임무 이름·시간·예약 한도·챕터');
  label('undo', '↶ 실행 취소', 'Ctrl+Z');
  label('redo', '↷ 다시 실행', 'Ctrl+Y');
  label('duplicate', '복제');
  label('copy-selection', '선택 묶음 복사');
  label('paste-selection', '묶음 붙이기');
  label('delete', '삭제');
  label('focus-selection', '선택 위치로', '선택한 오브젝트로 카메라 이동');
  label('clear-references', '시험 비행 성공 기록 지우기');
  label('test-stage', '▶ 시험 비행 · F5', '직접 비행해 목표를 완료하면 성공 기록이 남습니다');
  label('publish-stage', '게임에 공개', '시험 비행 성공 기록을 현재 장면으로 다시 확인한 뒤 공개');
  label('exit-editor', '기지');

  // ---------------- left: tool, three steps, scene list ----------------
  palette.querySelectorAll('.badge, hr').forEach((node) => node.remove());
  const select = tool('select');
  const head = element('div', 'palette-head');
  if (select) head.append(select);
  const snap = byId('snap')?.closest('label');
  if (snap) head.append(snap);
  const nav = element('nav', 'palette-tabs');
  nav.setAttribute('aria-label', '제작 단계');
  const steps: [string, string][] = [
    ['world', '장면'],
    ['craft', '로켓'],
    ['goals', '목표'],
  ];
  nav.innerHTML = steps
    .map(
      ([id, text], i) =>
        `<button data-palette-tab="${id}" aria-pressed="${i === 0}"><i>${i + 1}</i>${text}</button>`,
    )
    .join('');
  const panes = new Map<string, HTMLElement>();
  for (const [id] of steps) {
    const pane = element('section', 'palette-pane');
    pane.dataset.palettePane = id;
    pane.hidden = id !== 'world';
    panes.set(id, pane);
  }
  const group = (pane: string, heading: string, tools: string[], note?: string) => {
    const box = element('section', 'palette-group');
    box.append(element('h3', '', heading));
    for (const id of tools) {
      const node = tool(id) ?? byId(id);
      if (node) box.append(node);
    }
    if (note) box.append(element('p', 'palette-note', note));
    panes.get(pane)!.append(box);
    return box;
  };
  group('world', '천체', ['planet', 'moon', 'star', 'black-hole', 'binary']);
  group('world', '비행 물체 · 지점', ['satellite', 'station', 'landing-site', 'debris', 'belt']);
  group('world', '관측', ['sensor']);
  group(
    'craft',
    '로켓',
    ['spawn'],
    '로켓을 놓고 선택하면 오른쪽에서 연료·추력·단 구성을 편집합니다.',
  );
  group('goals', '판정 오브젝트', [
    'marker:area',
    'marker:orbit',
    'marker:velocity',
    'marker:surface',
    'marker:state',
    'marker:passage',
  ]);
  group('goals', '판정 묶기', ['compose-goal']);
  const disclose = (summary: string, nodes: (HTMLElement | null)[]) => {
    const box = element('details', 'palette-more');
    box.append(element('summary', '', summary));
    for (const node of nodes) if (node) box.append(node);
    panes.get('goals')!.append(box);
  };
  disclose('시작 예시', [byId('assemble-mission')]);
  disclose('고급 조건 블록', [tool('goal:condition')]);
  // Leftovers from the first render (empty disclosures) go away.
  palette.querySelectorAll(':scope > details').forEach((node) => node.remove());
  const help = element('dialog', 'workshop-dialog marker-help');
  help.innerHTML =
    '<header><h2>판정 도구 안내</h2><button data-help-close aria-label="판정 도구 안내 닫기">×</button></header><p>위치와 궤도는 다른 판정입니다. 원하는 결과를 검사하는 표식만 배치하고 필요할 때 연결하세요.</p><div class="marker-help-grid">' +
    Object.keys(markerGuides)
      .map((k) => markerGuide(k as GoalMarker['kind']))
      .join('') +
    '</div><section class="guide-combinations"><h3>연결하는 경우</h3><p>랑데부: 영역 + 상대속도를 ‘동시 충족’으로 연결합니다.</p><p>원 궤도: ‘궤도’ 하나를 원으로 그리고 ‘실제 한 바퀴 내내’를 선택합니다. ‘영역 + 시간’으로 대신하지 않습니다.</p><p>착륙: ‘착륙’ 표식의 기준 천체와 회수할 기체를 선택합니다.</p></section>';
  root.append(help);
  const guideButton = element('button', 'palette-help', '? 판정 도구 안내');
  guideButton.id = 'marker-help';
  panes.get('goals')!.append(guideButton);
  guideButton.onclick = () => help.showModal();
  help.querySelector<HTMLButtonElement>('[data-help-close]')!.onclick = () => help.close();
  help.addEventListener(
    'click',
    (e) => {
      if (e.target === help) help.close();
    },
    { signal },
  );
  signal.addEventListener('abort', () => help.remove(), { once: true });
  for (const [kind, g] of Object.entries(markerGuides)) {
    const button = tool('marker:' + kind);
    if (!button) continue;
    button.innerHTML =
      markerDiagram(kind as GoalMarker['kind']) + `<span>${g.title}<small>${g.role}</small></span>`;
    button.classList.add('marker-tool');
    button.title = g.pass;
    button.setAttribute('aria-label', g.title + ' 판정 배치');
  }
  const spawn = tool('spawn');
  if (spawn) spawn.textContent = '＋ 로켓 · 출발 위치';
  const hints: Record<string, string> = {
    planet: '중력을 가진 천체',
    moon: '작은 천체',
    star: '중심 별',
    'black-hole': '흡수 경계를 가진 천체',
    binary: '서로 중력을 주고받는 두 천체',
    satellite: '궤도를 도는 위성',
    station: '랑데부 대상 정거장',
    debris: '충돌할 수 있는 비행 물체',
    belt: '띠 모양으로 놓인 소행성',
    'landing-site': '천체 표면의 착륙 지점',
    sensor: '정해진 구역을 지나는지 관측',
  };
  for (const [id, hint] of Object.entries(hints)) {
    const node = tool(id);
    if (!node) continue;
    node.title = hint;
    node.classList.add('scene-tool');
  }
  const steps_ = element('div', 'palette-steps');
  steps_.append(nav, ...panes.values());
  const tree = element('section');
  tree.id = 'scene-list';
  const band = element('h2', 'ws-band', '만들기');
  palette.replaceChildren(band, head, steps_, tree);
  nav.addEventListener(
    'click',
    (e) => {
      const button = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-palette-tab]');
      if (!button) return;
      for (const [id, pane] of panes) pane.hidden = id !== button.dataset.paletteTab;
      nav
        .querySelectorAll<HTMLButtonElement>('button')
        .forEach((b) => b.setAttribute('aria-pressed', String(b === button)));
      select?.click();
    },
    { signal },
  );
}

/** Keep one scene navigator and disclose alternate authoring systems only on demand. */
export function organizeInspector(root: HTMLElement) {
  const inspector = root.querySelector<HTMLElement>('#inspector')!,
    tree = root.querySelector('#scene-list');
  if (tree) {
    tree.replaceChildren();
    for (const d of [...inspector.querySelectorAll<HTMLDetailsElement>(':scope > details')]) {
      if (/^(장면 목록|목표 목록)/.test(d.querySelector('summary')?.textContent ?? '')) {
        d.open = true;
        tree.append(d);
      }
    }
  }
  const advanced = document.createElement('details');
  advanced.className = 'inspector-advanced';
  advanced.innerHTML = '<summary>고급 제작 도구</summary>';
  for (const d of [...inspector.querySelectorAll<HTMLDetailsElement>(':scope > details')]) {
    if (
      /^(시작 예시|개별 물리|고급 조건|선행 목표|관측·단서|설계 순서)/.test(
        d.querySelector('summary')?.textContent ?? '',
      )
    )
      advanced.append(d);
  }
  if (advanced.children.length > 1) inspector.append(advanced);
  inspector.querySelectorAll('.marker-coverage > span:not(.tested)').forEach((e) => e.remove());
  const badge = inspector.querySelector('.badge');
  if (badge) {
    const hint = document.createElement('p');
    hint.className = 'inspector-hint';
    hint.textContent = badge.textContent?.includes('선택')
      ? '지도에서 드래그 · 노란 손잡이로 형태 조절'
      : '장면에서 오브젝트를 선택하면 여기에 편집 항목이 나타납니다.';
    badge.after(hint);
  }
}
