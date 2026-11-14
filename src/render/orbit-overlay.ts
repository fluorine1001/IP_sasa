import { twoBodyPath } from '../world/aim';
import { bodyVelocity } from '../world/celestial';
import type { Stage } from '../world/types';
import type { Vec } from '../physics/vector';
/* Draws the orbit calculator's conics: a thin dashed curve from the craft forward,
 * periapsis/apoapsis ticks with their altitudes, and the surface crossing if any.
 * Sky blue = the current/recorded state; amber = a planned push applied to it. */
import { conicPoint, type Conic } from '../world/conic';
import { toScreen, type Camera } from './camera';
import { haloText, leaderLabel } from './annotate';
import { palette } from '../ui/palette';

export type OrbitSketch = {
  conic: Conic;
  tone: 'live' | 'plan';
  label?: string;
  /** Aiming calculator: the closest point to a target and where the target is then. */
  approach?: {
    craft: { x: number; y: number };
    target: { x: number; y: number };
    text: string;
    inside: boolean;
  };
};

const paths = new Map<string, { points: Vec[]; clipped: boolean; peri?: Vec; apo?: Vec }>();
function boundedPath(c: Conic, stage: Stage) {
  stage = c.world ?? stage;
  const time = c.time ?? 0;
  const velocity = bodyVelocity(stage, c.body, time);
  const start = {
    position: { x: c.focus.x + c.r.x, y: c.focus.y + c.r.y },
    velocity: { x: velocity.x + c.v.x, y: velocity.y + c.v.y },
    time,
  };
  const key = JSON.stringify([start, c.body.id, stage.bodies, stage.objects]);
  const previous = paths.get(key);
  if (previous) return previous;
  const path = twoBodyPath(stage, start, time + Math.min(c.period ?? 60, 120));
  const samples = path
    ? Array.from({ length: 241 }, (_, i) => {
        const t = time + ((path.end - time) * i) / 240;
        return { time: t, ...path.at(t) };
      })
    : [];
  const extremum = (sign: number): Vec | undefined => {
    if (!path || samples.length < 3) return;
    let best = 0;
    for (let i = 1; i < samples.length; i++)
      if (sign * samples[i].height < sign * samples[best].height) best = i;
    if (best === 0 || best === samples.length - 1) return;
    let lo = samples[best - 1].time,
      hi = samples[best + 1].time;
    for (let i = 0; i < 30; i++) {
      const a = lo + (hi - lo) / 3,
        b = hi - (hi - lo) / 3;
      if (sign * path.at(a).height < sign * path.at(b).height) hi = b;
      else lo = a;
    }
    return path.at((lo + hi) / 2).position;
  };
  const result = {
    points: samples.map((s) => s.position),
    clipped: !path || !!path.boundary,
    peri: extremum(1),
    apo: extremum(-1),
  };
  paths.set(key, result);
  if (paths.size > 24) paths.delete(paths.keys().next().value!);
  return result;
}
export function drawOrbitSketches(
  ctx: CanvasRenderingContext2D,
  sketches: OrbitSketch[],
  camera: Camera,
  w: number,
  h: number,
  stage: Stage,
) {
  const screen = (p: { x: number; y: number }) => toScreen(p, camera, w, h);
  for (const { conic: c, tone, label, approach } of sketches) {
    const color = tone === 'plan' ? palette.amber400 : palette.sky400;
    if (Math.abs(c.h) < 1e-9) continue;
    const bounded = boundedPath(c, stage),
      path = bounded.points;
    if (path.length < 2) continue;
    ctx.save();
    ctx.lineWidth = 1.5;
    ctx.setLineDash(tone === 'plan' ? [8, 5] : [3, 4]);
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    path.forEach((p, i) => {
      const s = screen(p);
      if (i) ctx.lineTo(s.x, s.y);
      else ctx.moveTo(s.x, s.y);
    });
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    const focus = screen(c.focus);
    const tag = (p: { x: number; y: number }, text: string, fill: string) =>
      leaderLabel(ctx, screen(p), text, fill, focus);
    const alt = (r: number) => (r - c.body.radius).toFixed(2);
    const onScreen = (p: { x: number; y: number }) => {
      const s = screen(p);
      return s.x > -40 && s.y > -40 && s.x < w + 40 && s.y < h + 40;
    };
    // Skip a tag sitting on the craft itself: the craft's own sprite says where it is.
    const craft = screen(conicPoint(c, c.nu));
    const clear = (p: { x: number; y: number }) => {
      const s = screen(p);
      return onScreen(p) && Math.hypot(s.x - craft.x, s.y - craft.y) > 28;
    };
    if (!bounded.clipped && c.e > 0.01 && c.impactNu === undefined && !c.periapsisPassed) {
      const pe = bounded.peri;
      if (pe && clear(pe)) tag(pe, `근점 ${alt(c.periapsis)}`, color);
    }
    if (!bounded.clipped && c.bound && c.e > 0.01) {
      const ap = bounded.apo;
      if (ap && clear(ap)) tag(ap, `원점 ${alt(c.apoapsis)}`, color);
    }
    if (label) {
      const at = screen(path[Math.min(path.length - 1, 18)]);
      haloText(ctx, label, { x: at.x + 8, y: at.y - 12 }, color);
    }
    const ap = sketches.find((s) => s.conic === c)?.approach;
    if (ap) {
      const a = screen(ap.craft),
        b = screen(ap.target);
      ctx.strokeStyle = ap.inside ? palette.green400 : color;
      ctx.lineWidth = 1.25;
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(a.x, a.y, 4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(b.x, b.y, 3, 0, Math.PI * 2);
      ctx.stroke();
      leaderLabel(ctx, a, ap.text, ap.inside ? palette.green400 : color, b);
    }
    ctx.restore();
  }
}
