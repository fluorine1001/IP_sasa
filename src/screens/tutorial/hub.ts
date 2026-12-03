import {
  backdrop,
  controls,
  escape,
  prepare,
  readSaved,
  writeSaved,
  type App,
  type Screen,
} from '../../app/core.ts';
import { backKey } from '../../ui/console-sheet';
import type { Stage } from '../../app/core.ts';
import './hub.css';

const PROGRESS_KEY = 'orbit-tutorial-completed-v1';

/** Lessons in teaching order: each builds on the controls of the ones before. */
export function lessonOrder(stages: Stage[]) {
  return [...stages].sort(
    (a, b) => (a.tutorial?.lesson ?? a.order) - (b.tutorial?.lesson ?? b.order),
  );
}

/** The parts of a lesson ("1부 · 계획 다루기" …) with their step counts, for its card. */
function partsList(stage: Stage) {
  const counts = new Map<string, number>();
  for (const step of stage.tutorial?.steps ?? [])
    if (step.part) counts.set(step.part, (counts.get(step.part) ?? 0) + 1);
  return counts.size
    ? `<ol class="tutorial-parts">${[...counts]
        .map(([part, n]) => {
          const [no, name] = part.split(' · ');
          return `<li><b>${escape(name ?? part)}</b><span>${escape(no)} · ${n}단계</span></li>`;
        })
        .join('')}</ol>`
    : '';
}

/**
 * The training course: two lessons that between them cover every control (user, 2026-12-01:
 * at most two tutorial stages), each told in parts. Every lesson is open (a player may come back for one control), the next unfinished one is
 * marked, and finishing a lesson offers the next one straight from its result card.
 */
export function tutorialsScreen(app: App): Screen {
  const abort = new AbortController();
  const saved = readSaved<unknown>(PROGRESS_KEY, []),
    completed = new Set(
      (Array.isArray(saved) ? saved : []).filter(
        (value): value is string => typeof value === 'string',
      ),
    );
  function play(index: number) {
    const lessons = lessonOrder(app.tutorials);
    const stage = lessons[index];
    if (!stage) return app.go('tutorials');
    app.go('play', {
      stage,
      tutorial: true,
      onSolved: () => {
        completed.add(stage.id);
        writeSaved(PROGRESS_KEY, [...completed]);
      },
      onReturn: () => app.go('tutorials'),
      next: index + 1 < lessons.length ? () => play(index + 1) : undefined,
    });
  }
  function draw() {
    const lessons = lessonOrder(app.tutorials);
    const nextIndex = lessons.findIndex((s) => !completed.has(s.id));
    const done = lessons.filter((s) => completed.has(s.id)).length;
    // The settings screen's console sheet (2026-12-01): the two lessons side by side, each a
    // sunk plate listing its parts.
    app.root.innerHTML = `<canvas class="space" aria-hidden="true"></canvas><main class="menu-sheet cs-sheet tutorial-hub"><header class="cs-head"><h1>튜토리얼</h1><p class="cs-meta tutorial-count"><b>${done} / ${lessons.length}</b>수료</p>${backKey()}</header><div class="tutorial-main"><p class="tutorial-intro">꼭 알아야 할 기초만 다루는 두 훈련입니다. 나머지는 임무를 하며 알아 갑니다. <kbd>1</kbd>·<kbd>2</kbd>로 고르고 <kbd>Enter</kbd>로 시작합니다.</p><ol class="tutorial-grid tutorial-course">${lessons
      .map((stage, i) => {
        const isDone = completed.has(stage.id),
          isNext = i === nextIndex;
        const steps = stage.tutorial?.steps.length ?? 0;
        return `<li><button class="tutorial-card ${isDone ? 'done' : ''} ${isNext ? 'next' : ''}" data-lesson="${i}" data-stage="${stage.id}"><span class="tutorial-top"><span class="tutorial-number">훈련 ${stage.tutorial?.lesson ?? i + 1}</span>${isDone || isNext ? `<span class="tutorial-status">${isDone ? '수료' : '다음 훈련'}</span>` : ''}</span><strong>${escape(stage.title)}</strong><span class="tutorial-objective">${escape(stage.tutorial?.summary ?? stage.description).replaceAll(' · ', '\u00a0· ')}</span><span class="cs-sub">${steps}단계</span>${partsList(stage)}<span class="tutorial-go">${isDone ? '다시 하기' : '시작'}</span></button></li>`;
      })
      .join('')}</ol></div></main>`;
    controls(app.root, { back: () => app.go('title') }, abort.signal);
    app.root.querySelectorAll<HTMLButtonElement>('[data-lesson]').forEach((button) =>
      button.addEventListener('click', () => play(Number(button.dataset.lesson)), {
        signal: abort.signal,
      }),
    );
  }
  // The course is the shipped lessons only. Tutorials published to the stage server used to
  // be added after the screen opened, so the list grew from two to three (user, 2026-12-02).
  draw();
  // 1·2 pick a lesson, Enter starts the picked one (user, 2026-12-03).
  let picked = -1;
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.querySelector('dialog[open]')) return;
      const cards = [...app.root.querySelectorAll<HTMLButtonElement>('[data-lesson]')];
      const digit = /^Digit([1-9])$/.exec(e.code);
      if (digit) {
        const card = cards[Number(digit[1]) - 1];
        if (!card) return;
        e.preventDefault();
        picked = Number(card.dataset.lesson);
        cards.forEach((c) => c.classList.toggle('picked', c === card));
        card.focus();
      } else if (e.key === 'Enter') {
        // A focused card already starts on Enter by itself.
        if ((document.activeElement as HTMLElement | null)?.matches?.('button')) return;
        const next = cards.find((c) => c.classList.contains('next')) ?? cards[0];
        const index = picked >= 0 ? picked : Number(next?.dataset.lesson ?? -1);
        if (index < 0) return;
        e.preventDefault();
        play(index);
      }
    },
    { signal: abort.signal },
  );
  return {
    frame: () => {
      const canvas = app.root.querySelector<HTMLCanvasElement>('canvas.space');
      if (!canvas) return;
      const { ctx, w, h } = prepare(canvas);
      backdrop(ctx, w, h, { x: 0, y: 0, zoom: 1 });
    },
    dispose: () => abort.abort(),
  };
}
