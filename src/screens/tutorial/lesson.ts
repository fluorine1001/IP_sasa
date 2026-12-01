import { escape } from '../../app/core';
import type { RoutePlan, Stage, TutorialStep } from '../../app/core';
import { stepDone } from './checks';
import { tutorialMotion } from './motion';
import './lesson.css';

type LessonView = {
  phase: 'plan' | 'flight' | 'ended' | 'replay';
  craft: { x: number; y: number };
  plan: RoutePlan;
};

/**
 * A training lesson: the steps of the stage, done by actually using each control
 * (user, 2026-12-01: every rocket control, followed conveniently and naturally). The
 * current step is the first one not yet done; it is completed by what the player does —
 * a control used, a reservation in the plan, an event in the flight — and the guide moves
 * on by itself, pointing at the next control.
 */
export function tutorialLesson(
  root: HTMLElement,
  stage: Stage,
  start: RoutePlan,
  signal: AbortSignal,
) {
  const steps: TutorialStep[] = stage.tutorial?.steps ?? [];
  const seen = new Set<string>();
  const done = new Set<string>();
  let won = false;
  const panel = root.querySelector<HTMLElement>('#training-panel')!;
  panel.innerHTML = `<header id="training-handle" title="끌어서 이동"><span class="training-title">훈련 ${stage.tutorial?.lesson ?? ''}<small>${escape(stage.title)}</small></span><span id="training-progress"></span><button id="training-dock" aria-label="안내 패널 기본 위치" title="기본 위치로">↘</button></header><details id="training-details" open><summary>훈련 안내</summary><div class="training-content"><div id="training-dots" aria-hidden="true"></div><article id="training-current" aria-live="polite"></article><p id="training-upnext"></p><div class="training-actions"><button id="training-locate" aria-label="지금 할 조작 위치 보기" title="지금 할 조작 위치 보기">위치 보기</button><span id="training-finish" hidden>✓ 훈련 완료</span></div><details class="training-all"><summary>전체 단계 보기</summary><ol id="training-tasks" class="training-steps"></ol></details></div></details>`;
  const spotlight = document.createElement('div');
  spotlight.id = 'training-spotlight';
  spotlight.setAttribute('aria-hidden', 'true');
  spotlight.innerHTML =
    '<svg width="100%" height="100%"><defs><mask id="training-hole" maskUnits="userSpaceOnUse"><rect width="100%" height="100%" fill="white"/><circle id="training-cutout" fill="black"/></mask></defs><rect width="100%" height="100%" fill="rgba(0,0,0,.58)" mask="url(#training-hole)"/><circle id="training-ring" fill="none" stroke="#f4cf84" stroke-width="2"/></svg>';
  root.append(spotlight);
  const details = root.querySelector<HTMLDetailsElement>('#training-details')!;
  panel.dataset.scrollHost = '#training-details';
  let view: LessonView = {
    phase: 'plan',
    craft: { x: innerWidth / 2, y: innerHeight / 2 },
    plan: start,
  };
  let target: HTMLElement | undefined,
    last = '',
    focusStarted = performance.now(),
    placed = false,
    pinned = false,
    currentId = '';
  let origin = { x: 8, y: 8 };
  let manuallyDragged = false;
  let dragging: { pointer: number; x: number; y: number; left: number; top: number } | undefined;
  const visible = (selector: string) => {
    try {
      return [...root.querySelectorAll<HTMLElement>(selector)].find(
        (e) => e.getClientRects().length && !e.closest('[hidden]'),
      );
    } catch {
      return undefined;
    }
  };
  /** The first visible of the step's `||`-separated targets; the craft when none is. */
  function targetFor(step: TutorialStep | undefined) {
    for (const selector of (step?.target ?? '#world').split('||').map((s) => s.trim()))
      if (selector) {
        const found = visible(selector);
        if (found) return found;
      }
    return visible('#world');
  }
  function refresh() {
    for (const step of steps)
      if (!done.has(step.id) && stepDone(step, { plan: view.plan, start, seen }, won))
        done.add(step.id);
  }
  function clampPosition(left: number, top: number) {
    const deck = root.querySelector('.flight-deck')?.getBoundingClientRect();
    const maxY = Math.max(
      8,
      (pinned ? innerHeight - 8 : (deck?.top ?? innerHeight) - 16) - panel.offsetHeight,
    );
    panel.style.left = Math.max(8, Math.min(innerWidth - panel.offsetWidth - 8, left)) + 'px';
    panel.style.top = Math.max(8, Math.min(maxY, top)) + 'px';
  }
  function dockPosition() {
    if (panel.classList.contains('training-shelf')) return { x: 8, y: 8 };
    const deck = root.querySelector('.flight-deck')?.getBoundingClientRect();
    const destination = {
      x: innerWidth - panel.offsetWidth - 16,
      y: (deck?.top ?? innerHeight) - panel.offsetHeight - 20,
    };
    for (const selector of ['#notebook', '#command-popover']) {
      const obstacle = visible(selector)?.getBoundingClientRect();
      if (
        obstacle &&
        destination.x + panel.offsetWidth > obstacle.left &&
        destination.x < obstacle.right &&
        destination.y + panel.offsetHeight > obstacle.top &&
        destination.y < obstacle.bottom
      ) {
        const left = obstacle.left - panel.offsetWidth - 16;
        if (left >= 8) destination.x = left;
      }
    }
    return destination;
  }
  function dock() {
    const destination = dockPosition();
    clampPosition(destination.x, destination.y);
  }
  // Start docked, never over the mission card the first step points at.
  requestAnimationFrame(() => {
    if (!placed && !panel.classList.contains('training-shelf')) dock();
  });
  function highlight() {
    focusStarted = performance.now();
    placed = false;
    pinned = false;
    manuallyDragged = false;
    panel.classList.add('training-arriving');
    update();
  }
  function update(nextView: Partial<LessonView> = {}) {
    view = { ...view, ...nextView };
    refresh();
    const current = steps.find((s) => !done.has(s.id));
    if ((current?.id ?? '') !== currentId) {
      // A step finished: point at the next control at once.
      const first = currentId === '' && done.size === 0;
      currentId = current?.id ?? '';
      if (!first) {
        focusStarted = performance.now();
        placed = false;
        pinned = false;
        manuallyDragged = false;
        panel.classList.add('training-arriving');
      }
    }
    const key = currentId + '|' + [...done].join('|');
    if (key !== last) {
      last = key;
      root.querySelector('#training-progress')!.textContent =
        Math.min(done.size + (current ? 1 : 0), steps.length) + ' / ' + steps.length;
      // A long lesson is told in parts: the current part's name and place in it, and dots
      // for that part only, so the guide never shows a wall of steps at once.
      const part = current?.part;
      const inPart = part ? steps.filter((s) => s.part === part) : steps;
      const partLine = part
        ? `<span class="training-part">${escape(part)} · ${inPart.indexOf(current) + 1}/${inPart.length}</span>`
        : '';
      root.querySelector('#training-current')!.innerHTML = current
        ? `${partLine}<b>${escape(current.label)}</b>${current.detail ? `<p>${escape(current.detail)}</p>` : ''}`
        : `<b>모든 단계를 마쳤습니다</b><p>${escape(stage.tutorial?.objective ?? '')}</p>`;
      // Only the step after this one, so the path ahead is known without a wall of text.
      const after = current
        ? steps.slice(steps.indexOf(current) + 1).find((s) => !done.has(s.id))
        : undefined;
      root.querySelector('#training-upnext')!.textContent = after ? '다음 · ' + after.label : '';
      root.querySelector('#training-tasks')!.innerHTML = steps
        .map(
          (s, i) =>
            (s.part && s.part !== steps[i - 1]?.part
              ? `<li class="training-part-head" aria-hidden="true">${escape(s.part)}</li>`
              : '') +
            `<li data-training-step="${escape(s.id)}" class="${done.has(s.id) ? 'complete' : s.id === currentId ? 'current' : ''}">${escape(s.label)}</li>`,
        )
        .join('');
      root.querySelector('#training-dots')!.innerHTML = inPart
        .map(
          (s) =>
            `<i class="${done.has(s.id) ? 'complete' : s.id === currentId ? 'current' : ''}" title="${escape(s.label)}"></i>`,
        )
        .join('');
      (root.querySelector('#training-finish') as HTMLElement).hidden = !!current;
    }
    const nextTarget = targetFor(current);
    if (target !== nextTarget) {
      target?.classList.remove('training-focus');
      target = nextTarget;
      if (target && target.id !== 'world')
        target.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
    }
    const elapsed = performance.now() - focusStarted;
    const shelf =
      innerWidth <= 650 &&
      !manuallyDragged &&
      ['#notebook', '#command-popover'].some((selector) => !!visible(selector));
    panel.classList.toggle('training-shelf', shelf);
    root.classList.toggle('training-stacked', shelf);
    if (shelf) {
      panel.classList.remove('training-arriving');
      panel.style.left = '8px';
      panel.style.top = '8px';
      root.style.setProperty('--training-shelf-bottom', `${panel.offsetHeight + 20}px`);
    } else root.style.removeProperty('--training-shelf-bottom');
    const { expand, ease, settle } = tutorialMotion(elapsed);
    const fade = Math.max(0, Math.min(1, (expand - 0.8) / 0.2));
    const active =
      details.open &&
      !panel.classList.contains('training-minimized') &&
      elapsed < 2900 &&
      !root.querySelector('dialog[open]');
    spotlight.hidden = !active;
    const appear = Math.min(1, Math.max(0, elapsed / 180));
    spotlight.style.opacity = String(appear * (1 - fade));
    target?.classList.toggle('training-focus', active);
    const r = target?.getBoundingClientRect();
    let x = r ? r.x + r.width / 2 : view.craft.x,
      y = r ? r.y + r.height / 2 : view.craft.y;
    let radius = r ? Math.max(30, Math.min(170, Math.hypot(r.width, r.height) / 2 + 12)) : 80;
    if (target?.id === 'world') {
      x = view.craft.x;
      y = view.craft.y;
      radius = 85;
    }
    spotlight.dataset.target = target?.id || current?.target || '';
    for (const id of ['training-cutout', 'training-ring']) {
      const circle = spotlight.querySelector('#' + id)!;
      circle.setAttribute('cx', String(x));
      circle.setAttribute('cy', String(y));
      circle.setAttribute(
        'r',
        String(
          radius * (0.85 + 0.15 * appear) +
            ease *
              Math.max(
                Math.hypot(x, y),
                Math.hypot(innerWidth - x, y),
                Math.hypot(x, innerHeight - y),
                Math.hypot(innerWidth - x, innerHeight - y),
              ) *
              1.35,
        ),
      );
    }
    if (!pinned && !dragging && !shelf) {
      // The cards it must not cover can still be growing on the first frames (goal
      // gauges render late): place again if the card grew under the guide.
      if (placed && elapsed < 900) {
        const me = panel.getBoundingClientRect();
        const card = root.querySelector('.mission-panel')?.getBoundingClientRect();
        if (
          card &&
          me.left < card.right &&
          me.right > card.left &&
          me.top < card.bottom &&
          me.bottom > card.top
        )
          placed = false;
      }
      if (!placed) {
        const width = panel.offsetWidth,
          height = panel.offsetHeight;
        const deck = root.querySelector('.flight-deck')?.getBoundingClientRect();
        const maxY = (deck?.top ?? innerHeight) - height - 16;
        const candidates = [
          { x: x + radius + 16, y: y - height / 2 },
          { x: x - radius - width - 16, y: y - height / 2 },
          { x: x - width / 2, y: y + radius + 16 },
          { x: x - width / 2, y: y - radius - height - 16 },
        ].map((p) => ({
          x: Math.max(8, Math.min(innerWidth - width - 8, p.x)),
          y: Math.max(8, Math.min(maxY, p.y)),
        }));
        // Never cover the text the step is about: the mission card and the instruments.
        const keepClear = ['.mission-panel', '.resources']
          .map((q) => root.querySelector(q)?.getBoundingClientRect())
          .filter((r): r is DOMRect => !!r && r.width > 0);
        const covers = (p: { x: number; y: number }) =>
          keepClear.some(
            (r) => p.x < r.right && p.x + width > r.left && p.y < r.bottom && p.y + height > r.top,
          );
        // Beside the mission card and the instruments too, so a step about them stays clickable.
        const card = keepClear[0];
        if (card)
          candidates.push(
            { x: Math.min(innerWidth - width - 8, card.right + 16), y: 8 },
            { x: Math.min(innerWidth - width - 8, card.right + 16), y: Math.max(8, maxY) },
          );
        const clearOfTarget = (p: { x: number; y: number }) =>
          Math.hypot(
            x - Math.max(p.x, Math.min(p.x + width, x)),
            y - Math.max(p.y, Math.min(p.y + height, y)),
          ) >=
          radius + 8;
        const overlap = (p: { x: number; y: number }) =>
          keepClear.reduce(
            (sum, r) =>
              sum +
              Math.max(0, Math.min(p.x + width, r.right) - Math.max(p.x, r.left)) *
                Math.max(0, Math.min(p.y + height, r.bottom) - Math.max(p.y, r.top)),
            0,
          );
        const chosen = candidates.find((p) => !covers(p) && clearOfTarget(p)) ??
          (candidates.some(clearOfTarget) ? candidates.filter(clearOfTarget) : candidates).sort(
            (a, b) => overlap(a) - overlap(b),
          )[0] ?? { x: 8, y: Math.max(8, maxY) };
        clampPosition(chosen.x, chosen.y);
        origin = { x: parseFloat(panel.style.left), y: parseFloat(panel.style.top) };
        placed = true;
      }
      if (elapsed >= 900) {
        panel.classList.remove('training-arriving');
        const destination = dockPosition();
        clampPosition(
          origin.x + (destination.x - origin.x) * settle,
          origin.y + (destination.y - origin.y) * settle,
        );
      }
    }
  }

  root.querySelector('#training-locate')!.addEventListener(
    'click',
    () => {
      details.open = true;
      highlight();
    },
    { signal },
  );
  root.querySelector('#training-dock')!.addEventListener(
    'click',
    () => {
      pinned = false;
      manuallyDragged = false;
      placed = true;
      focusStarted = 0;
      dock();
    },
    { signal },
  );
  const minimize = document.createElement('button');
  minimize.id = 'training-minimize';
  minimize.textContent = '−';
  minimize.setAttribute('aria-label', '실습 패널 최소화');
  panel.querySelector('header')!.append(minimize);
  minimize.addEventListener(
    'click',
    () => {
      const collapsed = panel.classList.toggle('training-minimized');
      minimize.textContent = collapsed ? '□' : '−';
      minimize.setAttribute('aria-label', collapsed ? '실습 패널 펼치기' : '실습 패널 최소화');
      details.open = !collapsed;
      pinned = true;
      const r = panel.getBoundingClientRect();
      clampPosition(r.left, r.top);
    },
    { signal },
  );
  const handle = panel;
  handle.addEventListener(
    'pointerdown',
    (e) => {
      if (
        e.button !== 0 ||
        (e.target as HTMLElement).closest(
          'button,input,select,a,summary,.training-scroll,.training-checklist ol',
        )
      )
        return;
      const r = panel.getBoundingClientRect();
      dragging = { pointer: e.pointerId, x: e.clientX, y: e.clientY, left: r.left, top: r.top };
      pinned = true;
      manuallyDragged = true;
      panel.classList.add('training-dragging');
      handle.setPointerCapture(e.pointerId);
      e.preventDefault();
    },
    { signal },
  );
  handle.addEventListener(
    'pointermove',
    (e) => {
      if (dragging?.pointer === e.pointerId)
        clampPosition(
          dragging.left + e.clientX - dragging.x,
          dragging.top + e.clientY - dragging.y,
        );
    },
    { signal },
  );
  const drop = () => {
    dragging = undefined;
    panel.classList.remove('training-dragging');
  };
  handle.addEventListener('pointerup', drop, { signal });
  handle.addEventListener('pointercancel', drop, { signal });
  window.addEventListener(
    'resize',
    () => {
      if (pinned) {
        const r = panel.getBoundingClientRect();
        clampPosition(r.left, r.top);
      } else dock();
    },
    { signal },
  );
  details.addEventListener(
    'toggle',
    () => {
      if (!pinned && performance.now() - focusStarted > 2900) dock();
      update();
    },
    { signal },
  );
  signal.addEventListener(
    'abort',
    () => {
      target?.classList.remove('training-focus');
      root.classList.remove('training-stacked');
      root.style.removeProperty('--training-shelf-bottom');
      spotlight.remove();
    },
    { once: true },
  );
  update();
  return {
    update,
    record(id: string) {
      if (seen.has(id)) return;
      seen.add(id);
      if (id === 'solve') won = true;
      update();
    },
    /** Every step done (the goal step included, when the lesson has one). */
    complete: () => steps.every((s) => done.has(s.id)),
  };
}
