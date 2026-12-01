import { controls, escape, readSaved, writeSaved, type App, type Screen } from '../../app/core.ts';
import type { Stage } from '../../app/core.ts';
import './hub.css';

const PROGRESS_KEY = 'orbit-tutorial-completed-v1';

/** Lessons in teaching order: each builds on the controls of the ones before. */
export function lessonOrder(stages: Stage[]) {
  return [...stages].sort(
    (a, b) => (a.tutorial?.lesson ?? a.order) - (b.tutorial?.lesson ?? b.order),
  );
}

/**
 * The training course: short lessons, one group of rocket controls each, in order. Every
 * lesson is open (a player may come back for one control), the next unfinished one is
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
    app.root.innerHTML = `<main class="menu-sheet wide tutorial-hub"><span class="eyebrow">훈련</span><h1>튜토리얼</h1><p class="tutorial-intro">로켓 조작을 하나씩 직접 해 보는 짧은 훈련입니다. 순서대로 하면 앞에서 익힌 조작 위에 새 조작이 더해집니다.</p><p class="tutorial-count">${done} / ${lessons.length} 수료</p><ol class="tutorial-grid tutorial-course">${lessons
      .map((stage, i) => {
        const isDone = completed.has(stage.id),
          isNext = i === nextIndex;
        return `<li><button class="tutorial-card ${isDone ? 'done' : ''} ${isNext ? 'next' : ''}" data-lesson="${i}" data-stage="${stage.id}"><span class="tutorial-number">${stage.tutorial?.lesson ?? i + 1}</span><strong>${escape(stage.title)}</strong><span class="tutorial-objective">${escape(stage.tutorial?.summary ?? stage.description).replaceAll(' · ', '\u00a0· ')}</span>${isDone || isNext ? `<span class="tutorial-status">${isDone ? '수료' : '다음 훈련'}</span>` : ''}${isDone ? '<span class="tutorial-stamp">수료</span>' : ''}</button></li>`;
      })
      .join(
        '',
      )}</ol><div class="help-actions">${nextIndex >= 0 ? `<button id="continue" class="ui-btn primary">${done ? '이어서 훈련' : '첫 훈련 시작'}</button>` : ''}<button id="back" class="ui-btn">← 처음 화면</button></div></main>`;
    controls(
      app.root,
      { back: () => app.go('title'), continue: () => play(Math.max(0, nextIndex)) },
      abort.signal,
    );
    app.root.querySelectorAll<HTMLButtonElement>('[data-lesson]').forEach((button) =>
      button.addEventListener('click', () => play(Number(button.dataset.lesson)), {
        signal: abort.signal,
      }),
    );
  }
  draw();
  if (app.loadTutorials)
    void app.loadTutorials(abort.signal).then((stages) => {
      if (!abort.signal.aborted) {
        app.tutorials = stages;
        draw();
      }
    });
  return { dispose: () => abort.abort() };
}
