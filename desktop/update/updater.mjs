// The app's updater (Electron main process): checks the update source, downloads the
// installer for this kind of install, checks its SHA-256 and swaps the app.
//
//   Windows installer (NSIS)  run the new setup silently, the app restarts by itself
//   Windows portable          the new .exe next to the old one; the old one is removed
//   Linux AppImage            the same, next to the old AppImage
//   macOS (unsigned .dmg)     the disk image is opened; the player drags the app over
//
// Where versions come from is desktop/update-config.json (or APOLLO_UPDATE_SOURCE): the
// host can change without touching this file (docs/updates.md).
import { app, BrowserWindow, ipcMain, net, shell } from 'electron';
import { createHash } from 'node:crypto';
import { createWriteStream, readFileSync, writeFileSync } from 'node:fs';
import { chmod, mkdir, rename, rm, unlink } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { compareVersions, createSource, installMethod, METHOD_ASSET } from './release.mjs';

const CHECK_EVERY = 6 * 60 * 60 * 1000;
const FIRST_CHECK_DELAY = 8000;

export function setupUpdater({ here }) {
  const prefsFile = () => path.join(app.getPath('userData'), 'update.json');
  const readPrefs = () => {
    try {
      return { auto: true, ...JSON.parse(readFileSync(prefsFile(), 'utf8')) };
    } catch {
      return { auto: true };
    }
  };
  let prefs = readPrefs();
  const savePrefs = () => {
    try {
      writeFileSync(prefsFile(), JSON.stringify(prefs));
    } catch {
      /* A read-only profile still plays; the choice is not remembered. */
    }
  };

  /** The configured source; a manifest that says it `moved` replaces it (kept in prefs). */
  function sourceConfig() {
    const env = process.env.APOLLO_UPDATE_SOURCE;
    if (env)
      return env.trim().startsWith('{') ? JSON.parse(env) : { kind: 'manifest', url: env.trim() };
    if (prefs.movedTo) return { kind: 'manifest', url: prefs.movedTo };
    return JSON.parse(readFileSync(path.join(here, 'update-config.json'), 'utf8')).source;
  }
  async function fetchJson(url) {
    const response = await net.fetch(url, {
      headers: {
        Accept: 'application/vnd.github+json, application/json',
        'User-Agent': `Apollo/${app.getVersion()}`,
      },
      cache: 'no-store',
    });
    if (response.status === 404) return undefined;
    if (!response.ok) throw new Error(`업데이트 서버 응답 ${response.status}`);
    return response.json();
  }

  const method = installMethod({
    platform: process.platform,
    packaged: app.isPackaged || process.env.APOLLO_UPDATE_TEST === '1',
    portableFile: process.env.PORTABLE_EXECUTABLE_FILE,
    appImage: process.env.APPIMAGE,
  });

  /** What the pages see. */
  let state = { phase: 'idle', current: app.getVersion(), method, auto: prefs.auto };
  let latest;
  let downloaded;
  let busy = false;
  const set = (change) => {
    state = { ...state, ...change, current: app.getVersion(), method, auto: prefs.auto };
    for (const w of BrowserWindow.getAllWindows())
      if (!w.isDestroyed()) w.webContents.send('apollo-update:state', state);
  };

  async function check({ quiet = false } = {}) {
    if (busy || ['downloading', 'ready', 'installing'].includes(state.phase)) return state;
    busy = true;
    if (!quiet) set({ phase: 'checking', error: undefined });
    try {
      let found;
      for (let hops = 0; hops < 3; hops++) {
        found = await createSource(sourceConfig(), fetchJson).latest();
        // The old host points to a new one: remember it and ask there.
        if (found?.moved && !process.env.APOLLO_UPDATE_SOURCE) {
          prefs.movedTo = found.moved;
          savePrefs();
          if (!found.version) continue;
        }
        break;
      }
      prefs.lastCheck = Date.now();
      savePrefs();
      if (!found?.version || compareVersions(found.version, app.getVersion()) <= 0) {
        latest = undefined;
        set({ phase: 'current', available: undefined, error: undefined });
      } else {
        latest = found;
        const asset = found.assets.find((a) => a.kind === METHOD_ASSET[method]);
        set({
          phase: 'available',
          error: undefined,
          available: {
            version: found.version,
            notes: found.notes,
            date: found.date,
            page: found.page,
            // This copy can update itself only with a file it can verify.
            canInstall: !!asset && !!asset.sha256,
            size: asset?.size,
            skipped: prefs.skipped === found.version,
          },
        });
      }
    } catch (error) {
      // An automatic check that fails (offline, rate limit) stays silent.
      set(
        quiet
          ? { phase: state.phase === 'checking' ? 'idle' : state.phase }
          : {
              phase: 'error',
              error: String(error?.message ?? error),
            },
      );
    } finally {
      busy = false;
    }
    return state;
  }

  /** Streams the file to disk, hashing as it goes; a wrong hash deletes it. */
  async function download(asset, file) {
    await mkdir(path.dirname(file), { recursive: true });
    const partial = file + '.part';
    const response = await net.fetch(asset.url, {
      headers: { 'User-Agent': `Apollo/${app.getVersion()}` },
    });
    if (!response.ok || !response.body) throw new Error(`내려받기 실패 (${response.status})`);
    const total = Number(response.headers.get('content-length')) || asset.size || 0;
    const hash = createHash('sha256');
    const out = createWriteStream(partial);
    let got = 0,
      shown = 0;
    try {
      for await (const chunk of response.body) {
        hash.update(chunk);
        got += chunk.length;
        if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
        if (total && got - shown > total / 100) {
          shown = got;
          set({ phase: 'downloading', progress: got / total });
        }
      }
      await new Promise((resolve, reject) => out.end((e) => (e ? reject(e) : resolve())));
    } catch (error) {
      out.destroy();
      await rm(partial, { force: true });
      throw error;
    }
    if (hash.digest('hex') !== asset.sha256) {
      await rm(partial, { force: true });
      throw new Error('내려받은 파일이 손상되었습니다. 다시 시도하세요.');
    }
    await rm(file, { force: true });
    await rename(partial, file);
    return file;
  }

  /** Where the new file goes: next to the running one for portable copies. */
  function target(asset) {
    if (method === 'portable')
      return path.join(path.dirname(process.env.PORTABLE_EXECUTABLE_FILE), asset.name);
    if (method === 'appimage') return path.join(path.dirname(process.env.APPIMAGE), asset.name);
    if (method === 'dmg') return path.join(app.getPath('downloads'), asset.name);
    return path.join(app.getPath('temp'), 'apollo-update', asset.name);
  }

  async function fetchUpdate() {
    if (!latest || state.phase === 'downloading') return state;
    const asset = latest.assets.find((a) => a.kind === METHOD_ASSET[method]);
    if (!asset?.sha256) {
      if (latest.page) void shell.openExternal(latest.page);
      return state;
    }
    set({ phase: 'downloading', progress: 0, error: undefined });
    try {
      let file;
      try {
        file = await download(asset, target(asset));
      } catch (error) {
        // A portable copy in a read-only folder: put the new one in Downloads instead.
        if (method !== 'portable' && method !== 'appimage') throw error;
        file = await download(asset, path.join(app.getPath('downloads'), asset.name));
      }
      downloaded = file;
      set({ phase: 'ready', progress: 1 });
    } catch (error) {
      set({ phase: 'error', error: String(error?.message ?? error) });
    }
    return state;
  }

  async function install() {
    if (state.phase !== 'ready' || !downloaded) return state;
    set({ phase: 'installing' });
    const detached = (file, args) => spawn(file, args, { detached: true, stdio: 'ignore' }).unref();
    try {
      if (method === 'nsis') {
        // The same switches electron-builder's own updater uses: silent, then start the app.
        detached(downloaded, ['--updated', '/S', '--force-run']);
        setTimeout(() => app.quit(), 300);
      } else if (method === 'portable') {
        detached(downloaded, [`--replaced=${process.env.PORTABLE_EXECUTABLE_FILE}`]);
        setTimeout(() => app.quit(), 300);
      } else if (method === 'appimage') {
        await chmod(downloaded, 0o755);
        detached(downloaded, [`--replaced=${process.env.APPIMAGE}`]);
        setTimeout(() => app.quit(), 300);
      } else if (method === 'dmg') {
        await shell.openPath(downloaded);
        set({ phase: 'manual' });
      }
    } catch (error) {
      set({ phase: 'error', error: String(error?.message ?? error) });
    }
    return state;
  }

  /** A new portable copy removes the one it replaced (only a file that looks like ours). */
  function removeReplaced() {
    const arg = process.argv.find((a) => a.startsWith('--replaced='));
    if (!arg) return;
    const old = arg.slice('--replaced='.length);
    const self = process.env.PORTABLE_EXECUTABLE_FILE ?? process.env.APPIMAGE ?? '';
    const ours = /^Apollo-(Portable-.+\.exe|.+-linux\.AppImage)$/i.test(path.basename(old));
    if (
      !ours ||
      path.resolve(old) === path.resolve(self) ||
      path.dirname(old) !== path.dirname(self)
    )
      return;
    // The old copy may still be closing.
    let tries = 0;
    const attempt = () =>
      unlink(old).catch(() => {
        if (++tries < 10) setTimeout(attempt, 2000);
      });
    setTimeout(attempt, 2000);
  }

  ipcMain.handle('apollo-update:state', () => state);
  ipcMain.handle('apollo-update:check', () => check());
  ipcMain.handle('apollo-update:download', () => fetchUpdate());
  ipcMain.handle('apollo-update:install', () => install());
  ipcMain.handle('apollo-update:page', () => {
    if (latest?.page) void shell.openExternal(latest.page);
  });
  ipcMain.handle('apollo-update:skip', (_e, version) => {
    prefs.skipped = typeof version === 'string' ? version : undefined;
    savePrefs();
    if (state.available) set({ available: { ...state.available, skipped: true } });
    return state;
  });
  ipcMain.handle('apollo-update:auto', (_e, on) => {
    prefs.auto = !!on;
    savePrefs();
    set({});
    return state;
  });

  return {
    start() {
      removeReplaced();
      if (method === 'none' && process.env.APOLLO_UPDATE_TEST !== '1') return;
      const tick = () => {
        if (prefs.auto) void check({ quiet: true });
      };
      setTimeout(tick, FIRST_CHECK_DELAY);
      setInterval(tick, CHECK_EVERY).unref?.();
    },
  };
}
