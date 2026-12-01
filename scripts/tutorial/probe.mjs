// Tuning harness: node scripts/tutorial/probe.mjs <lessonKey> '<js using stage, execute, plans>'
import { createServer } from 'vite';
const server = await createServer({
  configFile: false,
  logLevel: 'error',
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  appType: 'custom',
});
const { parseStage } = await server.ssrLoadModule('/src/stages/validation.ts');
const { execute } = await server.ssrLoadModule('/src/world/engine.ts');
const { defaultPlan } = await server.ssrLoadModule('/src/stages/default-plan.ts');
globalThis.celestial = await server.ssrLoadModule('/src/world/celestial.ts');
const { lessons } = await import('./build.mjs?' + Date.now());
const spec = lessons.find((l) => l.tutorial.lesson === Number(process.argv[2]));
const s = parseStage(structuredClone(spec));
const fn = new Function(
  's',
  'execute',
  'defaultPlan',
  'return (async()=>{' + (process.argv[3] ?? '') + '})()',
);
await fn(s, execute, defaultPlan);
await server.close();
