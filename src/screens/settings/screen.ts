import './style.css';
import {
  backdrop,
  controls,
  prepare,
  readSaved,
  writeSaved,
  type App,
  type Screen,
} from '../../app/core.ts';
import { t } from '../../i18n';
import { eventSound, uiSound } from '../../audio/engine';
import {
  savedPlaybackRate,
  savePlaybackRate,
  rateOf,
  positionOf,
  rateText,
  RATE_MIN,
  RATE_MAX,
} from '../../ui/playback-rate';

/**
 * Settings, sorted the way games sort them: 화면 · 소리 · 조작 · 접근성 · 데이터.
 * Tabs with an icon each, one page at a time over the painted sky of the title screen; the
 * sheet keeps one size whichever tab is open and a long page scrolls inside it. Rows are
 * grouped under small headings, notes sit behind a ? beside the name, and the way back is
 * an arrow key in the corner (user's design, 2026-12-01).
 * Every change applies at once and is saved.
 * The look is 관제 콘솔, picked by the user from three trial looks (2026-12-01).
 */
type Tab = 'video' | 'audio' | 'controls' | 'access' | 'data';
const ICON: Record<Tab, string> = {
  video:
    '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M9 20h6M12 16v4"/><path d="M7 12l3-3 2 2 4-4"/>',
  audio:
    '<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>',
  controls:
    '<rect x="2.5" y="7" width="19" height="11" rx="5"/><path d="M7 10.5v4M5 12.5h4"/><circle cx="15.5" cy="11" r="1"/><circle cx="18" cy="13.5" r="1"/>',
  access:
    '<circle cx="12" cy="4.5" r="2"/><path d="M5 8.5l7 1.5 7-1.5M12 10v4.5M12 14.5l-3.5 6M12 14.5l3.5 6"/>',
  data: '<ellipse cx="12" cy="5.5" rx="7.5" ry="2.5"/><path d="M4.5 5.5v13c0 1.4 3.4 2.5 7.5 2.5s7.5-1.1 7.5-2.5v-13"/><path d="M4.5 12c0 1.4 3.4 2.5 7.5 2.5s7.5-1.1 7.5-2.5"/>',
};
const icon = (tab: Tab) =>
  `<svg class="tab-icon" viewBox="0 0 24 24" aria-hidden="true">${ICON[tab]}</svg>`;
const TABS: [Tab, string][] = [
  ['video', '화면'],
  ['audio', '소리'],
  ['controls', '조작'],
  ['access', '접근성'],
  ['data', '데이터'],
];
const RESET_KEYS = [
  'orbit-completed-v1',
  'orbit-medals-v1',
  'apollo-briefed-v1',
  'apollo-first-run-v1',
  'orbit-chapter-v1',
];
const KEYS: [string, string][] = [
  ['<kbd>Space</kbd>', '발사 · 일시정지'],
  ['<kbd>R</kbd>', '다시 발사'],
  ['<kbd>E</kbd>', '끝까지 바로 비행'],
  ['<kbd>Ctrl</kbd> <kbd>Z</kbd>', '계획 되돌리기'],
  ['<kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>Z</kbd>', '계획 다시 하기'],
  ['<kbd>←</kbd> <kbd>→</kbd>', '고른 예약 옮기기 (Shift: 1초씩)'],
  ['<kbd>Delete</kbd>', '고른 예약 지우기'],
  ['<kbd>Ctrl</kbd> <kbd>S</kbd>', '진행 저장 (다음에 이 임무를 열면 이어서)'],
  ['<kbd>C</kbd>', '시점 바꾸기 (본체 → 분리체 → 자유)'],
  ['<kbd>H</kbd>', '패널 모두 접기 · 펴기'],
  ['<kbd>1</kbd> · <kbd>4</kbd>', '1배속 · 4배속'],
  ['<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>', '지도 이동'],
  ['<kbd>휠</kbd>', '지도 확대 · 축소'],
  ['<kbd>Esc</kbd>', '일시정지 메뉴'],
];

/** In a flight the same sheet opens over the game (`embed`): it draws into `host`, has no
 *  sky of its own, and its back key returns to the flight (user, 2026-12-02). */
