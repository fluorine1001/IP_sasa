// What each campaign mission shows the player for the first time (src/stages/curriculum.ts).
// Usage: node scripts/concept-budget.mjs
import { createServer } from 'vite';
import { readdir, readFile } from 'node:fs/promises';
const server = await createServer({
  configFile: false,
  logLevel: 'error',
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  appType: 'custom',
});
const { parseStage } = await server.ssrLoadModule('/src/stages/validation.ts');
const { defaultChapters } = await server.ssrLoadModule('/src/stages/chapters.ts');
const { curriculum } = await server.ssrLoadModule('/src/stages/curriculum.ts');
const stages = {};
for (const f of await readdir('data/stages'))
  if (f.endsWith('.json')) {
    const s = parseStage(JSON.parse(await readFile('data/stages/' + f, 'utf8')));
    stages[s.id] = s;
  }
const order = defaultChapters.flatMap((c) => c.stages.map((id) => ({ c, s: stages[id] })));
let n = 0;
for (const { stage, fresh } of curriculum(order.map((o) => o.s))) {
  const c = order[n++].c;
  const controls = fresh.filter((u) => u.kind === 'control').length;
  console.log(
    `${String(n).padStart(2)} ${c.order}장 ${stage.title} · 조작 ${controls} · 전체 ${fresh.length}: ${fresh.map((u) => u.label).join(', ')}`,
  );
}
await server.close();
