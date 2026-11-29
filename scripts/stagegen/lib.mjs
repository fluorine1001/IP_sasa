// Stage authoring helpers (dev tool): clone a template mission, change its world, solve its
// reference plan by search, and check it the way the campaign is checked (random plans
// rarely win, the human model recovers from early errors). Drafts go to a folder first.
import { createServer } from 'vite';
import { readFile, writeFile, readdir, mkdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';

export const server = await createServer({
  configFile: false,
  logLevel: 'error',
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  appType: 'custom',
});
const { parseStage } = await server.ssrLoadModule('/src/stages/validation.ts');
const { execute } = await server.ssrLoadModule('/src/world/engine.ts');
const { auditStage } = await server.ssrLoadModule('/src/editor/audit.ts');
const { recovery } = await server.ssrLoadModule('/src/stages/recovery.ts');
export { parseStage, execute };

export async function template(order) {
  for (const f of await readdir('data/stages')) {
    const s = JSON.parse(await readFile('data/stages/' + f, 'utf8'));
    if (s.order === order && s.track !== 'tutorial') return structuredClone(s);
  }
  throw new Error('no template ' + order);
}

/** A copy with its own stage id (bodies/goals keep theirs: they are local to a stage). */
export function fresh(raw, fields) {
  const s = structuredClone(raw);
  s.id = randomUUID();
  Object.assign(s, fields);
  return s;
}

export const won = (raw, plan) =>
  execute(parseStage(structuredClone(raw)), plan, true).status === 'won';

/** Grid search: every combination of the knob values; returns the winning plans. */
export function grid(raw, make, axes) {
  const s = parseStage(structuredClone(raw));
  const keys = Object.keys(axes);
  const out = [];
  const walk = (i, at) => {
    if (i === keys.length) {
      const plan = make(at);
      if (execute(s, plan, true).status === 'won') out.push({ at: { ...at }, plan });
      return;
    }
    for (const v of axes[keys[i]]) walk(i + 1, { ...at, [keys[i]]: v });
  };
  walk(0, {});
  return out;
}

/** The winner farthest from the edge of the winning set (most room for error), by grid index. */
export function central(wins, axes) {
  const keys = Object.keys(axes);
  const idx = (w) => keys.map((k) => axes[k].indexOf(w.at[k]));
  const set = new Set(wins.map((w) => idx(w).join(',')));
  let best,
    room = -1;
  for (const w of wins) {
    const i = idx(w);
    let r = 0;
    for (;;) {
      r++;
      let ok = true;
      for (let d = 0; d < keys.length && ok; d++)
        for (const s of [-r, r]) {
          const j = [...i];
          j[d] += s;
          if (!set.has(j.join(','))) ok = false;
        }
      if (!ok) break;
    }
    if (r > room) ((room = r), (best = w));
  }
  return { ...best, room };
}

export function randomCheck(raw) {
  let last;
  for (const r of auditStage(parseStage(structuredClone(raw)))) last = r;
  return {
    randomWins: last.randomWins,
    checked: last.checked,
    simpleWins: last.simpleWins?.length ?? 0,
  };
}

export function humanCheck(raw) {
  const s = parseStage(structuredClone(raw));
  const r = recovery(s, s.referencePlans[0], { human: true, early: true });
  const broken = r.cases.filter((c) => !c.stillWon);
  const back = broken
    .filter((c) => c.humanFlights !== undefined)
    .map((c) => c.humanFlights)
    .sort((a, b) => a - b);
  const median = back.length ? back[Math.floor(back.length / 2)] : undefined;
  const pass =
    !broken.length || (back.length * 2 > broken.length && median !== undefined && median <= 5);
  return { referenceWon: r.referenceWon, broken: broken.length, back: back.length, median, pass };
}

export async function saveDraft(raw, dir = '/tmp/drafts') {
  await mkdir(dir, { recursive: true });
  const f = `${dir}/${raw.id}.json`;
  await writeFile(f, JSON.stringify(raw, null, 2) + '\n');
  return f;
}