export function settingsScreen(app: App, embed?: { host: HTMLElement; back: () => void }): Screen {
  const abort = new AbortController(),
    s = app.settings,
    root: HTMLElement = embed?.host ?? app.root;
  let tab: Tab = (readSaved<string>('apollo-settings-tab', 'video') as Tab) ?? 'video';
  if (!TABS.some(([id]) => id === tab)) tab = 'video';
  const percent = (v: number) => `${Math.round(v * 100)}%`;
  /** How far along its track a slider sits, for the filled part of the track. */
  const fill = (min: number, max: number, v: number) =>
    Math.round(((v - min) / (max - min)) * 1000) / 10;
  /** A setting's row. Its note sits behind a small ? beside the name (hover or focus shows
   *  it), so the rows stay one line each (user's design, 2026-12-01). */
  const row = (label: string, control: string, note = '') =>
    `<div class="setting"><span class="setting-label">${
      note
        ? `<span class="setting-name">${label}<span class="help"><button type="button" class="help-btn" data-raw aria-label="${label} 설명: ${note}">?</button><span class="ux-tip help-tip" aria-hidden="true">${note}</span></span></span>`
        : label
    }</span>${control}</div>`;
  const sub = (title: string) => `<h3 class="settings-sub">${title}</h3>`;
  const range = (id: string, min: number, max: number, step: number, value: number, text: string) =>
    `<span class="setting-range"><input id="${id}" type="range" min="${min}" max="${max}" step="${step}" value="${value}" style="--fill:${fill(min, max, value)}%"><output for="${id}">${text}</output></span>`;
  const check = (id: string, on: boolean) =>
    `<input id="${id}" type="checkbox" class="switch" ${on ? 'checked' : ''}>`;
  const choice = (id: string, options: [string, string][], current: string) =>
    `<span class="setting-choice" role="group" data-choice="${id}">${options
      .map(
        ([v, label]) =>
          `<button type="button" data-value="${v}" aria-pressed="${v === current}">${label}</button>`,
      )
      .join('')}</span>`;
  const briefing = () => readSaved<boolean>('apollo-briefing-auto', true) !== false;
  const page = (id: Tab) => {
    switch (id) {
      case 'video':
        return (
          sub('창') +
          row(
            '전체 화면',
            `<button id="fullscreen-toggle" class="ui-btn sm" aria-pressed="${!!document.fullscreenElement}">${document.fullscreenElement ? '창으로' : '전체 화면으로'}</button>`,
          ) +
          row(
            '프레임 제한',
            choice(
              'frameLimit',
              [
                ['30', '30'],
                ['60', '60'],
                ['120', '120'],
                ['0', '제한 없음'],
              ],
              String(s.frameLimit),
            ),
          ) +
          sub('지도') +
          row(
            '지도 해상도',
            range('renderScale', 0.5, 1.5, 0.05, s.renderScale, percent(s.renderScale)),
            '낮추면 가벼워지고, 높이면 선이 매끄러워집니다',
          ) +
          row(
            '배경 효과',
            choice(
              'effects',
              [
                ['high', '그림 하늘'],
                ['low', '가볍게'],
              ],
              s.effects,
            ),
          ) +
          row('좌표 격자', check('grid', s.grid)) +
          row('지나온 궤적', check('trails', s.trails))
        );
      case 'audio':
        return (
          sub('출력') +
          row('소리 끄기', check('muted', s.muted)) +
          sub('음량') +
          row('전체 음량', range('volume', 0, 1, 0.05, s.volume, percent(s.volume))) +
          row(
            '효과음',
            range('sfxVolume', 0, 1, 0.05, s.sfxVolume, percent(s.sfxVolume)),
            '엔진 · 분리 · 접지',
          ) +
          row('화면 조작음', range('uiVolume', 0, 1, 0.05, s.uiVolume, percent(s.uiVolume))) +
          row(
            '배경음',
            range('ambienceVolume', 0, 1, 0.05, s.ambienceVolume, percent(s.ambienceVolume)),
          ) +
          sub('창') +
          row('창이 뒤로 가면 소리 끄기', check('muteUnfocused', s.muteUnfocused))
        );
      case 'controls': {
        const rate = savedPlaybackRate();
        return (
          sub('비행') +
          row(
            '처음 배속',
            range(
              'playbackRate',
              Math.log2(RATE_MIN),
              Math.log2(RATE_MAX),
              0.01,
              positionOf(rate),
              rateText(rate),
            ),
          ) +
          row(
            '−/+ 누르고 있을 때 빠르기',
            range('repeatSpeed', 0.5, 2, 0.1, s.repeatSpeed, s.repeatSpeed.toFixed(1) + '×'),
          ) +
          row('임무를 열 때 브리핑 보기', check('briefingAuto', briefing())) +
          row(
            '궤도 계산기',
            check('orbitTool', s.orbitTool),
            '한 천체만 따진 궤도를 지도에 그립니다',
          ) +
          sub('단축키') +
          `<dl class="settings-keys">${KEYS.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`
        );
      }
      case 'access':
        return (
          sub('보기') +
          row('글자·버튼 크기', range('uiScale', 0.85, 1.25, 0.05, s.uiScale, percent(s.uiScale))) +
          row(
            '장식 움직임 줄이기',
            check('reducedMotion', s.reducedMotion),
            '깜빡임 · 흔들림 · 장식 애니메이션',
          )
        );
      case 'data':
        return (
          sub(t('settings.data')) +
          row(
            t('settings.reset'),
            `<button id="reset-progress" class="ui-btn danger sm">${t('settings.reset')}</button>`,
            t('settings.resetHint'),
          )
        );
    }
  };
  const render = () => {
    root.innerHTML = `${embed ? '' : '<canvas class="space" aria-hidden="true"></canvas>'}<main class="menu-sheet settings-sheet"><header class="settings-head"><h1>${t('settings.title')}</h1><button id="back" class="ui-btn back-btn" aria-label="${t('common.back')}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5l-7 7 7 7M4 12h16"/></svg><span class="ux-tip back-tip" aria-hidden="true">${t('common.back')}</span></button></header>
<div class="settings-body"><nav class="settings-tabs" role="tablist" aria-label="설정 분류">${TABS.map(
      ([id, label]) =>
        `<button role="tab" data-tab="${id}" aria-selected="${id === tab}">${icon(id)}<span class="tab-label">${label}</span></button>`,
    ).join('')}</nav><section class="settings-page" role="tabpanel">${TABS.map(
      ([id]) =>
        `<div class="settings-group" data-page="${id}"${id === tab ? '' : ' hidden'}><div class="settings-rows">${page(id)}</div></div>`,
    ).join('')}</section></div></main>`;
  };
  render();
  const el = <T extends HTMLElement = HTMLInputElement>(id: string) =>
    root.querySelector<T>('#' + id);
  const save = () => app.saveSettings();
  root.addEventListener(
    'input',
    (e) => {
      const input = e.target as HTMLInputElement;
      if (input.type === 'range')
        input.style.setProperty(
          '--fill',
          `${fill(Number(input.min), Number(input.max), Number(input.value))}%`,
        );
      const out = root.querySelector<HTMLOutputElement>(`output[for="${input.id}"]`);
      const v = Number(input.value);
      switch (input.id) {
        case 'volume':
        case 'sfxVolume':
        case 'uiVolume':
        case 'ambienceVolume':
          s[input.id] = v;
          if (out) out.value = percent(v);
          break;
        case 'renderScale':
        case 'uiScale':
          s[input.id] = v;
          if (out) out.value = percent(v);
          break;
        case 'repeatSpeed':
          s.repeatSpeed = v;
          if (out) out.value = v.toFixed(1) + '×';
          break;
        case 'playbackRate': {
          const rate = rateOf(v);
          savePlaybackRate(rate);
          if (out) out.value = rateText(rate);
          return;
        }
        case 'grid':
        case 'trails':
        case 'reducedMotion':
        case 'orbitTool':
        case 'muted':
        case 'muteUnfocused':
          s[input.id] = input.checked;
          break;
        case 'briefingAuto':
          writeSaved('apollo-briefing-auto', input.checked);
          return;
        default:
          return;
      }
      save();
      if (input.id === 'sfxVolume' || input.id === 'volume') eventSound('goal');
      else if (input.id === 'uiVolume') uiSound('click');
    },
    { signal: abort.signal },
  );
  root.addEventListener(
    'click',
    (e) => {
      const target = e.target as HTMLElement;
      const tabButton = target.closest<HTMLButtonElement>('[data-tab]');
      if (tabButton) {
        tab = tabButton.dataset.tab as Tab;
        writeSaved('apollo-settings-tab', tab);
        root
          .querySelectorAll<HTMLButtonElement>('[data-tab]')
          .forEach((b) => b.setAttribute('aria-selected', String(b === tabButton)));
        root.querySelectorAll<HTMLElement>('[data-page]').forEach((p) => {
          p.hidden = p.dataset.page !== tab;
        });
        return;
      }
      const option = target.closest<HTMLButtonElement>('[data-choice] [data-value]');
      if (option) {
        const group = option.closest<HTMLElement>('[data-choice]')!;
        group
          .querySelectorAll('button')
          .forEach((b) => b.setAttribute('aria-pressed', String(b === option)));
        if (group.dataset.choice === 'frameLimit') s.frameLimit = Number(option.dataset.value);
        if (group.dataset.choice === 'effects')
          s.effects = option.dataset.value === 'low' ? 'low' : 'high';
        save();
      }
    },
    { signal: abort.signal },
  );
  const syncFullscreen = () => {
    const b = el<HTMLButtonElement>('fullscreen-toggle');
    if (b) {
      b.textContent = document.fullscreenElement ? '창으로' : '전체 화면으로';
      b.setAttribute('aria-pressed', String(!!document.fullscreenElement));
    }
  };
  document.addEventListener('fullscreenchange', syncFullscreen, { signal: abort.signal });
  let armed = false;
  controls(
    root,
    {
      back: () => (embed ? embed.back() : app.go('title')),
      'fullscreen-toggle': () => {
        if (document.fullscreenElement) void document.exitFullscreen?.().catch(() => {});
        else void document.documentElement.requestFullscreen?.().catch(() => {});
      },
      'reset-progress': () => {
        const button = el<HTMLButtonElement>('reset-progress')!;
        if (!armed) {
          armed = true;
          button.textContent = t('settings.resetConfirm');
          return;
        }
        for (const key of RESET_KEYS) localStorage.removeItem(key);
        app.completed.clear();
        button.textContent = t('settings.resetDone');
        button.disabled = true;
      },
    },
    abort.signal,
  );
  const canvas = root.querySelector<HTMLCanvasElement>('canvas.space');
  return {
    frame: () => {
      if (!canvas) return;
      const { ctx, w, h } = prepare(canvas);
      backdrop(ctx, w, h, { x: 0, y: 0, zoom: 1 });
    },
    dispose: () => abort.abort(),
  };
}
