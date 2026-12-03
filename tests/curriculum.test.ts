import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseStage } from '../src/stages/validation';
import { defaultChapters } from '../src/stages/chapters';
import { curriculum } from '../src/stages/curriculum';

const load = (id: string) => parseStage(JSON.parse(readFileSync(`data/stages/${id}.json`, 'utf8')));

// Plan v2 (2026-12-03): new things come a few at a time, and every chapter brings some.
// Chapters 1–3 open at most two new controls per mission; no mission shows more than three
// new things of any kind.
it('임무마다 처음 보는 것이 적고, 장마다 새것이 있다', () => {
  // The proving ground is not a step of the course.
  const course = defaultChapters.filter((c) => !('free' in c && c.free));
  const order = course.flatMap((c) => c.stages.map((id) => ({ chapter: c, stage: load(id) })));
  const steps = curriculum(order.map((o) => o.stage));
  const perChapter = new Map<number, number>();
  steps.forEach(({ stage, fresh }, i) => {
    const chapter = order[i].chapter.order;
    const controls = fresh.filter((u) => u.kind === 'control').length;
    if (chapter <= 3) expect(controls, stage.title).toBeLessThanOrEqual(2);
    expect(
      fresh.length,
      stage.title + ': ' + fresh.map((u) => u.label).join(', '),
    ).toBeLessThanOrEqual(3);
    perChapter.set(chapter, (perChapter.get(chapter) ?? 0) + fresh.length);
  });
  for (const c of course) expect(perChapter.get(c.order), c.title).toBeGreaterThan(0);
});

it('첫 임무는 발사 칩 하나로만 푼다', () => {
  const first = load(defaultChapters[0].stages[0]);
  const limits = first.rules.commandLimits ?? {};
  expect([limits.ignite, limits.stop, limits.turn]).toEqual([0, 0, 0]);
});
