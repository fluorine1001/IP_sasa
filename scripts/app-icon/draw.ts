// The app icon: leaving the Earth for the Moon (drawn, then mirrored, inside a white border). Drawn with the game's own art (the painted
// bodies, the night sky, the flight rocket sprite and its exhaust) so it matches the game.
// One upward-bulging arc runs from the Earth's surface to the Moon's: the part already flown
// trails out of the exhaust and fades toward the Earth, the planned part continues ahead of
// the nose as amber dashes, as planned paths are drawn in the game. Light comes from the
// upper left. render.mjs writes desktop/icon.png and desktop/icon.ico from this drawing.
import { paintBody } from '../../src/render/body-art';
import { paintExhaust } from '../../src/render/exhaust';
import { glow } from '../../src/render/ink';
import { paintRocket } from '../../src/render/rocket-sprite';
import { backdrop, setRenderOptions } from '../../src/render/world';
import { hullSize } from '../../src/world/hull';
import type { Body } from '../../src/world/types';

const S = 1024;
const MARGIN = 44;
const CORNER = 196;
const LIGHT = Math.atan2(-1, -1);
const EARTH = { x: 190, y: 850, r: 300 };
const MOON = { x: 820, y: 240, r: 120 };
const ROCKET = 200;

type Ctx = CanvasRenderingContext2D;

