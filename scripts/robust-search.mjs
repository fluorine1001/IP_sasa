// Author tool (never shipped): find the most forgiving winning plan of a given shape.
// The spec is a plan whose numbers may be "$knob" strings, with a range per knob. Random
// candidates are flown; winners are scored by how often they still win after every human
// control is moved −1/0/+1 human step (the human-precision measure), and the best one is
// reported (and with --write stored as the mission's first reference plan + its release).
// Usage: node scripts/robust-search.mjs --spec=path.json [--samples=300] [--top=12] [--write]
// spec: { "id": "<stage id>", "plan": {…}, "knobs": { "name": [lo, hi, step] }, "patch"?: {…} }
//   "patch" (optional) is merged into the stage before flying (a mission change under test;
//   written to the stage too with --write).
import { createServer } from 'vite';
import { readFile, writeFile } from 'node:fs/promises';

const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1] ?? d;
const spec = JSON.parse(await readFile(arg('spec'), 'utf8'));
const SAMPLES = Number(arg('samples', 300)),
  TOP = Number(arg('top', 12)),
  N = Number(arg('n', 24));
const server = await createServer({
  configFile: false,
  logLevel: 'error',
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  appType: 'custom',
});
const { parseStage } = await server.ssrLoadModule('/src/stages/validation.ts');
const { execute } = await server.ssrLoadModule('/src/world/engine.ts');
const { laterKnobs, earlyAsKnobs } = await server.ssrLoadModule('/src/stages/recovery.ts');
const file = `data/stages/${spec.id}.json`;
const raw = JSON.parse(await readFile(file, 'utf8'));
const merge = (a, b) => {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return b;
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) out[k] = merge(a?.[k], v);
  return out;
};
const patched = spec.patch ? merge(raw, spec.patch) : raw;
const stage = parseStage(structuredClone(patched));
const fill = (node, v) => {
  if (typeof node === 'string' && node.startsWith('$')) {
    // "$a", "$a*k", or a sum "$a+$b" (a cut placed a chosen gap after its ignition).
    return node.split('+').reduce((sum, term) => {
      const [name, k] = term.replace(/^\$/, '').split('*');
      return sum + v[name] * (k ? Number(k) : 1);
    }, 0);
  }
  if (Array.isArray(node)) return node.map((x) => fill(x, v));
  if (node && typeof node === 'object')
    return Object.fromEntries(Object.entries(node).map(([k, x]) => [k, fill(x, v)]));
  return node;
};
const won = (p) => {
  try {
    return execute(stage, p).status === 'won';
  } catch {
    return false;
  }
};
let seed = 99;
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const names = Object.keys(spec.knobs);
const draw = () =>
  Object.fromEntries(
    names.map((n) => {
      const [lo, hi, step] = spec.knobs[n];
      const v = lo + rnd() * (hi - lo);
      return [n, step ? Math.round(v / step) * step : v];
    }),
  );
const robustness = (plan) => {
  const knobs = [...earlyAsKnobs(stage, plan), ...laterKnobs(plan)];
  let w = 0;
  const save = seed;
  seed = 7;
  for (let k = 0; k < N; k++) {
    const p = structuredClone(plan);
    for (const kn of knobs)
      kn.set(p, Math.min(kn.max, Math.max(kn.min, kn.value + Math.round(rnd() * 2 - 1) * kn.step)));
    if (won(p)) w++;
  }
  seed = save;
  return w / N;
};
const winners = [];
for (let i = 0; i < SAMPLES; i++) {
  const v = draw();
  const plan = fill(spec.plan, v);
  if (won(plan)) winners.push({ v, plan });
}
console.log(`${stage.title}: ${winners.length}/${SAMPLES} 성공`);
if (!winners.length) process.exit(2);
// Score the winners nearest the middle of the winning cloud first (cheap pre-filter).
const mid = Object.fromEntries(
  names.map((n) => [n, winners.reduce((s, w) => s + w.v[n], 0) / winners.length]),
);
const span = Object.fromEntries(names.map((n) => [n, spec.knobs[n][1] - spec.knobs[n][0] || 1]));
const dist = (w) => Math.hypot(...names.map((n) => (w.v[n] - mid[n]) / span[n]));
const scored = winners
  .sort((a, b) => dist(a) - dist(b))
  .slice(0, TOP)
  .map((w) => ({ ...w, score: robustness(w.plan) }))
  .sort((a, b) => b.score - a.score);
for (const w of scored.slice(0, 5))
  console.log(
    `  ${Math.round(w.score * 100)}%  ` + names.map((n) => `${n}=${+w.v[n].toFixed(4)}`).join(' '),
  );
const best = scored[0];
console.log('중심:', names.map((n) => `${n}=${+mid[n].toFixed(4)}`).join(' '));
if (process.argv.includes('--write')) {
  const out = { ...patched, referencePlans: [best.plan, ...raw.referencePlans.slice(1)] };
  await writeFile(file, JSON.stringify(out, null, 2) + '\n');
  try {
    const rel = JSON.parse(await readFile(`data/releases/${spec.id}.json`, 'utf8'));
    if (rel !== null)
      await writeFile(
        `data/releases/${spec.id}.json`,
        JSON.stringify({ ...out, referencePlans: [] }, null, 2) + '\n',
      );
  } catch {}
  console.log('기록:', file);
}
await server.close();
