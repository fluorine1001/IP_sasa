// Stage quality audit for authors: empty/launch-only plans, removable reservations, one-step
// and three-step human error around the reference, and wide guesses. Not part of verify.
// Usage: node scripts/stage-quality-audit.mjs [--only=id8,...] [--n=50]
import { createServer } from 'vite';
import { readdir, readFile } from 'node:fs/promises';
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
const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1] ?? d;
const dir = arg('dir', 'data/stages');
const only = arg('only', '')?.split(',').filter(Boolean);
const N = Number(arg('n', 60));
const order = defaultChapters.flatMap((c) => c.stages);
const stages = {};
for (const f of await readdir(dir))
  if (f.endsWith('.json')) {
    const s = parseStage(JSON.parse(await readFile(dir + '/' + f, 'utf8')));
    stages[s.id] = s;
  }
let seed = 12345;
const reseed = (id) => {
  seed = [...id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 2147483647, 7);
};
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const { defaultPlan } = await server.ssrLoadModule('/src/stages/default-plan.ts').catch(() => ({}));
const def = (stage) =>
  defaultPlan
    ? defaultPlan(stage)
    : {
        launch: {
          x:
            Math.cos((stage.launchAngle ?? 0) + (stage.rocket ? 0 : Math.PI / 2)) *
            stage.rules.launchLimit *
            (stage.rocket ? 1 : 0.75),
          y:
            Math.sin((stage.launchAngle ?? 0) + (stage.rocket ? 0 : Math.PI / 2)) *
            stage.rules.launchLimit *
            (stage.rocket ? 1 : 0.75),
        },
        impulses: [],
        deployments: [],
      };
