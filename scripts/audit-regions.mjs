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
  const { planRegion } = await server.ssrLoadModule('/src/stages/region.ts');
  const reports = [];
  const only = process.argv
    .find((s) => s.startsWith('--order='))
    ?.slice(8)
    .split(',')
    .map(Number);
  for (const file of await readdir('data/stages')) {
    const s = parseStage(JSON.parse(await readFile('data/stages/' + file, 'utf8')));
    if (
      s.track === 'tutorial' ||
      s.published === false ||
      !s.referencePlans[0] ||
      (only && !only.includes(s.order))
    )
      continue;
    const r = planRegion(s, s.referencePlans[0], {
      stopWhenPassed: !process.argv.includes('--full'),
      timeMs: process.argv.includes('--full') ? 120000 : 30000,
    });
    reports.push({ order: s.order, id: s.id, ...r });
    console.log(
      s.order,
      r.referenceWon
        ? r.widths.length
          ? r.widths
              .map(
                (w) => w.label + ' ' + (100 * w.share).toFixed(1) + '%' + (w.censored ? '+' : ''),
              )
              .join(' / ')
          : '초기 조작 없음'
        : '기준 계획 실패',
    );
  }
  if (process.argv.includes('--write'))
    await writeFile(
      'data/region-report.json',
      JSON.stringify(
        reports.sort((a, b) => a.order - b.order),
        null,
        2,
      ) + '\n',
    );
  if (reports.some((r) => !r.referenceWon || r.limited || r.widths.some((w) => !w.passed)))
    process.exitCode = 1;
} finally {
  await server.close();
}