function tile(ctx: Ctx, inset = 0) {
  ctx.beginPath();
  ctx.roundRect(
    MARGIN + inset,
    MARGIN + inset,
    S - 2 * (MARGIN + inset),
    S - 2 * (MARGIN + inset),
    CORNER - inset,
  );
}
function paint(ctx: Ctx, name: string, kind: Body['kind'], color: string, b: typeof EARTH) {
  ctx.save();
  ctx.translate(b.x, b.y);
  paintBody(
    ctx,
    {
      id: 'tv-' + name, // the seed that gives the chosen islands and craters
      name,
      kind,
      color,
      radius: 1,
      mu: 1,
      position: { x: 0, y: 0 },
    } as Body,
    b.r,
  );
  ctx.restore();
}
/** Night side away from the light, and a lit rim on the side facing it. */
function lightBody(ctx: Ctx, b: typeof EARTH, shadow: number, rimColor: string, rimWidth: number) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
  ctx.clip();
  const dx = -Math.cos(LIGHT) * b.r * 0.42;
  const dy = -Math.sin(LIGHT) * b.r * 0.42;
  const g = ctx.createRadialGradient(
    b.x - dx * 1.2,
    b.y - dy * 1.2,
    b.r * 0.55,
    b.x - dx * 0.6,
    b.y - dy * 0.6,
    b.r * 1.25,
  );
  g.addColorStop(0, 'rgba(8,10,30,0)');
  g.addColorStop(1, `rgba(8,10,30,${shadow})`);
  ctx.fillStyle = g;
  ctx.fillRect(b.x - b.r, b.y - b.r, 2 * b.r, 2 * b.r);
  ctx.restore();
  ctx.save();
  ctx.strokeStyle = rimColor;
  ctx.lineWidth = rimWidth;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(b.x, b.y, b.r - rimWidth / 2, LIGHT - 1, LIGHT + 1);
  ctx.stroke();
  ctx.restore();
}
function nebula(ctx: Ctx) {
  for (const [x, y, rx, ry, a] of [
    [300, 300, 360, 230, 0.32],
    [420, 200, 220, 140, 0.18],
    [180, 420, 200, 150, 0.16],
  ]) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-0.5);
    ctx.scale(1, ry / rx);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
    g.addColorStop(0, `rgba(96,58,150,${a})`);
    g.addColorStop(1, 'rgba(96,58,150,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}
function sparkles(ctx: Ctx) {
  ctx.fillStyle = '#f3e9c8';
  for (const [x, y, k] of [
    [560, 170, 7],
    [880, 520, 6],
    [330, 250, 5],
    [640, 760, 5],
    [900, 760, 4],
  ]) {
    ctx.beginPath();
    ctx.moveTo(x, y - k * 1.6);
    ctx.lineTo(x + k * 0.35, y - k * 0.35);
    ctx.lineTo(x + k * 1.6, y);
    ctx.lineTo(x + k * 0.35, y + k * 0.35);
    ctx.lineTo(x, y + k * 1.6);
    ctx.lineTo(x - k * 0.35, y + k * 0.35);
    ctx.lineTo(x - k * 1.6, y);
    ctx.lineTo(x - k * 0.35, y - k * 0.35);
    ctx.closePath();
    ctx.fill();
  }
}
/** The flight sprite (two stages and the capsule), centred at (x, y), nose along `heading`. */
function rocket(ctx: Ctx, x: number, y: number, heading: number, len: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(heading);
  ctx.translate(-len / 2, 0);
  ctx.save();
  ctx.scale(len / 160, len / 160);
  paintExhaust(ctx, 1, 150, 0.3, true);
  ctx.restore();
  paintRocket(ctx, 2, 0, false, len / hullSize(2).length, false);
  ctx.restore();
}

/** The scene inside the tile, as first drawn (Earth low left, Moon high right). */
function scene(ctx: Ctx) {
  ctx.clearRect(0, 0, S, S);
  ctx.save();
  tile(ctx);
  ctx.clip();
  setRenderOptions({ scale: 1, effects: 'low' });
  backdrop(ctx, S, S, { x: 0, y: 0, zoom: 1 } as never);
  nebula(ctx);
  sparkles(ctx);
  paint(ctx, '지구', 'planet', '#4f86b8', EARTH);
  lightBody(ctx, EARTH, 0.55, 'rgba(173,224,247,.85)', 12);
  paint(ctx, '달', 'moon', '#a9a59a', MOON);
  lightBody(ctx, MOON, 0.6, 'rgba(255,248,230,.6)', 7);

  // The arc between the two surfaces, sampled finely.
  const from = [360, 640];
  const bend = [470, 290];
  const to = [720, 280];
  const N = 2000;
  const pts = Array.from({ length: N + 1 }, (_, i) => {
    const t = i / N;
    const u = 1 - t;
    return [
      u * u * from[0] + 2 * u * t * bend[0] + t * t * to[0],
      u * u * from[1] + 2 * u * t * bend[1] + t * t * to[1],
    ];
  });
  const i0 = Math.max(
    0,
    pts.findIndex(([x, y]) => Math.hypot(x - EARTH.x, y - EARTH.y) >= EARTH.r),
  );
  const found = pts.findIndex(([x, y]) => Math.hypot(x - MOON.x, y - MOON.y) <= MOON.r);
  const i1 = found < 0 ? N : found;
  const acc = [0];
  for (let i = i0 + 1; i <= i1; i++)
    acc.push(
      acc[acc.length - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]),
    );
  const at = (length: number) =>
    i0 +
    Math.max(
      0,
      acc.findIndex((a) => a >= length),
    );
  const middle = acc[acc.length - 1] / 2;
  const tailAt = at(middle - ROCKET * 0.53);
  const noseAt = at(middle + ROCKET * 0.53);
  const dashFrom = at(middle + ROCKET * 0.53 + 26);
  const [tx, ty] = pts[tailAt];
  const [nx, ny] = pts[noseAt];
  const heading = Math.atan2(ny - ty, nx - tx);

  // Flown: out of the exhaust, thinning and cooling toward the Earth.
  const flown = pts.slice(i0, tailAt + 1);
  ctx.lineCap = 'round';
  for (let k = 1; k < flown.length; k += 2) {
    const f = k / flown.length;
    const next = flown[Math.min(k + 1, flown.length - 1)];
    ctx.strokeStyle = `rgba(255,${Math.round(150 + 90 * (1 - f))},${Math.round(60 + 120 * (1 - f))},${0.1 + 0.75 * f})`;
    ctx.lineWidth = 6 + 22 * f;
    ctx.beginPath();
    ctx.moveTo(flown[k - 1][0], flown[k - 1][1]);
    ctx.lineTo(next[0], next[1]);
    ctx.stroke();
  }
  // Planned: amber dashes from just ahead of the nose to the Moon, with a dark edge.
  for (const [width, color] of [
    [28, 'rgba(8,10,30,.55)'],
    [18, 'rgba(255,190,61,.97)'],
  ] as const) {
    ctx.save();
    ctx.setLineDash([29, 25]);
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.moveTo(pts[dashFrom][0], pts[dashFrom][1]);
    for (let i = dashFrom + 1; i <= i1; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.stroke();
    ctx.restore();
  }
  glow(ctx, tx, ty, ROCKET * 0.5, 'rgba(255,170,60,.5)');
  rocket(
    ctx,
    (tx + nx) / 2 + Math.cos(heading) * ROCKET * 0.03,
    (ty + ny) / 2 + Math.sin(heading) * ROCKET * 0.03,
    heading,
    ROCKET,
  );
  ctx.restore();
}

export function drawIcon(ctx: Ctx) {
  // Mirrored left to right (2026-12-02): Earth low right, Moon high left, the rocket flying
  // leftward. The light, drawn with the scene, mirrors with it (from the upper right).
  const art = document.createElement('canvas');
  art.width = art.height = S;
  scene(art.getContext('2d')!);
  ctx.clearRect(0, 0, S, S);
  ctx.save();
  ctx.translate(S, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(art, 0, 0);
  ctx.restore();

  // A white border outside the tile, a dark ink line on its inner edge, a faint inner rim.
  tile(ctx, -9);
  ctx.lineWidth = 18;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
  tile(ctx, 3);
  ctx.lineWidth = 8;
  ctx.strokeStyle = '#0b0e20';
  ctx.stroke();
  tile(ctx, 14);
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(255,255,255,.10)';
  ctx.stroke();
}

const canvas = document.getElementById('icon') as HTMLCanvasElement | null;
if (canvas) drawIcon(canvas.getContext('2d')!);
/** PNG data (base64) of the icon at each size, smoothed down from the full drawing. */
(window as unknown as { iconSizes: (sizes: number[]) => string[] }).iconSizes = (sizes) =>
  sizes.map((size) => {
    const small = document.createElement('canvas');
    small.width = small.height = size;
    const c = small.getContext('2d')!;
    c.imageSmoothingQuality = 'high';
    let source: HTMLCanvasElement = canvas!;
    // Halve in steps so small sizes stay crisp.
    while (source.width / 2 >= size) {
      const half = document.createElement('canvas');
      half.width = half.height = source.width / 2;
      const h = half.getContext('2d')!;
      h.imageSmoothingQuality = 'high';
      h.drawImage(source, 0, 0, half.width, half.height);
      source = half;
    }
    c.drawImage(source, 0, 0, size, size);
    return small.toDataURL('image/png').split(',')[1];
  });
document.title = 'ready';
