// 아폴로 desktop app (Electron main process).
// Opens entirely from files inside the app: no web hosting, no local server, no
// internet needed to start or play. The stage workshop talks to the shared
// server whenever there is a connection, through Chromium's own network stack,
// so it follows the computer's proxy/PAC settings, VPN routes and installed
// certificates (school and company networks included).
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  net,
  protocol,
  screen,
  session,
  shell,
} from 'electron';
import { readFile } from 'node:fs/promises';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { allowServer, contentType, insideRoot, serverConfigUrl } from './serve.mjs';
import { setupUpdater } from './update/updater.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
// The game edition (the player installer) carries only the game: built into dist-game,
// no workshop menu or pages. The packaged game's package.json says "apolloEdition": "game";
// APOLLO_EDITION=game does the same from a project checkout.
const GAME_ONLY =
  process.env.APOLLO_EDITION === 'game' ||
  JSON.parse(readFileSync(path.join(here, '..', 'package.json'), 'utf8')).apolloEdition === 'game';
const content = path.join(here, '..', GAME_ONLY ? 'dist-game' : 'dist-workshop');
const ORIGIN = 'app://apollo';
// `--local-workshop`: open the stage workshop straight from this project folder (the
// files you edit), served by a local Vite server inside the app. No console window to
// keep open and no editor key: saves go to data/stages on this computer. Closing the
// window stops the server. Only in a project checkout (the installed app has no Vite).
const LOCAL = process.argv.includes('--local-workshop');
const projectRoot = path.join(here, '..');
let localServer;
let localOrigin = '';

// Saves (progress, settings, workshop drafts) live in the app's own profile folder,
// e.g. %APPDATA%\Apollo on Windows. The name stays fixed so updates keep the saves.
app.setName('아폴로');
// The local workshop keeps its own profile, so it can run next to the game app.
app.setPath(
  'userData',
  path.join(app.getPath('appData'), LOCAL ? 'Apollo Local Workshop' : 'Apollo'),
);
// UDP/QUIC is often blocked or mangled on school and office networks; plain HTTPS is reliable.
app.commandLine.appendSwitch('disable-quic');
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
  },
]);

// A copy that an update just started (`--replaced=`) waits for the old one to close.
const replacing = process.argv.some((a) => a.startsWith('--replaced='));
let singleLock = app.requestSingleInstanceLock();
if (!singleLock && !replacing) app.quit();

// New versions: checked from the source in update-config.json (GitHub releases for now).
// Only the game edition updates itself (the releases carry the game installers); the
// workshop app and its local mode do not.
const updater = LOCAL || !GAME_ONLY ? undefined : setupUpdater({ here });

/** The shared server: APOLLO_SERVER overrides the project's server-config.json. */
let sharedServer = '';
async function loadServer() {
  const config = path.join(here, '..', 'src/stages/server-config.json');
  sharedServer =
    serverConfigUrl(JSON.stringify({ url: process.env.APOLLO_SERVER ?? '' })) ||
    serverConfigUrl(await readFile(config, 'utf8').catch(() => '{}'));
}

/**
 * The workshop asks its own origin for /api/... (the key check, and an empty
 * server address). In the app that origin is app://apollo, so those requests go
 * on to the shared server through Chromium's network stack.
 */
async function forward(request, url) {
  if (!sharedServer)
    return Response.json({ error: '공유 서버 주소가 설정되지 않았습니다.' }, { status: 503 });
  const headers = new Headers(request.headers);
  headers.delete('origin');
  headers.delete('host');
  try {
    return await net.fetch(sharedServer + url.pathname + url.search, {
      method: request.method,
      headers,
      body: ['GET', 'HEAD'].includes(request.method) ? undefined : await request.arrayBuffer(),
      bypassCustomProtocolHandlers: true,
    });
  } catch (error) {
    return Response.json(
      {
        error: '공유 서버에 연결하지 못했습니다. 인터넷 연결을 확인하세요. (' + error.message + ')',
      },
      { status: 502 },
    );
  }
}

