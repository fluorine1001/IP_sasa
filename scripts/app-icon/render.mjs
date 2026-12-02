// Draws scripts/app-icon/draw.ts in Chromium and writes desktop/icon.png (1024) and
// desktop/icon.ico (16–256, PNG entries). Run: node scripts/app-icon/render.mjs
// (set PW_CHROMIUM to use a specific Chromium build).
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const server = await createServer({
  root,
  configFile: false,
  logLevel: 'error',
  server: { host: '127.0.0.1', port: 0 },
});
await server.listen();
const url = server.resolvedUrls.local[0] + 'scripts/app-icon/index.html';
const browser = await chromium.launch(
  process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {},
);
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => {
    throw e;
  });
  await page.goto(url);
  await page.waitForFunction(() => document.title === 'ready');
  const sizes = [1024, 256, 128, 64, 48, 32, 24, 16];
  const pngs = (await page.evaluate((s) => window.iconSizes(s), sizes)).map((b) =>
    Buffer.from(b, 'base64'),
  );
  await writeFile(path.join(root, 'desktop/icon.png'), pngs[0]);
  // ICO: header, one 16-byte entry per size, then the PNG data.
  const entries = sizes.slice(1).map((size, i) => ({ size, data: pngs[i + 1] }));
  const header = Buffer.alloc(6 + 16 * entries.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(entries.length, 4);
  let offset = header.length;
  entries.forEach(({ size, data }, i) => {
    const at = 6 + 16 * i;
    header.writeUInt8(size >= 256 ? 0 : size, at);
    header.writeUInt8(size >= 256 ? 0 : size, at + 1);
    header.writeUInt16LE(1, at + 4);
    header.writeUInt16LE(32, at + 6);
    header.writeUInt32LE(data.length, at + 8);
    header.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });
  await writeFile(
    path.join(root, 'desktop/icon.ico'),
    Buffer.concat([header, ...entries.map((e) => e.data)]),
  );
  console.log('desktop/icon.png, desktop/icon.ico');
} finally {
  await browser.close();
  await server.close();
}
