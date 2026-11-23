// Learnability audit: after a human-sized early error, can ONE control (an early input with
// --early, or a later one), steered only by what the result screen shows, bring the
// mission back? See src/stages/recovery.ts. Acceptance (2026-11-18, user): with --early,
// more than half of the broken cases recover, median flights to recover ≤ 5.
import { createServer } from 'vite';
import { readdir, readFile, writeFile } from 'node:fs/promises';
const server = await createServer({
  configFile: false,
  logLevel: 'error',
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  appType: 'custom',
});
try {
  const { parseStage } = await server.ssrLoadModule('/src/stages/validation.ts');
  const { recovery, flattenPlan, speedCutPlan, orbitCutPlan } =
    await server.ssrLoadModule('/src/stages/recovery.ts');
  const only = process.argv
    .find((s) => s.startsWith('--order='))
    ?.slice(8)
    .split(',')
    .map(Number);
  const out = process.argv.find((s) => s.startsWith('--out='))?.slice(6);
  // --dir=…: audit draft stages from another folder (stage authoring).
  const dir = process.argv.find((s) => s.startsWith('--dir='))?.slice(6) ?? 'data/stages';
  const reports = [];
  const median = (xs) => xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)];
  // Human model v2 per mission: broken cases recovered (every probe paid for), median flights.
  const humanLine = (cases) => {
    const broken = cases.filter((c) => !c.stillWon);
    if (!broken.length) return ' · 사람 모델: 깨짐 없음 [합격]';
    const back = broken.filter((c) => c.humanFlights !== undefined).map((c) => c.humanFlights);
    const m = back.length ? median([...back]) : undefined;
    const pass = back.length * 2 > broken.length && m !== undefined && m <= 5;
    return (
      ` · 사람 모델: 회복 ${back.length}/${broken.length}` +
      (m !== undefined ? ` · 중앙값 ${m}` : '') +
      (pass ? ' [합격]' : ' [미달]')
    );
  };
  for (const file of (await readdir(dir)).filter((f) => f.endsWith('.json')).sort()) {
    const s = parseStage(JSON.parse(await readFile(dir + '/' + file, 'utf8')));
    if (
      s.track === 'tutorial' ||
      s.published === false ||
      !s.referencePlans[0] ||
      (only && !only.includes(s.order))
    )
      continue;
    const t = performance.now();
    const exhaustive = Number(
      process.argv.find((a) => a.startsWith('--exhaustive='))?.slice(13) ?? 0,
    );
    const human = process.argv.includes('--human');
    // --flat: every event/chain link pinned to its reference clock time (event-link measurement).
    const flat = process.argv.find((a) => a.startsWith('--flat'));
    const plan = process.argv.includes('--orbit-cut')
      ? orbitCutPlan(s, s.referencePlans[0])
      : process.argv.includes('--speed-cut')
        ? speedCutPlan(s, s.referencePlans[0])
        : flat
          ? flattenPlan(s, s.referencePlans[0], flat.split('=')[1] ?? 'all')
          : s.referencePlans[0];
    if (!plan) {
      console.log(`${s.order}. ${s.title} · 평탄화 불가(기준 비행에서 실행 안 된 예약)`);
      continue;
    }
    const r = recovery(s, plan, {
      exhaustive,
      early: human || process.argv.includes('--early'),
      human,
    });
    const n = r.cases.length,
      held = r.cases.filter((c) => c.stillWon).length,
      back = r.cases.filter((c) => c.recovered).length,
      flights = r.cases.filter((c) => c.recovered && !c.stillWon).map((c) => c.flights);
    reports.push({ order: s.order, id: s.id, title: s.title, ...r });
    console.log(
      `${s.order}. ${s.title}: ` +
        (r.referenceWon
          ? n
            ? `오차 ${n}건 · 그대로 성공 ${held} · 한 조작으로 회복 ${back - held} · 회복 못 함 ${n - back}` +
              (flights.length
                ? ` · 회복 비행 중앙값 ${flights.sort((a, b) => a - b)[Math.floor(flights.length / 2)]}`
                : '') +
              (exhaustive
                ? ` · 회복 길이 존재 ${r.cases.filter((c) => !c.stillWon && c.exists?.length).length}`
                : '')
            : '초기 조작 없음'
          : '기준 계획 실패') +
        (human ? humanLine(r.cases) : '') +
        ` (${((performance.now() - t) / 1000).toFixed(0)}초)`,
    );
  }
  if (process.argv.includes('--human')) {
    const all = reports.flatMap((r) => r.cases).filter((c) => !c.stillWon);
    const back = all.filter((c) => c.humanFlights !== undefined).map((c) => c.humanFlights);
    console.log(
      `전체 · 사람 모델: 회복 ${back.length}/${all.length} · 중앙값 ${back.length ? median([...back]) : '-'}`,
    );
  }
  if (out) await writeFile(out, JSON.stringify(reports, null, 2) + '\n');
} finally {
  await server.close();
}