/** Files of the built game and workshop, served under app://apollo/. */
function serveContent() {
  protocol.handle('app', async (request) => {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/') || url.pathname === '/healthz')
      return forward(request, url);
    let pathname = decodeURIComponent(url.pathname);
    if (pathname === '/') pathname = '/index.html';
    if (pathname === '/editor') pathname = '/editor.html';
    if (GAME_ONLY && pathname.startsWith('/editor'))
      return new Response('Not found', { status: 404 });
    const file = path.join(content, pathname);
    if (!insideRoot(content, file)) return new Response('Not found', { status: 404 });
    try {
      return new Response(await readFile(file), {
        headers: { 'Content-Type': contentType(file) },
      });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });
}

/**
 * The shared server only accepts its own web origin or no origin for workshop
 * writes. The app's pages have the app:// origin, so for the server's API the
 * request leaves without an Origin header (like a tool, not a foreign site) and
 * the answer is marked readable by the app. Nothing changes on the server.
 */
function connectWorkshop() {
  const api = { urls: ['https://*/api/*', 'http://*/api/*'] };
  session.defaultSession.webRequest.onBeforeSendHeaders(api, (details, done) => {
    const headers = { ...details.requestHeaders };
    if (allowServer(details.url))
      for (const key of Object.keys(headers))
        if (key.toLowerCase() === 'origin') delete headers[key];
    done({ requestHeaders: headers });
  });
  session.defaultSession.webRequest.onHeadersReceived(api, (details, done) => {
    if (!allowServer(details.url)) return done({});
    const headers = Object.fromEntries(
      Object.entries(details.responseHeaders ?? {}).filter(
        ([key]) => !key.toLowerCase().startsWith('access-control-'),
      ),
    );
    headers['Access-Control-Allow-Origin'] = [ORIGIN];
    headers['Access-Control-Allow-Methods'] = ['GET, POST, PUT, DELETE, OPTIONS'];
    headers['Access-Control-Allow-Headers'] = ['Authorization, Content-Type, If-Match'];
    headers['Access-Control-Expose-Headers'] = ['ETag'];
    done({
      responseHeaders: headers,
      // Some proxies answer a CORS pre-check with 405; the real request decides.
      ...(details.method === 'OPTIONS' ? { statusLine: 'HTTP/1.1 204 No Content' } : {}),
    });
  });
}

// The game window's mode and size, chosen in the game's settings (user, 2026-12-03) and
// kept for the next start, as games do: 전체 화면 · 최대화 창 · 창 (with a size).
const WINDOW_SIZES = [
  [1280, 720],
  [1366, 768],
  [1600, 900],
  [1920, 1080],
  [2560, 1440],
  [3840, 2160],
];
const windowFile = () => path.join(app.getPath('userData'), 'window.json');
function readWindowState() {
  try {
    const saved = JSON.parse(readFileSync(windowFile(), 'utf8'));
    return {
      mode: ['fullscreen', 'maximized', 'windowed'].includes(saved.mode) ? saved.mode : 'windowed',
      width: Number.isFinite(saved.width) ? saved.width : 1280,
      height: Number.isFinite(saved.height) ? saved.height : 800,
    };
  } catch {
    return { mode: 'windowed', width: 1280, height: 800 };
  }
}
let windowState;
function saveWindowState() {
  try {
    writeFileSync(windowFile(), JSON.stringify(windowState));
  } catch {
    /* A read-only profile still plays; the size just is not remembered. */
  }
}
/** What the settings page shows: the mode, the window's size, and the sizes that fit. */
function describeWindow(window) {
  const area = screen.getDisplayMatching(window.getBounds()).workAreaSize;
  const [width, height] =
    window.isFullScreen() || window.isMaximized()
      ? [windowState.width, windowState.height]
      : window.getContentSize();
  return {
    mode: window.isFullScreen() ? 'fullscreen' : window.isMaximized() ? 'maximized' : 'windowed',
    width,
    height,
    sizes: WINDOW_SIZES.filter(([w, h]) => w <= area.width && h <= area.height),
    screen: { width: area.width, height: area.height },
  };
}
function applyWindow(window, change) {
  if (change.width && change.height) {
    const area = screen.getDisplayMatching(window.getBounds()).workAreaSize;
    windowState.width = Math.max(800, Math.min(area.width, Math.round(change.width)));
    windowState.height = Math.max(560, Math.min(area.height, Math.round(change.height)));
  }
  if (change.mode) windowState.mode = change.mode;
  if (windowState.mode === 'fullscreen') window.setFullScreen(true);
  else {
    if (window.isFullScreen()) window.setFullScreen(false);
    if (windowState.mode === 'maximized') window.maximize();
    else {
      if (window.isMaximized()) window.unmaximize();
      window.setContentSize(windowState.width, windowState.height);
      window.center();
    }
  }
  saveWindowState();
  return describeWindow(window);
}
ipcMain.handle('apollo-window:get', (event) => {
  const window = BrowserWindow.fromWebContents(event.sender);
  return window ? describeWindow(window) : undefined;
});
ipcMain.handle('apollo-window:set', (event, change) => {
  const window = BrowserWindow.fromWebContents(event.sender);
  if (!window || typeof change !== 'object' || !change) return undefined;
  const mode = ['fullscreen', 'maximized', 'windowed'].includes(change.mode)
    ? change.mode
    : undefined;
  const width = Number(change.width),
    height = Number(change.height);
  return applyWindow(window, {
    mode,
    ...(Number.isFinite(width) && Number.isFinite(height) ? { width, height } : {}),
  });
});

function open(page = '/') {
  const origin = LOCAL ? localOrigin : ORIGIN;
  windowState ??= readWindowState();
  const game = !page.startsWith('/editor');
  const window = new BrowserWindow({
    width: game ? windowState.width : 1280,
    height: game ? windowState.height : 800,
    useContentSize: game,
    fullscreen: game && windowState.mode === 'fullscreen',
    minWidth: 360,
    minHeight: 560,
    backgroundColor: '#101820',
    title: page.startsWith('/editor') ? '아폴로 · 스테이지 제작소' : '아폴로',
    icon: path.join(here, 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      spellcheck: false,
      preload: path.join(here, 'preload.cjs'),
    },
  });
  if (game && windowState.mode === 'maximized') window.maximize();
  // A window resized or toggled by hand (F11, the edges, the menu) is remembered too.
  if (game) {
    const remember = () => {
      if (window.isDestroyed()) return;
      windowState.mode = window.isFullScreen()
        ? 'fullscreen'
        : window.isMaximized()
          ? 'maximized'
          : 'windowed';
      if (windowState.mode === 'windowed') {
        const [w, h] = window.getContentSize();
        windowState.width = w;
        windowState.height = h;
      }
      saveWindowState();
    };
    for (const name of [
      'resized',
      'maximize',
      'unmaximize',
      'enter-full-screen',
      'leave-full-screen',
    ])
      window.on(name, remember);
  }
  window.loadURL(origin + page);
  // Other sites open in the normal browser; the app never navigates away from itself.
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(origin)) {
      const next = new URL(url);
      open(next.pathname + next.search);
      return { action: 'deny' };
    }
    if (/^https?:/.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(origin)) {
      event.preventDefault();
      if (/^https?:/.test(url)) void shell.openExternal(url);
    }
  });
  return window;
}

