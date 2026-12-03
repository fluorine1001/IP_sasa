// How much human-sized error each campaign mission forgives (author audit, never shown to
// players). Per mission:
//   한 칸   — every control moved by −1, 0 or +1 human step at random: share that still wins
//   ±3칸    — the same with up to three steps
//   폭      — for each control alone, how many human steps wide its winning range is
//   찍기    — every control drawn over a wide range: share that wins (nothing to learn if high)
// Human steps are the ones in src/stages/recovery.ts (0.1 s, 1 % of a range, 2°, 0.01 u/s …).
// Usage: node scripts/human-precision.mjs [--only=id8,…] [--n=60] [--json] [--check]
//   --check exits 1 when a mission misses the bar in docs (one-step ≥ 70 %, every window ≥ 3;
//   a cold-gas launch, aimed with the calculator, is exempt from the window; orbit-height
//   cut-offs, read off the calculator, count in its 0.01 steps).
import { createServer } from 'vite';
import { readdir, readFile, writeFile } from 'node:fs/promises';

const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1] ?? d;
const only = arg('only', '').split(',').filter(Boolean);
const N = Number(arg('n', 60));
const server = await createServer({
  configFile: false,
  logLevel: 'error',
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  appType: 'custom',
});
const { parseStage } = await server.ssrLoadModule('/src/stages/validation.ts');
const { execute } = await server.ssrLoadModule('/src/world/engine.ts');
const { defaultChapters } = await server.ssrLoadModule('/src/stages/chapters.ts');
const { laterKnobs, earlyAsKnobs } = await server.ssrLoadModule('/src/stages/recovery.ts');

const stages = {};
for (const f of await readdir('data/stages'))
  if (f.endsWith('.json')) {
    const s = parseStage(JSON.parse(await readFile('data/stages/' + f, 'utf8')));
    stages[s.id] = s;
  }
let seed = 1;
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const won = (s, p) => {
  try {
    return execute(s, p).status === 'won';
  } catch {
    return false;
  }
};
const clamp = (k, v) => Math.min(k.max, Math.max(k.min, v));
const ONE_STEP = 0.7,
  WINDOW = 3,
  CAP = 12;
const report = [];
let failed = 0;
let index = 0;
for (const chapter of defaultChapters)
  for (const id of chapter.stages) {
    index++;
    const s = stages[id];
    if (!s || (only.length && !only.some((o) => id.startsWith(o)))) continue;
    const ref = s.referencePlans[0];
    seed = [...id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 2147483647, 7);
    // An orbit-height cut-off is a number the map calculator shows for the planned burn, so
    // a player types it to the calculator's 0.01 rather than guessing in 0.05 steps.
    // A cold-gas launch the same way: the calculator draws the orbit it makes exactly.
    const knobs = [...earlyAsKnobs(s, ref), ...laterKnobs(ref)].map((k) =>
      k.fine &&
      (k.key.endsWith('.orbit') ||
        (!s.rocket && (k.key === 'launch.power' || k.key === 'launch.angle')))
        ? { ...k, step: k.fine }
        : k,
    );
    const jitter = (steps) => {
      let w = 0;
      for (let k = 0; k < N; k++) {
        const p = structuredClone(ref);
        for (const kn of knobs)
          kn.set(p, clamp(kn, kn.value + Math.round((rnd() * 2 - 1) * steps) * kn.step));
        if (won(s, p)) w++;
      }
      return w / N;
    };
    const one = jitter(1),
      three = jitter(3);
    // Each control alone: walk out in quarter steps until it stops winning (capped).
    const windows = knobs.map((kn) => {
      const q = kn.step / 4;
      const at = (d) => {
        const p = structuredClone(ref);
        kn.set(p, clamp(kn, kn.value + d * q));
        return won(s, p);
      };
      let lo = 0,
        hi = 0;
      while (lo > -CAP * 4 && at(lo - 1)) lo--;
      while (hi < CAP * 4 && at(hi + 1)) hi++;
      return { key: kn.key, steps: (hi - lo) / 4, capped: lo <= -CAP * 4 || hi >= CAP * 4 };
    });
    let wide = 0;
    for (let k = 0; k < N; k++) {
      const p = structuredClone(ref);
      for (const kn of knobs) {
        const span = /angle|window|rotate|phase/.test(kn.key)
          ? 90
          : Math.max(kn.step * 15, Math.abs(kn.value) * 0.5);
        kn.set(p, clamp(kn, kn.value + (rnd() * 2 - 1) * span));
      }
      if (won(s, p)) wide++;
    }
    // A cold-gas launch is aimed with the orbit calculator, which shows the orbit it makes
    // exactly (docs/play-plan.md §2): its strength and direction are set, not guessed.
    const aimed = (key) => !s.rocket && (key === 'launch.power' || key === 'launch.angle');
    const narrow = windows.filter((w) => w.steps < WINDOW && !aimed(w.key));
    const ok = one >= ONE_STEP && narrow.length === 0;
    if (!ok) failed++;
    const time = execute(s, ref).time;
    report.push({
      id,
      title: s.title,
      chapter: chapter.order,
      oneStep: +one.toFixed(2),
      threeSteps: +three.toFixed(2),
      wide: +(wide / N).toFixed(2),
      flight: +time.toFixed(1),
      windows,
      ok,
    });
    console.log(
      `${String(index).padStart(2)} ${ok ? '✓' : '✗'} ${s.title} · 한 칸 ${Math.round(one * 100)}% · ±3칸 ${Math.round(three * 100)}% · 찍기 ${Math.round((100 * wide) / N)}% · 비행 ${time.toFixed(0)}초` +
        (narrow.length
          ? ` · 좁은 손잡이 ${narrow.map((w) => `${w.key} ${w.steps}칸`).join(', ')}`
          : ''),
    );
  }
if (process.argv.includes('--json'))
  await writeFile('data/precision-report.json', JSON.stringify(report, null, 2) + '\n');
await server.close();
if (process.argv.includes('--check') && failed) {
  console.error(`${failed}개 임무가 기준(한 칸 ≥ 70%, 손잡이 폭 ≥ ${WINDOW}칸)에 못 미칩니다.`);
  process.exit(1);
}
