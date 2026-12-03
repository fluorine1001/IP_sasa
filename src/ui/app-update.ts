// The desktop app's updater as the pages see it (desktop/update/updater.mjs through the
// preload bridge). In a browser there is no bridge and nothing here shows.
import './app-update.css';

export type UpdateState = {
  phase:
    | 'idle'
    | 'checking'
    | 'current'
    | 'available'
    | 'downloading'
    | 'ready'
    | 'installing'
    | 'manual'
    | 'error';
  current: string;
  method: 'nsis' | 'portable' | 'appimage' | 'dmg' | 'none';
  auto: boolean;
  progress?: number;
  error?: string;
  available?: {
    version: string;
    notes?: string;
    date?: string;
    page?: string;
    canInstall: boolean;
    size?: number;
    skipped?: boolean;
  };
};

type Bridge = {
  state(): Promise<UpdateState>;
  check(): Promise<UpdateState>;
  download(): Promise<UpdateState>;
  install(): Promise<UpdateState>;
  page(): Promise<void>;
  skip(version: string): Promise<UpdateState>;
  setAuto(on: boolean): Promise<UpdateState>;
  onState(listener: (s: UpdateState) => void): () => void;
};

export const appUpdate = (window as unknown as { apolloUpdate?: Bridge }).apolloUpdate;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const mb = (bytes?: number) => (bytes ? ` · ${(bytes / 1048576).toFixed(0)}MB` : '');

/** One line for the settings row. */
export function updateStatusText(s: UpdateState) {
  switch (s.phase) {
    case 'checking':
      return '확인 중…';
    case 'current':
      return '최신 버전입니다';
    case 'available':
      return `새 버전 ${s.available!.version}`;
    case 'downloading':
      return `내려받는 중 ${Math.round((s.progress ?? 0) * 100)}%`;
    case 'ready':
      return '설치 준비됨';
    case 'installing':
      return '설치하는 중…';
    case 'manual':
      return '열린 창에서 Apollo를 응용 프로그램 폴더로 옮기세요';
    case 'error':
      return s.error ?? '확인하지 못했습니다';
    default:
      return '';
  }
}

/** The main button for the current phase, or none. */
function action(s: UpdateState): { id: string; label: string } | undefined {
  if (s.phase === 'available')
    return s.available!.canInstall && s.method !== 'none'
      ? { id: 'download', label: s.method === 'dmg' ? '내려받기' : '업데이트' }
      : { id: 'page', label: '받는 곳 열기' };
  if (s.phase === 'ready')
    return { id: 'install', label: s.method === 'dmg' ? '열기' : '다시 시작해 설치' };
  return undefined;
}
async function run(id: string, s: UpdateState) {
  if (!appUpdate) return;
  if (id === 'download') await appUpdate.download();
  else if (id === 'install') await appUpdate.install();
  else if (id === 'page') await appUpdate.page();
  else if (id === 'skip' && s.available) await appUpdate.skip(s.available.version);
  else if (id === 'check') await appUpdate.check();
}

/**
 * A small notice in a corner of the title screen when a new version is out: the version,
 * the change notes on demand, and one button. Skipped versions stay quiet here (the
 * settings row still offers them).
 */
export function mountUpdateNotice(host: HTMLElement, signal: AbortSignal) {
  if (!appUpdate) return;
  const box = document.createElement('aside');
  box.className = 'update-notice panel';
  box.setAttribute('aria-live', 'polite');
  box.hidden = true;
  host.append(box);
  let state: UpdateState | undefined;
  const render = () => {
    const s = state;
    const show =
      !!s &&
      (['downloading', 'ready', 'installing', 'manual'].includes(s.phase) ||
        (s.phase === 'available' && !s.available?.skipped) ||
        (s.phase === 'error' && !!s.available));
    box.hidden = !show;
    if (!show || !s) return;
    const a = action(s);
    const v = s.available;
    box.innerHTML =
      `<b class="update-title">새 버전 ${esc(v?.version ?? '')}<small>${v?.canInstall ? mb(v.size) : ''}</small></b>` +
      (v?.notes
        ? `<details class="update-notes"><summary>바뀐 점</summary><p>${esc(v.notes).replace(/\n/g, '<br>')}</p></details>`
        : '') +
      (s.phase === 'downloading'
        ? `<progress max="1" value="${s.progress ?? 0}"></progress>`
        : s.phase === 'available' || s.phase === 'ready'
          ? ''
          : `<p class="update-line">${esc(updateStatusText(s))}</p>`) +
      `<div class="update-actions">${a ? `<button class="ui-btn sm primary" data-update="${a.id}">${a.label}</button>` : ''}${s.phase === 'available' ? '<button class="ui-btn sm quiet" data-update="skip">건너뛰기</button>' : ''}${s.phase === 'error' ? '<button class="ui-btn sm" data-update="download">다시</button>' : ''}</div>`;
  };
  box.addEventListener(
    'click',
    (e) => {
      const id = (e.target as HTMLElement).closest<HTMLElement>('[data-update]')?.dataset.update;
      if (id && state) void run(id, state);
    },
    { signal },
  );
  const off = appUpdate.onState((s) => {
    state = s;
    render();
  });
  signal.addEventListener('abort', () => {
    off();
    box.remove();
  });
  // The workshop app has the bridge but no updater: its answer is a refusal.
  appUpdate
    .state()
    .then((s) => {
      state = s;
      render();
    })
    .catch(() => {});
}

/** The settings rows' markup: version and state, a check button, the automatic check. */
export function updateRowsHtml(row: (label: string, control: string, hint?: string) => string) {
  if (!appUpdate) return '';
  return (
    row(
      '업데이트',
      `<span class="update-row"><span id="update-status" class="update-status"></span><span id="update-actions" class="update-actions"></span></span>`,
    ) + row('시작할 때 새 버전 확인', '<input id="update-auto" type="checkbox" class="switch">')
  );
}

/** Keeps the settings rows in step with the updater; call after the rows are drawn. */
export function bindUpdateRows(root: HTMLElement, signal: AbortSignal) {
  if (!appUpdate) return;
  const status = root.querySelector<HTMLElement>('#update-status'),
    actions = root.querySelector<HTMLElement>('#update-actions'),
    auto = root.querySelector<HTMLInputElement>('#update-auto');
  if (!status || !actions || !auto) return;
  let state: UpdateState | undefined;
  const render = () => {
    if (!state) return;
    status.textContent = `${state.current} · ${updateStatusText(state) || '—'}`;
    const a = action(state);
    const busy = ['checking', 'downloading', 'installing'].includes(state.phase);
    actions.innerHTML =
      (a ? `<button class="ui-btn sm primary" data-update="${a.id}">${a.label}</button> ` : '') +
      (busy ? '' : '<button class="ui-btn sm" data-update="check">지금 확인</button>');
    auto.checked = state.auto;
  };
  actions.addEventListener(
    'click',
    (e) => {
      const id = (e.target as HTMLElement).closest<HTMLElement>('[data-update]')?.dataset.update;
      if (id && state) void run(id, state);
    },
    { signal },
  );
  auto.addEventListener('change', () => void appUpdate!.setAuto(auto.checked), { signal });
  const off = appUpdate.onState((s) => {
    state = s;
    render();
  });
  signal.addEventListener('abort', off);
  // The workshop app has the bridge but no updater: its answer is a refusal.
  appUpdate
    .state()
    .then((s) => {
      state = s;
      render();
    })
    .catch(() => {
      for (const e of [status, auto]) e.closest<HTMLElement>('.setting')?.remove();
    });
}
