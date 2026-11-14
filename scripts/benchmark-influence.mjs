import { createServer } from 'vite';
import fs from 'node:fs';
const server = await createServer({
  configFile: false,
  logLevel: 'error',
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  appType: 'custom',
});
try {
  const { emptyStage, newBody } = await server.ssrLoadModule('/src/stages/factory.ts'),
    { gravity } = await server.ssrLoadModule('/src/world/celestial.ts'),
    { twoBodyPath } = await server.ssrLoadModule('/src/world/aim.ts'),
    { parseStage } = await server.ssrLoadModule('/src/stages/validation.ts');
  const rows = [];
  for (const n of [1, 4, 8, 16, 32]) {
    const s = emptyStage();
    s.bodies = Array.from({ length: n }, (_, i) => ({
      ...newBody(),
      id: String(i),
      mu: 1 / n,
      radius: 0.01,
      position: { x: 3 * Math.cos((i * 6.283) / n), y: 3 * Math.sin((i * 6.283) / n) },
      dynamic: { velocity: { x: 0, y: 0.1 } },
    }));
    const times = [];
    for (let round = 0; round < 10; round++) {
      const t = performance.now();
      for (let i = 0; i < 1000; i++) gravity(s, { x: 2.1, y: 0.3 }, i * 0.01);
      times.push((performance.now() - t) / 1000);
    }
    times.sort((a, b) => a - b);
    rows.push({ bodies: n, gravityUs: times[5] * 1000, p95Us: times[9] * 1000 });
  }
  for (const order of [2, 4, 7]) {
    const file = fs
        .readdirSync('data/stages')
        .find((f) => JSON.parse(fs.readFileSync('data/stages/' + f)).order === order),
      s = parseStage(JSON.parse(fs.readFileSync('data/stages/' + file)));
    const b = s.bodies[0],
      p = {
        position: { x: b.position.x + 1.5, y: b.position.y },
        velocity: { x: 0, y: Math.sqrt(b.mu / 1.5) },
        time: 0,
      };
    const t = performance.now();
    for (let i = 0; i < 20; i++) twoBodyPath(s, p, 120);
    rows.push({ order, pathMs: (performance.now() - t) / 20 });
  }
  const { influenceBoundary } = await server.ssrLoadModule('/src/render/influence-boundary.ts');
  const file = fs
    .readdirSync('data/stages')
    .find((f) => JSON.parse(fs.readFileSync('data/stages/' + f)).order === 7);
  const stage = parseStage(JSON.parse(fs.readFileSync('data/stages/' + file)));
  for (const [width, height] of [
    [1440, 900],
    [1920, 1080],
  ]) {
    let start = performance.now();
    for (let i = 0; i < 50; i++) influenceBoundary(stage, i * 0.1, stage.camera, width, height);
    const rebuildMs = (performance.now() - start) / 50;
    start = performance.now();
    for (let i = 0; i < 1000; i++) influenceBoundary(stage, 4.9, stage.camera, width, height);
    rows.push({
      width,
      height,
      boundaryRebuildMs: rebuildMs,
      boundaryCachedMs: (performance.now() - start) / 1000,
    });
  }
  console.log(JSON.stringify(rows, null, 2));
  fs.writeFileSync('data/performance-report.json', JSON.stringify(rows, null, 2) + '\n');
} finally {
  await server.close();
}
