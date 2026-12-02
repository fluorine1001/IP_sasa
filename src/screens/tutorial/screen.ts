import './style.css';
import { backdrop, controls, prepare, type App, type Screen } from '../../app/core';
import { backKey, csIcon, CS_ICONS } from '../../ui/console-sheet';
import { HELP_PAGES } from './help-pages';

type Page = 'plan' | 'order' | 'launch' | 'result' | 'orbit' | 'medal' | 'keys';
/** The flight manual, one subject per tab, each a few name → meaning rows. */
/** The manual's subjects, one per tab; their pages are in help-pages.ts. */
const PAGES: [Page, string, string][] = [
  ['plan', '계획', CS_ICONS.plan],
  ['order', '실행 순서', CS_ICONS.order],
  ['launch', '발사', CS_ICONS.launch],
  ['result', '결과와 기록', CS_ICONS.result],
  ['orbit', '궤도 점선', CS_ICONS.orbit],
  ['medal', '메달', CS_ICONS.medal],
  ['keys', '조작키', CS_ICONS.keys],
];

/** One manual page: the lead, a wide picture if any, the numbered cards, things to know. */
function pageHtml(id: Page, label: string) {
  const page = HELP_PAGES[id];
  return `<h2 class="cs-sub">${label}</h2><p class="help-lead">${page.lead}</p>${
    page.wide ? `<figure class="help-figure-box help-wide">${page.wide}</figure>` : ''
  }${
    page.cards.length
      ? `<ol class="help-cards">${page.cards
          .map(
            (c, i) =>
              `<li class="help-card"><figure class="help-figure-box">${c.figure}</figure><h3><span class="help-no">${i + 1}</span>${c.title}</h3><p>${c.body}</p></li>`,
          )
          .join('')}</ol>`
      : ''
  }${(page.rows ?? [])
    .map(
      ([head, rows]) =>
        `<h3 class="cs-sub">${head}</h3>${rows.map(([k, v]) => `<p class="cs-row"><b>${k}</b><span>${v}</span></p>`).join('')}`,
    )
    .join('')}${
    page.tips?.length
      ? `<aside class="help-tips"><b>알아 두기</b><ul>${page.tips.map((t) => `<li>${t}</li>`).join('')}</ul></aside>`
      : ''
  }`;
}

/** 비행 안내서: the settings screen's console sheet, one subject per tab (2026-12-01). */
export function helpScreen(app: App): Screen {
  const abort = new AbortController();
  let open: Page = 'plan';
  app.root.innerHTML = `<canvas class="space" aria-hidden="true"></canvas><main class="menu-sheet cs-sheet help-sheet"><header class="cs-head"><h1>비행 안내서</h1><button id="practice" class="ui-btn primary cs-action">튜토리얼에서 연습</button>${backKey()}</header><div class="cs-body"><nav class="cs-tabs" role="tablist" aria-label="안내서 분류">${PAGES.map(
    ([id, label, icon]) =>
      `<button role="tab" data-page="${id}" aria-selected="${id === open}">${csIcon(icon)}<span>${label}</span></button>`,
  ).join('')}</nav><section class="cs-plate" role="tabpanel">${PAGES.map(
    ([id, label]) =>
      `<div data-help="${id}" class="help-page help-page-${id}"${id === open ? '' : ' hidden'}>${pageHtml(id, label)}</div>`,
  ).join('')}</section></div></main>`;
  app.root.querySelector('.cs-tabs')!.addEventListener(
    'click',
    (e) => {
      const tab = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-page]');
      if (!tab) return;
      open = tab.dataset.page as Page;
      app.root
        .querySelectorAll<HTMLButtonElement>('[data-page]')
        .forEach((b) => b.setAttribute('aria-selected', String(b === tab)));
      app.root
        .querySelectorAll<HTMLElement>('[data-help]')
        .forEach((page) => (page.hidden = page.dataset.help !== open));
      app.root.querySelector('.cs-plate')!.scrollTop = 0;
    },
    { signal: abort.signal },
  );
  controls(
    app.root,
    { back: () => app.go('title'), practice: () => app.go('tutorials') },
    abort.signal,
  );
  const canvas = app.root.querySelector<HTMLCanvasElement>('canvas.space')!;
  return {
    frame: () => {
      const { ctx, w, h } = prepare(canvas);
      backdrop(ctx, w, h, { x: 0, y: 0, zoom: 1 });
    },
    dispose: () => abort.abort(),
  };
}
