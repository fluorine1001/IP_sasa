import './style.css';
import { controls, readSaved, writeSaved, type App, type Screen } from '../../app/core.ts';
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
 * Tabs on the left, one page on the right; the sheet keeps one size whichever tab is open.
 * Every change applies at once and is saved.
 */
type Tab = 'video' | 'audio' | 'controls' | 'access' | 'data';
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
  ['<kbd>C</kbd>', '시점 바꾸기 (본체 → 분리체 → 자유)'],
  ['<kbd>1</kbd> · <kbd>4</kbd>', '1배속 · 4배속'],
  ['<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> · 휠', '지도 이동 · 확대'],
  ['<kbd>Esc</kbd>', '일시정지 메뉴'],
];

export function settingsScreen(app: App): Screen {
  const abort = new AbortController(),
    s = app.settings;
  let tab: Tab = (readSaved<string>('apollo-settings-tab', 'video') as Tab) ?? 'video';
  if (!TABS.some(([id]) => id === tab)) tab = 'video';
  const percent = (v: number) => `${Math.round(v * 100)}%`;
  const row = (label: string, control: string, note = '') =>
    `<div class="setting"><span>${label}${note ? `<small>${note}</small>` : ''}</span>${control}</div>`;
  const range = (id: string, min: number, max: number, step: number, value: number, text: string) =>
    `<span class="setting-range"><input id="${id}" type="range" min="${min}" max="${max}" step="${step}" value="${value}"><output for="${id}">${text}</output></span>`;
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
          row(
            '전체 화면',
            `<button id="fullscreen-toggle" class="ui-btn sm" aria-pressed="${!!document.fullscreenElement}">${document.fullscreenElement ? '창으로' : '전체 화면으로'}</button>`,
          ) +
          row(
            '지도 해상도',
            range('renderScale', 0.5, 1.5, 0.05, s.renderScale, percent(s.renderScale)),
            '낮추면 가벼워지고, 높이면 선이 매끄러워집니다',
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
          row('소리 끄기', check('muted', s.muted)) +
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
          row('창이 뒤로 가면 소리 끄기', check('muteUnfocused', s.muteUnfocused))
        );
      case 'controls': {
        const rate = savedPlaybackRate();
        return (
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
          `<h3 class="settings-sub">단축키</h3><dl class="settings-keys">${KEYS.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`
        );
      }
      case 'access':
        return (
          row('글자·버튼 크기', range('uiScale', 0.85, 1.25, 0.05, s.uiScale, percent(s.uiScale))) +
          row(
            '장식 움직임 줄이기',
            check('reducedMotion', s.reducedMotion),
            '깜빡임 · 흔들림 · 장식 애니메이션',
          )
        );
      case 'data':
        return row(
          t('settings.reset'),
          `<button id="reset-progress" class="ui-btn danger sm">${t('settings.reset')}</button>`,
          t('settings.resetHint'),
        );
    }
  };
  const render = () => {
    app.root.innerHTML = `<main class="menu-sheet settings-sheet"><header class="settings-head"><h1>${t('settings.title')}</h1><button id="back" class="ui-btn">← ${t('common.back')}</button></header>
<div class="settings-body"><nav class="settings-tabs" role="tablist" aria-label="설정 분류">${TABS.map(
      ([id, label]) =>
        `<button role="tab" data-tab="${id}" aria-selected="${id === tab}">${label}</button>`,
    ).join('')}</nav><section class="settings-page" role="tabpanel">${TABS.map(
      ([id, label]) =>
        `<div class="settings-group" data-page="${id}"${id === tab ? '' : ' hidden'}><h2>${label}</h2>${page(id)}</div>`,
    ).join('')}</section></div></main>`;
  };
  render();
  const el = <T extends HTMLElement = HTMLInputElement>(id: string) =>
    app.root.querySelector<T>('#' + id);
  const save = () => app.saveSettings();
  app.root.addEventListener(
    'input',
    (e) => {
      const input = e.target as HTMLInputElement;
      const out = app.root.querySelector<HTMLOutputElement>(`output[for="${input.id}"]`);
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
  app.root.addEventListener(
    'click',
    (e) => {
      const target = e.target as HTMLElement;
      const tabButton = target.closest<HTMLButtonElement>('[data-tab]');
      if (tabButton) {
        tab = tabButton.dataset.tab as Tab;
        writeSaved('apollo-settings-tab', tab);
        app.root
          .querySelectorAll<HTMLButtonElement>('[data-tab]')
          .forEach((b) => b.setAttribute('aria-selected', String(b === tabButton)));
        app.root.querySelectorAll<HTMLElement>('[data-page]').forEach((p) => {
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
    app.root,
    {
      back: () => app.go('title'),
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
  return { dispose: () => abort.abort() };
}