function menu() {
  const template = [
    {
      label: '아폴로',
      submenu: [
        { label: '게임 창 열기', accelerator: 'CmdOrCtrl+N', click: () => open('/') },
        ...(GAME_ONLY
          ? []
          : [
              {
                label: '스테이지 제작소 열기',
                accelerator: 'CmdOrCtrl+E',
                click: () => open(LOCAL ? '/editor.html?local' : '/editor.html'),
              },
            ]),
        { type: 'separator' },
        { label: '끝내기', role: 'quit' },
      ],
    },
    {
      label: '보기',
      submenu: [
        { label: '전체 화면', role: 'togglefullscreen' },
        { label: '크게', role: 'zoomIn' },
        { label: '작게', role: 'zoomOut' },
        { label: '원래 크기', role: 'resetZoom' },
        { type: 'separator' },
        { label: '새로 고침', role: 'reload' },
        { label: '개발자 도구', role: 'toggleDevTools' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

app.on('second-instance', () => {
  const [window] = BrowserWindow.getAllWindows();
  if (window) {
    if (window.isMinimized()) window.restore();
    window.focus();
  } else open('/');
});
app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => void localServer?.close());

/** The project's own dev server, started inside the app (see LOCAL above). */
async function startLocalWorkshop() {
  process.env.VITE_CONFIG_NATIVE_IGNORE_WARNING ??= 'true';
  const vite = await import(
    pathToFileURL(path.join(projectRoot, 'node_modules/vite/dist/node/index.js')).href
  );
  localServer = await vite.createServer({
    root: projectRoot,
    configFile: path.join(projectRoot, 'vite.config.ts'),
    server: { host: '127.0.0.1', port: 5173, strictPort: false },
    logLevel: 'warn',
  });
  await localServer.listen();
  localOrigin = localServer.resolvedUrls.local[0].replace(/\/$/, '');
}

app.whenReady().then(async () => {
  for (let i = 0; !singleLock && i < 30; i++) {
    await new Promise((r) => setTimeout(r, 500));
    singleLock = app.requestSingleInstanceLock();
  }
  if (!singleLock) return app.quit();
  if (LOCAL) {
    try {
      await startLocalWorkshop();
    } catch (error) {
      dialog.showErrorBox(
        '아폴로 제작소',
        '로컬 제작소를 시작하지 못했습니다. 프로젝트 폴더의 editor.cmd로 다시 실행하세요.\n\n' +
          (error?.message ?? error),
      );
      app.quit();
      return;
    }
    menu();
    open('/editor.html?local');
    return;
  }
  await loadServer();
  serveContent();
  connectWorkshop();
  menu();
  open(process.argv.includes('--editor') && !GAME_ONLY ? '/editor.html' : '/');
  updater?.start();
  // The free shared server sleeps when idle; wake it now so the workshop and the
  // latest stage list answer quickly later. Offline, this quietly does nothing.
  if (sharedServer) net.fetch(sharedServer + '/healthz').catch(() => {});
});
