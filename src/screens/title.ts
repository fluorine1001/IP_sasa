import { paintBody } from '../render/body-art';
import type { Body } from '../world/types';
import { paintRocket } from '../render/rocket-sprite';
import { paintExhaust } from '../render/exhaust';
import { hullSize } from '../world/hull';
import { controls, escape, type App, type Screen } from '../app/core.ts';
import { t } from '../i18n';
import { backdrop, prepare } from '../render/world.ts';
import { mountUpdateNotice } from '../ui/app-update';
export function titleScreen(app: App): Screen {
  const abort = new AbortController();
  const desktop = /Electron/.test(navigator.userAgent);
  const still =
    app.settings.reducedMotion || matchMedia('(prefers-reduced-motion: reduce)').matches;
  app.root.innerHTML = `<canvas class="space" aria-hidden="true"></canvas><main class="title-menu"><h1 class="game-title"><span class="title-main">${t('app.name')}</span><span class="title-sub">궤도 비행 계획</span></h1><nav class="title-console panel" aria-label="관제실"><button id="start" class="primary">${t('title.start')}</button><button id="tutorials">${t('title.tutorial')}</button><div class="button-pair"><button id="help">${t('title.help')}</button><button id="settings">${t('title.settings')}</button></div><div class="title-quiet"><button id="credits" class="quiet">${t('title.credits')}</button>${desktop ? `<button id="quit" class="quiet">${t('title.quit')}</button>` : ''}</div></nav></main><dialog id="credits-dialog" class="ui-dialog ui-doc credits"><h2 class="ui-h2">${t('credits.title')}</h2><p class="ui-body">IP_sasa 팀이 만든 2D 궤도 퍼즐입니다.</p><ul class="ui-body"><li>기획·스테이지·프로그래밍: IP_sasa</li><li>글꼴: 배달의민족 주아 (우아한형제들, SIL Open Font License 1.1) · 대체 글꼴 Pretendard (길형진, SIL Open Font License 1.1)</li><li>효과음: 게임 안에서 실시간 합성</li></ul><form method="dialog"><button class="ui-btn primary">${t('common.close')}</button></form></dialog>`;
  const art = titleArt(still);
  controls(
    app.root,
    {
      // 탐사 시작 always opens the missions; training is its own menu item.
      start: () => app.go('stages'),
      credits: () => app.root.querySelector<HTMLDialogElement>('#credits-dialog')!.showModal(),
      quit: () => window.close(),
      tutorials: () => app.go('tutorials'),
      help: () => app.go('help'),
      settings: () => app.go('settings'),
    },
    abort.signal,
  );
  mountUpdateNotice(app.root, abort.signal);
  const canvas = app.root.querySelector('canvas')!;
  return {
    frame: () => {
      const { ctx, w, h } = prepare(canvas);
      backdrop(ctx, w, h, { x: 0, y: 0, zoom: 1 });
      art(ctx, w, h, performance.now() / 1000);
    },
    dispose: () => abort.abort(),
  };
}

/**
 * The title's sky (user, 2026-12-03): the home planet and a rocket on a short orbit, both
 * drawn by the same painters as in flight, so the rocket looks like the one the player
 * flies. The rocket comes round every few seconds with its flame and a fading trail,
 * passes behind the planet on the far side, a small moon drifts on a wider orbit and a
 * few stars twinkle. With reduced motion everything rests in place.
 */
