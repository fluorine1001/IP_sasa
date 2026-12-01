// Every lesson: its reference wins, its starting plan does not, and every plan step can
// be met by the reference plan. node scripts/tutorial/verify.mjs
import { createServer } from 'vite';
import { readdirSync, readFileSync } from 'node:fs';
const server = await createServer({
  configFile: false,
  logLevel: 'error',
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  appType: 'custom',
});
const { parseStage } = await server.ssrLoadModule('/src/stages/validation.ts');
const { execute } = await server.ssrLoadModule('/src/world/engine.ts');
const { defaultPlan } = await server.ssrLoadModule('/src/stages/default-plan.ts');
const { planHas } = await server.ssrLoadModule('/src/screens/tutorial/checks.ts');
const { unchainPlan } = await server.ssrLoadModule('/src/stages/unchain.ts');
let bad = 0;
for (const f of readdirSync('data/stages')) {
  const raw = JSON.parse(readFileSync('data/stages/' + f, 'utf8'));
  if (raw.track !== 'tutorial') continue;
  const s = parseStage(raw);
  const start = unchainPlan(s, structuredClone(s.tutorial.startPlan ?? defaultPlan(s)));
  const ref = s.referencePlans[0];
  const r = execute(s, ref),
    d = execute(s, start);
  const missing = s.tutorial.steps
    .filter(
      (st) => st.check && 'plan' in st.check && !st.passing && !planHas(st.check.plan, ref, start),
    )
    .map((st) => st.id);
  const ok = r.status === 'won' && d.status !== 'won' && !missing.length;
  if (!ok) bad++;
  console.log(
    `${ok ? '✓' : '✗'} ${s.tutorial.lesson} ${s.title}: 기준 ${r.status} ${r.time.toFixed(1)}s, 시작 ${d.status}${missing.length ? ' · 기준이 못 채우는 단계 ' + missing.join(',') : ''}`,
  );
}
await server.close();
process.exit(bad ? 1 : 0);
