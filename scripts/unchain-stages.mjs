// One-off migration (2026-11-18, docs/common-system-plan.md §9): turn links between
// reservations in data/stages reference plans into placed times taken from the flight.
// node scripts/unchain-stages.mjs [--write]
import { createServer } from 'vite';
import { readdir, readFile, writeFile } from 'node:fs/promises';
const server = await createServer({
  configFile: false,
  logLevel: 'error',
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  appType: 'custom',
});
const { parseStage } = await server.ssrLoadModule('/src/stages/validation.ts');
const { unchainPlan, hasLinks } = await server.ssrLoadModule('/src/stages/unchain.ts');
const { execute } = await server.ssrLoadModule('/src/world/engine.ts');
const write = process.argv.includes('--write');
for (const file of (await readdir('data/stages')).sort()) {
  const raw = JSON.parse(await readFile('data/stages/' + file, 'utf8'));
  const s = parseStage(raw);
  let changed = false;
  const res = [];
  (raw.referencePlans ?? []).forEach((rp, i) => {
    const plan = s.referencePlans[i];
    if (!hasLinks(plan)) return;
    const before = execute(s, plan).status;
    const u = unchainPlan(s, plan);
    const after = execute(s, u).status;
    res.push(`${i}:${before}->${after}`);
    if (after === 'won' || before !== 'won') {
      raw.referencePlans[i] = u;
      changed = true;
    }
  });
  if (res.length) console.log(s.order ?? '-', s.track ?? '', s.title, res.join(' '));
  if (write && changed) await writeFile('data/stages/' + file, JSON.stringify(raw, null, 2) + '\n');
}
await server.close();
