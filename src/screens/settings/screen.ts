import { SHORTCUTS, shortcutSections } from '../../ui/shortcuts';
import './style.css';
import { bindUpdateRows, updateRowsHtml } from '../../ui/app-update';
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

// The play-test log's key (written by the flight screen, src/app/playtest-log.ts); this
// screen only counts, exports and clears it.
const PLAYTEST_KEY = 'apollo-playtest-v1';
const readPlaytest = (): unknown[] => {
  try {
    const v = JSON.parse(localStorage.getItem(PLAYTEST_KEY) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};
const clearPlaytest = () => {
  try {
    localStorage.removeItem(PLAYTEST_KEY);
  } catch {}
};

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

/** The desktop app's window, when the game runs in it (desktop/preload.cjs). */
type WindowInfo = {
  mode: 'windowed' | 'maximized' | 'fullscreen';
  width: number;
  height: number;
  sizes: [number, number][];
  screen: { width: number; height: number };
};
const appWindow = (
  window as unknown as {
    apolloWindow?: {
      get: () => Promise<WindowInfo | undefined>;
      set: (
        change: Partial<Pick<WindowInfo, 'mode' | 'width' | 'height'>>,
      ) => Promise<WindowInfo | undefined>;
    };
  }
).apolloWindow;

export const FRAME_MIN = 20,
  FRAME_MAX = 240,
  FRAME_CAP_KEY = 'apollo-frame-cap';
/** The frame rate the limit uses when it is on (remembered while it is off). */
const frameCap = () => {
  const n = Number(readSaved<number>(FRAME_CAP_KEY, 60));
  return Number.isFinite(n) ? Math.max(FRAME_MIN, Math.min(FRAME_MAX, Math.round(n))) : 60;
};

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
          (appWindow
            ? // The desktop app: mode and size as games offer them (user, 2026-12-03).
              row(
                '화면 모드',
                choice(
                  'windowMode',
                  [
                    ['windowed', '창'],
                    ['maximized', '최대화 창'],
                    ['fullscreen', '전체 화면'],
                  ],
                  '',
                ),
                '전체 화면은 화면 전체를 테두리 없이 씁니다. F11로도 바꿀 수 있습니다',
              ) +
              row(
                '창 크기',
                '<select id="windowSize" class="ui-select" aria-label="창 크기"></select>',
                '창 모드에서 게임 화면의 크기입니다. 창 가장자리를 끌어 바꾼 크기도 기억합니다',
              )
            : row(
                '전체 화면',
                `<button id="fullscreen-toggle" class="ui-btn sm" aria-pressed="${!!document.fullscreenElement}">${document.fullscreenElement ? '창으로' : '전체 화면으로'}</button>`,
              )) +
          // Any rate from 20 to 240 by slider or by typing; "제한 없음" is its own switch
          // (user, 2026-12-03).
          row(
            '프레임 제한',
            `<span class="setting-range frame-cap"><input id="frameCap" type="range" min="${FRAME_MIN}" max="${FRAME_MAX}" step="1" value="${frameCap()}" style="--fill:${fill(FRAME_MIN, FRAME_MAX, frameCap())}%" ${s.frameLimit === 0 ? 'disabled' : ''} aria-label="초당 프레임 제한"><input id="frameCapText" class="frame-cap-text" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="3" value="${frameCap()}" ${s.frameLimit === 0 ? 'disabled' : ''} aria-label="초당 프레임 제한 숫자"><small>fps</small></span>`,
          ) +
          row('프레임 제한 없음', check('frameUnlimited', s.frameLimit === 0)) +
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
            '빈 구간 빨리 감기',
            check('coastFast', s.coastFast),
            '엔진이 꺼져 있고 곧 할 일이 없으면 8배로 지나갑니다',
          ) +
          row(
            '궤도 계산기',
            check('orbitTool', s.orbitTool),
            '한 천체만 따진 궤도를 지도에 그립니다',
          ) +
          sub('단축키') +
          `<div class="settings-shortcuts">${shortcutSections(SHORTCUTS, 'settings-keys')}</div>`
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
            '플레이 기록 남기기',
            check('playtestLog', s.playtestLog),
            '끝난 비행마다 시도 수·시간을 이 기기에만 적습니다',
          ) +
          row(
            '플레이 기록',
            `<span class="update-row"><button id="playtest-export" class="ui-btn sm">내보내기 (${readPlaytest().length})</button><button id="playtest-clear" class="ui-btn sm">지우기</button></span>`,
          ) +
          updateRowsHtml(row) +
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
  bindUpdateRows(root, abort.signal);
  const el = <T extends HTMLElement = HTMLInputElement>(id: string) =>
    root.querySelector<T>('#' + id);
  /** Show the app window's mode and size; the size list holds the sizes that fit this
   *  screen, and the window's own size when it is none of them. */
  function showWindow(info?: WindowInfo) {
    if (!info) return;
    root
      .querySelectorAll<HTMLButtonElement>('[data-choice="windowMode"] [data-value]')
      .forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.value === info.mode)));
    const select = el<HTMLSelectElement>('windowSize');
    if (!select) return;
    const sizes = info.sizes.map(([w, h]) => `${w}x${h}`);
    const current = `${info.width}x${info.height}`;
    if (!sizes.includes(current)) sizes.push(current);
    sizes.sort((a, b) => Number(a.split('x')[0]) - Number(b.split('x')[0]));
    select.innerHTML = sizes
      .map(
        (v) =>
          `<option value="${v}" ${v === current ? 'selected' : ''}>${v.replace('x', ' × ')}${info.sizes.some(([w, h]) => `${w}x${h}` === v) ? '' : ' (지금 창)'}</option>`,
      )
      .join('');
    select.disabled = info.mode !== 'windowed';
  }
  void appWindow?.get().then(showWindow);
  root.addEventListener(
    'change',
    (e) => {
      const select = e.target as HTMLSelectElement;
      if (select.id !== 'windowSize') return;
      const [width, height] = select.value.split('x').map(Number);
      void appWindow?.set({ mode: 'windowed', width, height }).then(showWindow);
    },
    { signal: abort.signal },
  );
  const save = () => app.saveSettings();
  /** The rate the slider shows, kept while "제한 없음" is on. */
  const setCap = (n: number, from?: 'range' | 'text') => {
    const cap = Math.max(FRAME_MIN, Math.min(FRAME_MAX, Math.round(n)));
    writeSaved(FRAME_CAP_KEY, cap);
    const slider = el('frameCap'),
      text = el('frameCapText');
    if (slider && from !== 'range') {
      slider.value = String(cap);
      slider.style.setProperty('--fill', `${fill(FRAME_MIN, FRAME_MAX, cap)}%`);
    }
    if (text && from !== 'text') text.value = String(cap);
    if (s.frameLimit !== 0) s.frameLimit = cap;
    save();
  };
  // The typed rate takes digits only.
  root.addEventListener(
    'beforeinput',
    (e) => {
      if ((e.target as HTMLElement).id === 'frameCapText' && e.data && /\D/.test(e.data))
        e.preventDefault();
    },
    { signal: abort.signal },
  );
  root.addEventListener(
    'change',
    (e) => {
      const input = e.target as HTMLInputElement;
      if (input.id === 'frameCapText') setCap(Number(input.value) || frameCap());
    },
    { signal: abort.signal },
  );
  root.addEventListener(
    'input',
    (e) => {
      const input = e.target as HTMLInputElement;
      if (input.id === 'frameCapText') {
        input.value = input.value.replace(/\D/g, '').slice(0, 3);
        const n = Number(input.value);
        if (n >= FRAME_MIN && n <= FRAME_MAX) setCap(n, 'text');
        return;
      }
      if (input.id === 'frameCap') {
        input.style.setProperty('--fill', `${fill(FRAME_MIN, FRAME_MAX, Number(input.value))}%`);
        setCap(Number(input.value), 'range');
        return;
      }
      if (input.id === 'frameUnlimited') {
        s.frameLimit = input.checked ? 0 : frameCap();
        for (const id of ['frameCap', 'frameCapText']) {
          const field = el(id);
          if (field) field.disabled = input.checked;
        }
        save();
        return;
      }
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
        case 'coastFast':
        case 'playtestLog':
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
        if (group.dataset.choice === 'windowMode')
          void appWindow
            ?.set({ mode: option.dataset.value as WindowInfo['mode'] })
            .then(showWindow);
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
      'playtest-export': () => {
        const blob = new Blob([JSON.stringify(readPlaytest(), null, 2)], {
          type: 'application/json',
        });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'apollo-playtest.json';
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      },
      'playtest-clear': () => {
        clearPlaytest();
        const b = el<HTMLButtonElement>('playtest-export');
        if (b) b.textContent = '내보내기 (0)';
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
