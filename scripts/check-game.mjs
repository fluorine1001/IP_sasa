// Opens the 아폴로 game edition (the player installer's app) and checks: it starts from
// its own files, the title and mission list open, a mission reaches its plan, the
// workshop is not part of it, and saves survive a restart.
// From source after `vite build --config vite.game.config.ts`, or a packaged build with
// --exe <path>. Needs a display: on Linux CI run `xvfb-run -a npm run check:game`.
import { _electron as electron } from 'playwright';
import { createRequire } from 'node:module';
import { mkdtemp, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const exeIndex = process.argv.indexOf('--exe');
const packaged = exeIndex > 0 ? path.resolve(process.argv[exeIndex + 1]) : '';
const executablePath = packaged || createRequire(import.meta.url)('electron');
const profile = await mkdtemp(path.join(tmpdir(), 'apollo-game-check-'));
const args = [
  ...(packaged ? [] : [root]),
  ...(process.platform === 'linux' ? ['--no-sandbox'] : []),
];
const env = { ...process.env, APOLLO_EDITION: 'game', APOLLO_SERVER: 'http://127.0.0.1:9' };
const failures = [];
const check = (ok, label) => {
  console.log((ok ? '✓ ' : '✕ ') + label);
  if (!ok) failures.push(label);
};
async function launch() {
  const app = await electron.launch({
    executablePath,
    args: [...args, '--user-data-dir=' + profile],
    env,
  });
  const page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
  return { app, page };
}

let { app, page } = await launch();
try {
  check(page.url().startsWith('app://apollo/'), 'opens from its own files');
  await page.locator('#start').waitFor({ timeout: 20000 });
  check(true, 'title screen shows');
  await page.locator('#start').click();
  await page.locator('.stage-card').first().waitFor({ timeout: 15000 });
  check((await page.locator('.stage-card').count()) > 0, 'mission list shows the bundled missions');
  await page.locator('.stage-card').first().click();
  await page.locator('#timeline-track').waitFor({ timeout: 15000 });
  check(true, 'a mission opens to its plan');
  const editor = await page.evaluate(async () => (await fetch('/editor.html')).status);
  check(editor === 404, 'the workshop is not part of the game edition');
  const menu = await app.evaluate(({ Menu }) =>
    JSON.stringify(
      Menu.getApplicationMenu()?.items.map((m) => m.submenu?.items.map((i) => i.label)),
    ),
  );
  check(!menu.includes('제작소'), 'no workshop menu');
  await page.evaluate(() => localStorage.setItem('apollo-game-check', 'kept'));
} finally {
  await app.close();
}
({ app, page } = await launch());
try {
  await page.locator('#start').waitFor({ timeout: 20000 });
  check(
    (await page.evaluate(() => localStorage.getItem('apollo-game-check'))) === 'kept',
    'saves survive a restart',
  );
} finally {
  await app.close();
}
// The updater: a newer version from the update source is offered on the title screen,
// downloaded and checked against its SHA-256 (the network is replaced, nothing is
// installed). APPIMAGE makes this copy act like an installed AppImage on every system.
{
  const fakeDir = await mkdtemp(path.join(tmpdir(), 'apollo-update-check-'));
  const appUpdate = await electron.launch({
    executablePath,
    args: [...args, '--user-data-dir=' + profile],
    env: {
      ...env,
      APOLLO_UPDATE_TEST: '1',
      APOLLO_UPDATE_SOURCE: 'https://updates.test/apollo/latest.json',
      APPIMAGE: path.join(fakeDir, 'Apollo-1.0.0-linux.AppImage'),
      PORTABLE_EXECUTABLE_FILE: path.join(fakeDir, 'Apollo-Portable-1.0.0.exe'),
    },
  });
  try {
    const page = await appUpdate.firstWindow();
    await page.locator('#start').waitFor({ timeout: 20000 });
    const body = 'new apollo build';
    const sha256 = createHash('sha256').update(body).digest('hex');
    const file = await appUpdate.evaluate(
      ({ net }, { body, sha256 }) => {
        const names = {
          linux: ['linux-appimage', 'Apollo-99.0.0-linux.AppImage'],
          win32: ['win-portable', 'Apollo-Portable-99.0.0.exe'],
          darwin: ['mac-dmg', 'Apollo-99.0.0-mac.dmg'],
        };
        const [kind, name] = names[process.platform];
        net.fetch = async (url) =>
          String(url).endsWith('latest.json')
            ? Response.json({
                format: 1,
                version: '99.0.0',
                notes: '점검용 새 버전',
                assets: { [kind]: { file: name, size: body.length, sha256 } },
              })
            : new Response(body, { headers: { 'content-length': String(body.length) } });
        return name;
      },
      { body, sha256 },
    );
    const state = await page.evaluate(() => window.apolloUpdate.check());
    check(
      state.phase === 'available' && state.available.version === '99.0.0',
      'updater finds a newer version',
    );
    await page.locator('.update-notice').waitFor({ timeout: 5000 });
    check(
      (await page.locator('.update-notice').textContent()).includes('99.0.0'),
      'title shows the new version',
    );
    await page.locator('.update-notice [data-update="download"]').click();
    await page.waitForFunction(
      async () => (await window.apolloUpdate.state()).phase === 'ready',
      undefined,
      { timeout: 10000 },
    );
    const where =
      process.platform === 'darwin'
        ? await appUpdate.evaluate(({ app }) => app.getPath('downloads'))
        : fakeDir;
    const saved = await readFile(path.join(where, file), 'utf8').catch(() => '');
    check(saved === 'new apollo build', 'the new version is downloaded and verified');
  } finally {
    await appUpdate.close();
  }
}
if (failures.length) {
  console.error(failures.length + ' check(s) failed');
  process.exit(1);
}
console.log('game edition OK');
