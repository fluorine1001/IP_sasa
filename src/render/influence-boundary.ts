import { influenceField, bodyPosition, bodyAcceleration } from '../world/celestial';
import type { Stage } from '../world/types';
import { toWorld, toScreen, type Camera } from './camera';
import { palette } from '../ui/palette';

type Segment = [number, number, number, number];
let cache: { key: string; lines: Segment[] } | undefined;
/** Coarse marching cells sample the actual selector, never an assumed circle. */
export function influenceBoundary(
  stage: Stage,
  time: number,
  camera: Camera,
  w: number,
  h: number,
) {
  const key = JSON.stringify([
    camera,
    w,
    h,
    stage.bodies.map((b) => {
      const p = toScreen(bodyPosition(stage, b, time), camera, w, h);
      const a = bodyAcceleration(stage, b, time);
      return [
        b.id,
        b.mu,
        b.radius,
        Math.round(p.x / 2),
        Math.round(p.y / 2),
        a.x.toFixed(4),
        a.y.toFixed(4),
      ];
    }),
  ]);
  if (cache?.key === key) return cache.lines;
  const field = influenceField(stage, time);
  const n = 36,
    nx = Math.ceil(w / n),
    ny = Math.ceil(h / n);
  const sample = (x: number, y: number) => field(toWorld({ x, y }, camera, w, h))?.body.id;
  const grid = Array.from({ length: ny + 1 }, (_, y) =>
    Array.from({ length: nx + 1 }, (_, x) => sample(x * n, y * n)),
  );
  const lines: Segment[] = [];
  for (let y = 0; y < ny; y++)
    for (let x = 0; x < nx; x++) {
      const corners = [
        [x * n, y * n],
        [(x + 1) * n, y * n],
        [(x + 1) * n, (y + 1) * n],
        [x * n, (y + 1) * n],
      ];
      const ids = [grid[y][x], grid[y][x + 1], grid[y + 1][x + 1], grid[y + 1][x]];
      const hits: number[][] = [];
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4;
        if (ids[i] === ids[j]) continue;
        let a = corners[i],
          b = corners[j];
        for (let k = 0; k < 5; k++) {
          const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
          if (sample(m[0], m[1]) === ids[i]) a = m;
          else b = m;
        }
        hits.push([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
      }
      if (hits.length === 2) lines.push([hits[0][0], hits[0][1], hits[1][0], hits[1][1]]);
      else for (const p of hits) lines.push([p[0], p[1], (x + 0.5) * n, (y + 0.5) * n]);
    }
  cache = { key, lines };
  return lines;
}
export function paintInfluenceBoundary(
  ctx: CanvasRenderingContext2D,
  stage: Stage,
  time: number,
  camera: Camera,
  w: number,
  h: number,
) {
  if (stage.bodies.filter((b) => b.mu > 0).length < 2) return;
  ctx.save();
  ctx.strokeStyle = palette.sky400;
  ctx.globalAlpha = 0.18;
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 6]);
  ctx.beginPath();
  for (const [x, y, u, v] of influenceBoundary(stage, time, camera, w, h)) {
    ctx.moveTo(x, y);
    ctx.lineTo(u, v);
  }
  ctx.stroke();
  ctx.restore();
}
