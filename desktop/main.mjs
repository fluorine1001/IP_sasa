// 아폴로 desktop app (Electron main process).
// Opens entirely from files inside the app: no web hosting, no local server, no
// internet needed to start or play. The stage workshop talks to the shared
// server whenever there is a connection, through Chromium's own network stack,
// so it follows the computer's proxy/PAC settings, VPN routes and installed
// certificates (school and company networks included).
import { app, BrowserWindow, dialog, Menu, net, protocol, session, shell } from 'electron';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { allowServer, contentType, insideRoot, serverConfigUrl } from './serve.mjs';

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

if (!app.requestSingleInstanceLock()) app.quit();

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

function open(page = '/') {
  const origin = LOCAL ? localOrigin : ORIGIN;
  const window = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 360,
    minHeight: 560,
    backgroundColor: '#101820',
    title: page.startsWith('/editor') ? '아폴로 · 스테이지 제작소' : '아폴로',
    icon: path.join(here, 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, sandbox: true, spellcheck: false },
  });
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
  // The free shared server sleeps when idle; wake it now so the workshop and the
  // latest stage list answer quickly later. Offline, this quietly does nothing.
  if (sharedServer) net.fetch(sharedServer + '/healthz').catch(() => {});
});
