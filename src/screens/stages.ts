import { savedMissionIds } from './flight/saves';
import { medalBadge } from '../ui/figures';
import {
  backdrop,
  controls,
  escape,
  prepare,
  readSaved,
  writeSaved,
  type App,
  type Screen,
} from '../app/core.ts';
import { backKey } from '../ui/console-sheet';
import { campaignChapters, chapterOf } from '../stages/chapters';
import './campaign.css';
import { catalog } from '../stages/catalog.ts';
import { liveCatalog } from '../stages/live-catalog';
import { readMedals } from '../app/records';
import type { Stage } from '../world/types';
import { objectiveGoals } from '../world/goals';
import { paletteTools, TOOL_NAMES } from '../stages/curriculum';

function vehicleLabel(stage: Stage) {
  const parts = stage.rocket?.parts.length ?? 0;
  return parts === 0 ? '냉가스 기체' : parts === 1 ? '1단 로켓' : parts + '단 로켓';
}
/** What a mission asks the player to handle, as short tags read before choosing it. */
function missionTags(stage: Stage) {
  const goals = JSON.stringify(stage.goals);
  return [
    vehicleLabel(stage),
    stage.bodies.some((b) => b.atmosphere && b.atmosphere.density > 0) ? '대기권' : '',
    /"(landed|touchdown\w*|landingSpeed)"/.test(goals) ? '착륙' : '',
    stage.rocket?.payloads?.length ? '위성 분리' : '',
    stage.bodies.filter((b) => b.kind !== 'barycenter').length > 1 ? '여러 천체' : '',
    stage.bodies.some((b) => b.hiddenGravity) ? '중력 측정' : '',
  ].filter(Boolean);
}
/** Set by the title's 이어하기: the campaign opens the first unfinished mission. */
export const continueRequest = { pending: false };
/** First unfinished campaign mission in order, if the player has started at all. */
export function nextMission(app: App) {
  const chapters = campaignChapters(catalog, app.completed);
  const order = chapters.flatMap((c) => c.stages);
  if (!order.some((s) => app.completed.has(s.id))) return undefined;
  return order.find((s) => !app.completed.has(s.id));
}
export function stagesScreen(app: App): Screen {
  const abort = new AbortController();
  let available: import('../world/types').Stage[] = catalog;
  let selected = readSaved<string>('orbit-chapter-v1', 'departure');
  const resume = continueRequest.pending ? nextMission(app) : undefined;
  if (resume) selected = chapterOf(resume).id;
  // Missions with saved progress (Ctrl+S in a mission) say so on their card.
  let saved = new Set<string>();
  const markSaved = () => {
    for (const card of app.root.querySelectorAll<HTMLElement>('.stage-card[data-stage]'))
      if (saved.has(card.dataset.stage!) && !card.querySelector('.stage-saved'))
        card
          .querySelector('.stage-top')
          ?.insertAdjacentHTML('beforeend', '<span class="stage-saved">저장됨</span>');
  };
  void savedMissionIds().then((ids) => {
    if (abort.signal.aborted) return;
    saved = ids;
    markSaved();
  });
  function draw() {
    const chapters = campaignChapters(available, app.completed);
    // The embedded catalog may arrive before a user's server-only chapter.
    // Render a fallback without overwriting their actual selection.
    const visibleChapter = chapters.some((c) => c.id === selected)
      ? selected
      : (chapters[0]?.id ?? '');
    const total = chapters.reduce((n, c) => n + c.stages.length, 0),
      done = chapters.reduce((n, c) => n + c.completed, 0);
    const medals = readMedals();
    const recommended = chapters.flatMap((c) => c.stages).find((s) => !app.completed.has(s.id))?.id;
    // A chip key a mission shows for the first time in the campaign: one small tag on its
    // card (plan v2, 2026-12-03), no explanation in the flight screen.
    const newTools = new Map<string, string[]>();
    {
      const seen = new Set<string>();
      chapters
        .flatMap((c) => c.stages)
        .forEach((s, i) => {
          const fresh = paletteTools(s).filter((k) => !seen.has(k));
          fresh.forEach((k) => seen.add(k));
          // The very first mission is new in every way; no tag there.
          if (fresh.length && i > 0) newTools.set(s.id, fresh);
        });
    }
    const missionCard = (s: Stage, i: number) => {
      const done = app.completed.has(s.id),
        m = medals[s.id];
      const status = !done
        ? '미도전'
        : m?.clean
          ? '무손상 성공'
          : m?.budget
            ? '예산 안 성공'
            : '성공';
      // The goal is worth reading before choosing; the medals say what is left to earn.
      const goals = objectiveGoals(s).map((g) => g.title);
      const goal = goals.length
        ? `<span class="stage-goal">${escape(goals[0])}${goals.length > 1 ? ` <em>외 ${goals.length - 1}개</em>` : ''}</span>`
        : '';
      const next = s.id === recommended;
      return `<button class="stage-card ${done ? 'completed' : ''} ${next ? 'recommended' : ''}" data-stage="${s.id}"><span class="stage-top"><span class="stage-number">${String(i + 1).padStart(2, '0')}</span>${next ? '<span class="stage-next">다음 추천</span>' : ''}</span><strong>${escape(s.title)}</strong>${goal}${
        newTools.has(s.id)
          ? `<span class="stage-new">새 칩 · ${newTools
              .get(s.id)!
              .map((k) => TOOL_NAMES[k])
              .join(' · ')}</span>`
          : ''
      }<span class="stage-tags">${escape(missionTags(s).join(' · '))}</span><span class="stage-foot"><span class="stage-medals" aria-label="메달: 성공 ${done ? '받음' : '없음'}, 예산 안 ${m?.budget ? '받음' : '없음'}, 무손상 ${m?.clean ? '받음' : '없음'}">${medalBadge('success', done, 26)}${medalBadge('budget', !!m?.budget, 26)}${medalBadge('clean', !!m?.clean, 26)}</span><small class="stage-status">${status}</small></span></button>`;
    };
    // Someone who has flown nothing yet, neither a lesson nor a mission: one line pointing at
    // the first lesson (plan v2, decision 5, 2026-12-03); it can be passed by.
    const lessonsDone = readSaved<string[]>('orbit-tutorial-completed-v1', []);
    const firstVisit = done === 0 && !(Array.isArray(lessonsDone) && lessonsDone.length);
    // The settings screen's console sheet (2026-12-01): chapters as lit tabs on the left,
    // the chosen chapter's missions on one sunk plate.
    app.root.innerHTML = `<canvas class="space" aria-hidden="true"></canvas><main class="campaign menu-sheet cs-sheet"><header class="cs-head"><h1>탐사 임무</h1>${firstVisit ? `<p class="cs-first">처음이라면 <button id="first-lesson" class="ui-btn sm">튜토리얼 1 · 로켓 비행</button></p>` : ''}<p class="cs-meta campaign-total"><b>${done}<span> / ${total}</span></b>완료한 임무</p>${backKey()}</header>
      <div class="cs-body"><nav class="cs-tabs chapter-map" aria-label="챕터 선택">${chapters.map((c, i) => `<button data-chapter="${escape(c.id)}" title="${i + 1} 키" class="chapter-card ${c.id === visibleChapter ? 'selected' : ''}" aria-pressed="${c.id === visibleChapter}" style="--cs-bar:${c.color}"><span class="chapter-index" style="--chapter-accent:${c.color}">${i + 1}</span><span class="cs-tab-text"><span>${escape(c.title)}</span><small>${c.completed} / ${c.stages.length} 완료</small></span></button>`).join('')}</nav>
      <section class="cs-plate">${chapters.map((c) => `<div class="chapter-missions" ${c.id !== visibleChapter ? 'hidden' : ''} style="--chapter-accent:${c.color}"><h2 class="cs-sub">${escape(c.title)}</h2><p class="chapter-about">${escape(c.subtitle)}</p><div class="stage-grid mission-route">${c.stages.map(missionCard).join('')}</div><p class="medal-legend"><span>${medalBadge('success', true, 22)}성공</span><span>${medalBadge('budget', true, 22)}연료 90% 이하</span><span>${medalBadge('clean', true, 22)}하중 한계 미만</span></p></div>`).join('')}
      ${!chapters.length ? '<p class="cs-note">공개된 임무가 아직 없습니다.</p>' : ''}</section></div></main>`;
    controls(app.root, { back: () => app.go('title') }, abort.signal);
    app.root
      .querySelector('#first-lesson')
      ?.addEventListener('click', () => app.go('tutorials'), { signal: abort.signal });
    markSaved();
    app.root.querySelectorAll<HTMLButtonElement>('[data-chapter]').forEach((b) =>
      b.addEventListener(
        'click',
        () => {
          selected = b.dataset.chapter!;
          writeSaved('orbit-chapter-v1', selected);
          draw();
        },
        { signal: abort.signal },
      ),
    );
    // Campaign order across chapters; the result card's "다음 임무" follows it.
    const order = chapters.flatMap((c) => c.stages.map((s) => ({ stage: s, chapter: c.id })));
    const open = (index: number) => {
      const entry = order[index];
      if (!entry) return;
      if (entry.chapter !== selected) writeSaved('orbit-chapter-v1', entry.chapter);
      app.go('play', {
        stage: entry.stage,
        next: index + 1 < order.length ? () => open(index + 1) : undefined,
      });
    };
    app.root
      .querySelectorAll<HTMLButtonElement>('[data-stage]')
      .forEach((b) =>
        b.addEventListener(
          'click',
          () => open(order.findIndex((o) => o.stage.id === b.dataset.stage)),
          { signal: abort.signal },
        ),
      );
  }
  draw();
  // Number keys open that chapter (user, 2026-12-03).
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || !/^Digit[1-9]$/.test(e.code)) return;
      if (document.querySelector('dialog[open]')) return;
      if ((e.target as HTMLElement)?.matches?.('input,select,textarea')) return;
      const tabs = app.root.querySelectorAll<HTMLButtonElement>('[data-chapter]');
      const tab = tabs[Number(e.code.slice(5)) - 1];
      if (!tab) return;
      e.preventDefault();
      tab.click();
      app.root.querySelector<HTMLButtonElement>('[data-chapter].selected')?.focus();
    },
    { signal: abort.signal },
  );
  if (continueRequest.pending) {
    continueRequest.pending = false;
    app.root.querySelector<HTMLButtonElement>(`[data-stage="${resume?.id ?? ''}"]`)?.click();
  }
  void liveCatalog(catalog, abort.signal).then((stages) => {
    if (abort.signal.aborted) return;
    // A chapter saved before the campaign was reorganised (and not a server chapter either):
    // settle on the chapter shown, so later redraws never switch under the player.
    if (!campaignChapters(stages, app.completed).some((c) => c.id === selected)) {
      selected = campaignChapters(stages, app.completed)[0]?.id ?? selected;
      writeSaved('orbit-chapter-v1', selected);
    }
    // Redraw only when the server added missions; the same list keeps the screen still.
    if (stages !== available) {
      available = stages;
      draw();
    }
  });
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

/** A solved mission's best numbers: something to beat on the way back. */