const clone = (p) => structuredClone(p);
const won = (s, p) => {
  try {
    return execute(s, p).status === 'won';
  } catch {
    return false;
  }
};
let idx = 0;
for (const id of order) {
  idx++;
  const s = stages[id];
  if (!s || (only.length && !only.some((o) => id.startsWith(o)))) continue;
  reseed(id);
  const ref = s.referencePlans[0];
  const out = [];
  const t0 = performance.now();
  // 1. Nothing / trivial
  out.push(`기본 계획: ${won(s, def(s)) ? '★통과' : '실패'}`);
  // launch-only sweep
  let sweepWins = 0,
    sweepN = 0;
  const base = def(s);
  const L = s.rules.launchLimit;
  if (L > 0) {
    const a0 = Math.atan2(base.launch.y, base.launch.x);
    for (let pw = 0.1; pw <= 1.0001; pw += 0.1)
      for (let da = -60; da <= 60; da += s.rocket ? 30 : 15) {
        const a = a0 + (da * Math.PI) / 180;
        sweepN++;
        if (won(s, { ...base, launch: { x: Math.cos(a) * L * pw, y: Math.sin(a) * L * pw } }))
          sweepWins++;
      }
    if (s.rocket)
      for (let dv = 0.1; dv <= 3; dv += 0.1) {
        sweepN++;
        if (won(s, { ...base, launchDv: dv })) sweepWins++;
      }
  }
  out.push(`발사만 바꾼 계획: ${sweepWins}/${sweepN}${sweepWins ? ' ★' : ''}`);
  if (!ref) {
    console.log(`#${idx} ${s.title}: 기준 계획 없음`);
    continue;
  }
  const refRun = execute(s, ref);
  out.push(`기준 계획: ${refRun.status} t=${refRun.time.toFixed(1)}/${s.rules.maxTime}`);
  // 2. Drop each reservation
  const drops = [];
  (ref.engineCommands ?? []).forEach((c, i) => {
    const p = clone(ref);
    p.engineCommands.splice(i, 1);
    if (won(s, p))
      drops.push(
        'cmd:' +
          (c.throttle === 0
            ? 'stop'
            : c.separate
              ? 'sep'
              : c.throttle
                ? 'ignite'
                : c.rotate !== undefined || c.heading || c.direction
                  ? 'turn'
                  : 'other') +
          '@' +
          (c.time ?? '').toString(),
      );
  });
  ref.impulses.forEach((m, i) => {
    const p = clone(ref);
    p.impulses.splice(i, 1);
    if (won(s, p)) drops.push('push:' + m.id);
  });
  (ref.deployments ?? []).forEach((m, i) => {
    const p = clone(ref);
    p.deployments.splice(i, 1);
    if (won(s, p)) drops.push('deploy:' + i);
  });
  if (ref.launchDv !== undefined) {
    const p = clone(ref);
    delete p.launchDv;
    if (won(s, p)) drops.push('launchDv');
  }
  out.push(`빼도 통과하는 예약: ${drops.length ? '★ ' + drops.join(', ') : '없음'}`);
  // 3. Human jitter around the reference (each knob ±0..3 steps)
  const knobs = [...earlyAsKnobs(s, ref), ...laterKnobs(ref)];
  const reasons = {};
  let w = 0;
  const goalMiss = {};
  for (let k = 0; k < N; k++) {
    const p = clone(ref);
    for (const kn of knobs) {
      const v = kn.value + Math.round((rnd() * 2 - 1) * 3) * kn.step;
      kn.set(p, Math.min(kn.max, Math.max(kn.min, v)));
    }
    let r;
    try {
      r = execute(s, p);
    } catch (e) {
      reasons['오류'] = (reasons['오류'] ?? 0) + 1;
      continue;
    }
    if (r.status === 'won') {
      w++;
      continue;
    }
    let key = r.reason.replace(/[0-9.]+/g, '#').slice(0, 40);
    if (/시간/.test(r.reason)) {
      const long = structuredClone(s);
      long.rules.maxTime *= 3;
      if (long.rules.timelineDuration) long.rules.timelineDuration *= 3;
      long.audit = { ...long.audit, timeLimit: (s.audit.timeLimit ?? s.rules.maxTime) * 3 };
      long.goals = long.goals.map((g) => ({
        ...g,
        endTime: g.endTime >= s.rules.maxTime - 1e-6 ? long.rules.maxTime : g.endTime,
      }));
      try {
        if (execute(long, p).status === 'won') key = '★시간만 모자람';
      } catch {}
    }
    reasons[key] = (reasons[key] ?? 0) + 1;
    for (const g of s.goals)
      if (!r.goals[g.id]?.complete) goalMiss[g.title] = (goalMiss[g.title] ?? 0) + 1;
  }
  out.push(
    `사람 오차(±3칸) ${N}회: 성공 ${w} · ` +
      Object.entries(reasons)
        .map(([k, v]) => `${k}×${v}`)
        .join(' | '),
  );
  out.push(
    `   미완료 목표: ` +
      Object.entries(goalMiss)
        .map(([k, v]) => `${k}×${v}`)
        .join(' | '),
  );
  // 3b. One human step (slider 1 칸) on every knob
  let w1 = 0;
  for (let k = 0; k < N; k++) {
    const p = clone(ref);
    for (const kn of knobs)
      kn.set(p, Math.min(kn.max, Math.max(kn.min, kn.value + Math.round(rnd() * 2 - 1) * kn.step)));
    if (won(s, p)) w1++;
  }
  out.push(`사람 한 칸 오차 ${N}회: 성공 ${w1} (${Math.round((100 * w1) / N)}%)`);
  // 4. Broad guesses: each knob uniformly over a wide range
  let g = 0;
  const G = N;
  for (let k = 0; k < G; k++) {
    const p = clone(ref);
    for (const kn of knobs) {
      const span = /angle|window/.test(kn.key)
        ? 90
        : /time|delay/.test(kn.key)
          ? Math.max(2, kn.value * 0.5)
          : Math.max(kn.step * 25, Math.abs(kn.value) * 0.5);
      kn.set(p, Math.min(kn.max, Math.max(kn.min, kn.value + (rnd() * 2 - 1) * span)));
    }
    if (won(s, p)) g++;
  }
  out.push(`넓은 찍기 ${G}회: 성공 ${g}${g > G * 0.1 ? ' ★' : ''}`);
  console.log(
    `\n#${idx} ${s.title} [${id.slice(0, 8)}] (${((performance.now() - t0) / 1000).toFixed(0)}s)\n  ` +
      out.join('\n  '),
  );
}
await server.close();