function titleArt(still: boolean) {
  const home = {
    id: 'title-home',
    name: '지구',
    kind: 'planet',
    color: '#4f86b8',
    radius: 1,
    mu: 1,
    position: { x: 0, y: 0 },
  } as Body;
  const moon = { ...home, id: 'title-moon', name: '달', color: '#a9a59a' } as Body;
  let planet: { r: number; image: HTMLCanvasElement } | undefined;
  /** The planet is painted once per size (its art does not change). */
  const planetImage = (r: number) => {
    if (planet && Math.abs(planet.r - r) < 1) return planet.image;
    const image = document.createElement('canvas'),
      d = Math.min(devicePixelRatio, 2);
    image.width = image.height = Math.ceil(r * 2.2 * d);
    const g = image.getContext('2d')!;
    g.scale(d, d);
    g.translate(r * 1.1, r * 1.1);
    paintBody(g, home, r);
    planet = { r, image };
    return image;
  };
  const twinkles = Array.from({ length: 26 }, (_, i) => ({
    x: (Math.sin(i * 12.9898) * 43758.5453) % 1,
    y: (Math.sin(i * 78.233) * 12345.678) % 1,
    phase: i * 1.7,
    speed: 0.6 + (i % 5) * 0.25,
  }));
  const PERIOD = 9; // seconds per lap: the rocket comes round often
  const TILT = (-14 * Math.PI) / 180;
  return (ctx: CanvasRenderingContext2D, w: number, h: number, now: number) => {
    const t = still ? 0 : now;
    // Twinkling stars over the painted sky.
    for (const s of twinkles) {
      const a = 0.35 + 0.65 * Math.max(0, Math.sin(t * s.speed + s.phase));
      ctx.fillStyle = `rgba(255,248,226,${(still ? 0.7 : a).toFixed(3)})`;
      const x = Math.abs(s.x) * w,
        y = Math.abs(s.y) * h * 0.8;
      ctx.fillRect(x - 1, y - 1, 2, 2);
      if (a > 0.85) {
        ctx.fillRect(x - 3, y - 0.5, 6, 1);
        ctx.fillRect(x - 0.5, y - 3, 1, 6);
      }
    }
    // The whole planet on the right, its orbit seen a little from above: a flat ring the
    // rocket rides round, in front of the planet on the near side and behind it on the far.
    const r = Math.max(90, Math.min(h * 0.3, w * 0.2)),
      cx = Math.min(w * 0.68, w - r * 1.8),
      cy = h * 0.56;
    const orbit = { rx: r * 1.6, ry: r * 0.6 };
    const at = (u: number) => {
      const x = Math.cos(u) * orbit.rx,
        y = Math.sin(u) * orbit.ry;
      return {
        x: cx + x * Math.cos(TILT) - y * Math.sin(TILT),
        y: cy + x * Math.sin(TILT) + y * Math.cos(TILT),
        // In front of the planet on the near (lower) half of the ring.
        front: Math.sin(u) > 0,
      };
    };
    // The moon, slow and far, on its own ring.
    // The moon keeps to the upper right of the planet, drifting a little on its far ring.
    const mu = -0.95 + (still ? 0 : Math.sin(t * 0.04) * 0.3);
    const moonAt = { x: cx + Math.cos(mu) * r * 2.1, y: cy + Math.sin(mu) * r * 1.6 };
    ctx.save();
    ctx.translate(moonAt.x, moonAt.y);
    paintBody(ctx, moon, Math.max(10, r * 0.16));
    ctx.restore();
    // The orbit, dashes drifting along it, drawn in two halves: the far half before the
    // planet (hidden behind it), the near half after (in front of it).
    const ring = (from: number, to: number) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(TILT);
      ctx.setLineDash([7, 9]);
      // Both halves count their dashes from the same point, so they meet without a seam.
      ctx.lineDashOffset = (still ? 0 : -t * 14) + from * ((orbit.rx + orbit.ry) / 2);
      ctx.strokeStyle = 'rgba(242,181,74,.45)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(0, 0, orbit.rx, orbit.ry, 0, from, to);
      ctx.stroke();
      ctx.restore();
    };
    // Counter-clockwise on screen: the angle falls with time.
    const u = still ? -2.2 : -((t / PERIOD) * Math.PI * 2) - 2.2;
    const rocket = at(u);
    const ahead = at(u - 0.01);
    const heading = Math.atan2(ahead.y - rocket.y, ahead.x - rocket.x);
    // The trail: the last stretch of the ring it flew, fading out; each dot drawn on its own
    // side of the planet, so the trail passes behind it as the rocket does.
    const trail = (front: boolean) => {
      for (let i = 1; i <= 24; i++) {
        const p = at(u + i * 0.025);
        if (p.front !== front) continue;
        ctx.fillStyle = `rgba(255,190,90,${(0.5 * (1 - i / 24)).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 2.6 * (1 - i / 30), 0, Math.PI * 2);
        ctx.fill();
      }
    };
    const drawRocket = () => {
      const hull = hullSize(2);
      // A little smaller on the far side of the ring, growing smoothly as it comes round
      // (sin u runs from -1 at the far side to 1 at the near side).
      const depth = 0.9 + 0.1 * Math.sin(u);
      const zoom = (Math.max(48, Math.min(78, r * 0.3)) * depth) / hull.length;
      ctx.save();
      ctx.translate(rocket.x, rocket.y);
      ctx.rotate(heading);
      ctx.translate((-hull.length * zoom) / 2, 0);
      // The in-flight exhaust, at a low steady thrust; resting with reduced motion.
      if (!still) {
        ctx.save();
        ctx.scale(depth, depth);
        paintExhaust(ctx, 0.35, 150, t);
        ctx.restore();
      }
      paintRocket(ctx, 2, 0, false, zoom);
      ctx.restore();
    };
    ring(Math.PI, Math.PI * 2);
    trail(false);
    if (!rocket.front) drawRocket();
    const image = planetImage(r);
    ctx.drawImage(image, cx - r * 1.1, cy - r * 1.1, r * 2.2, r * 2.2);
    ring(0, Math.PI);
    trail(true);
    if (rocket.front) drawRocket();
  };
}
