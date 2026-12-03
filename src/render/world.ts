import { claimLabel, hairArrow, haloText, leaderLabel, resetLabels } from './annotate';
import { palette } from '../ui/palette';
import { canvasFont } from './fonts';
import { drawOrbitSketches, type OrbitSketch } from './orbit-overlay';
import { paintRocket } from './rocket-sprite';
import { paintLaunchPad } from './launch-pad';
import { paintCraftLocator } from './craft-locator';
import { paintGoalRegion } from './goal-region';
import { paintBody } from './body-art';
import { blob, seeded } from './ink';
import { paintBeacon, paintDebris, paintMachine } from './object-art';
import { drawBurnHandles, type BurnHandle } from './burn-handle';
import { paintMarker } from './goal-marker';
import { paintExhaust, puff } from './exhaust';
import { paintPush, paintPushMarks, recentPushes } from './push-effect';
import { hullSize, craftScale } from '../world/hull';
import { physicalRadius } from '../world/contact';
import { impactDirection } from '../world/impact';
import { surfaceLaunch } from '../world/launch.ts';
import { bodyPosition, bodyVelocity, objectPosition } from '../world/celestial.ts';
import { add, scale, length, sub, type Vec } from '../physics/vector.ts';
import type { Body, RoutePlan, Run, Stage } from '../world/types.ts';
import { toScreen, type Camera } from './camera.ts';
export type DrawState = {
  stage: Stage;
  /** Screen boxes (CSS px) covered by panels: map labels keep out of them. */
  labelKeepOut?: { x0: number; y0: number; x1: number; y1: number }[];
  camera: Camera;
  replay?: boolean;
  reducedMotion?: boolean;
  run?: Run;
  history?: Run['trail'];
  histories?: Run['trail'][];
  historyLabel?: string;
  selectedHistory?: boolean;
  historyLabels?: string[];
  replayTime?: number;
  divergence?: { position: Vec; time: number };
  plan?: RoutePlan;
  grid?: boolean;
  trails?: boolean;
  selected?: Set<string>;
  /** Editor-only transparent paint pass; leaves saved layer order and physical references intact. */
  layer?: { kind: 'only' | 'except'; ids: ReadonlySet<string> };
  hideMarkerHandles?: boolean;
  tool?: string;
  time?: number;
  controlledId?: string;
  thrust?: Vec;
  observations?: import('../world/types').Observation[];
  /** Orbit calculator conics, drawn under the craft. */
  orbits?: OrbitSketch[];
  /** Planned speed changes the player can drag on the map. */
  burnHandles?: { handles: BurnHandle[]; pxPerDv: number };
  /** The open reservation's trigger distance as a ring to drag ("높이까지 내려오면",
   * "목표에 다가가면"): a dashed circle at that distance from what it is measured from. */
  triggerRing?: { centre: Vec; radius: number; label: string; active?: boolean };
  /** The chosen time on the last flight's record: which way the nose pointed there. */
  recordNose?: { position: Vec; direction: Vec };
  /** Seconds (wall clock) since the craft touched down: a short puff of dust. */
  touchdownAge?: number;
  /** While a chip is placed or moved: where the craft was at that time in the last flight. */
  hoverCraft?: { position: Vec; label: string };
  /**
   * The reservation being edited, shown on the map at its moment: a ghost of the rocket
   * after the change (pointing, flame, a dropped stage) beside how it was before. Not a
   * path: only what the change does at that instant.
   */
  effectGhost?: {
    position: Vec;
    before: Vec;
    after: Vec;
    count: number;
    firstPart: number;
    throttle: number;
    separate: boolean;
    label: string;
  };
  /** Last flight's closest pass to a missed target. */
  miss?: { craft: Vec; target: Vec; text: string };
};
const LABEL_FONT = canvasFont(15, 'bold');
/** A filled label plate centred on x, top edge at y: names stay legible over any terrain. */
function nameTag(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  fill: string,
  ink: string,
) {
  const half = ctx.measureText(text).width / 2 + 7;
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.roundRect(x - half, y, half * 2, 22, 5);
  ctx.fill();
  ctx.fillStyle = ink;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(text, x, y + 16);
  claimLabel(ctx, x - half, y, x + half, y + 22);
}
/** Settings · 화면: rendering resolution share and effect level. */
let renderScale = 1,
  effects: 'high' | 'low' = 'high';
export function setRenderOptions(o: { scale: number; effects: 'high' | 'low' }) {
  renderScale = Math.max(0.5, Math.min(1.5, o.scale));
  effects = o.effects;
}
export function prepare(canvas: HTMLCanvasElement) {
  const r = canvas.getBoundingClientRect(),
    d = Math.max(0.5, Math.min(devicePixelRatio, 2) * renderScale),
    w = Math.round(r.width * d),
    h = Math.round(r.height * d);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(d, 0, 0, d, 0, 0);
  return { ctx, w: r.width, h: r.height };
}
/** The painted sky, rendered once per size: deep indigo, soft cloud banks, grain. */
let sky: { w: number; h: number; canvas: HTMLCanvasElement } | undefined;
function skyTexture(w: number, h: number) {
  if (sky && sky.w === w && sky.h === h) return sky.canvas;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#121735';
  g.fillRect(0, 0, w, h);
  const rand = seeded('sky');
  // Cloud banks: overlapping flat blobs at low opacity, like brushed paint.
  for (const [cx, cy, s, col] of [
    [0.78, 0.22, 0.42, '#3b2b6e'],
    [0.62, 0.35, 0.3, '#47306f'],
    [0.14, 0.82, 0.38, '#1f4a66'],
    [0.3, 0.92, 0.28, '#2a3d6e'],
  ] as const)
    for (let i = 0; i < 9; i++) {
      g.globalAlpha = 0.09;
      g.fillStyle = col;
      blob(
        g,
        w * (cx + (rand() - 0.5) * s * 0.8),
        h * (cy + (rand() - 0.5) * s * 0.6),
        w * s * (0.25 + rand() * 0.3),
        w * s * (0.15 + rand() * 0.2),
        rand,
      );
      g.fill();
    }
  g.globalAlpha = 1;
  // Fine paper grain, not blotches: tiny specks at a fixed size.
  for (let i = 0; i < (w * h) / 900; i++) {
    g.fillStyle = rand() < 0.5 ? '#ffffff' : '#000000';
    g.globalAlpha = 0.035;
    g.fillRect(rand() * w, rand() * h, 1.5, 1.5);
  }
  g.globalAlpha = 1;
  sky = { w, h, canvas };
  return canvas;
}
export function backdrop(ctx: CanvasRenderingContext2D, w: number, h: number, c: Camera) {
  if (effects === 'low') {
    // Light mode: a flat night sky and a third of the stars.
    ctx.fillStyle = '#141a3c';
    ctx.fillRect(0, 0, w, h);
  } else ctx.drawImage(skyTexture(w, h), 0, 0, w, h);
  for (let i = 0; i < (effects === 'low' ? 60 : 170); i++) {
    const x = (((i * 7919.13 - c.x * 3) % w) + w) % w,
      y = (((i * i * 71.73 + c.y * 3) % h) + h) % h;
    if (i % 9 === 0) {
      // A few bright stars as small four-point sparkles.
      const k = 2.6;
      ctx.fillStyle = '#f3e9c8';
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
      continue;
    }
    ctx.fillStyle = i % 3 === 0 ? '#b8b0d8' : '#5d6198';
    ctx.beginPath();
    ctx.arc(x, y, i % 3 === 0 ? 1.2 : 0.9, 0, 7);
    ctx.fill();
  }
}
export function drawWorld(canvas: HTMLCanvasElement, s: DrawState) {
  const { ctx, w, h } = prepare(canvas),
    c = s.camera,
    t = s.run?.time ?? s.time ?? 0,
    screen = (p: Vec) => toScreen(p, c, w, h);
  const foreground = s.layer?.kind === 'only';
  const visible = (id: string) =>
    !s.layer || (s.layer.kind === 'only' ? s.layer.ids.has(id) : !s.layer.ids.has(id));
  if (!foreground) {
    // Labels this frame keep off each other and off every body's disc.
    const m = ctx.getTransform();
    resetLabels(
      s.stage.bodies
        .filter((b) => b.kind !== 'barycenter')
        .map((b) => {
          const p = m.transformPoint(screen(bodyPosition(s.stage, b, t)));
          return { x: p.x, y: p.y, r: b.radius * c.zoom * m.a + 2 };
        }),
      [
        // The canvas edges and the panels over it.
        { x0: -1e5, y0: -1e5, x1: 0, y1: 1e5 },
        { x0: w, y0: -1e5, x1: 1e5, y1: 1e5 },
        { x0: -1e5, y0: -1e5, x1: 1e5, y1: 0 },
        { x0: -1e5, y0: h, x1: 1e5, y1: 1e5 },
        ...(s.labelKeepOut ?? []),
      ].map((b) => {
        const a = m.transformPoint({ x: b.x0, y: b.y0 }),
          z = m.transformPoint({ x: b.x1, y: b.y1 });
        return { x0: a.x, y0: a.y, x1: z.x, y1: z.y };
      }),
    );
    // Body name plates are drawn later but placed first: reserve them now.
    ctx.save();
    ctx.font = LABEL_FONT;
    for (const b of s.stage.bodies) {
      if (b.kind === 'barycenter' || !visible(b.id)) continue;
      const p = screen(bodyPosition(s.stage, b, t)),
        half = ctx.measureText(b.name).width / 2 + 7,
        top = p.y + b.radius * c.zoom + 8;
      claimLabel(ctx, p.x - half, top, p.x + half, top + 22);
    }
    ctx.restore();
    backdrop(ctx, w, h, c);
  }
  if (s.divergence && !foreground) {
    const p = screen(s.divergence.position);
    ctx.save();
    ctx.fillStyle = '#f6d28b';
    ctx.strokeStyle = '#10252d';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.font = canvasFont(15);
    ctx.fillText('갈라짐', p.x + 10, p.y - 10);
    ctx.restore();
  }
  if (s.grid && !foreground) paintGrid(ctx, c, w, h);
  for (const g of s.stage.goals) {
    if (!visible(g.id)) continue;
    if (g.marker && g.marker.managed !== false) {
      paintMarker(
        ctx,
        s.stage,
        g,
        c,
        w,
        h,
        t,
        !!s.selected?.has(g.id),
        !!s.grid && !s.hideMarkerHandles,
        s.run,
      );
      continue;
    }
    if (!g.display) continue;
    const body = s.stage.bodies.find((b) => b.id === g.display!.targetId),
      object = s.stage.objects.find((o) => o.id === g.display!.targetId),
      centre = body
        ? bodyPosition(s.stage, body, t)
        : object
          ? objectPosition(s.stage, object, t)
          : g.position,
      p = screen(centre);
    const complete = !!s.run?.goals[g.id]?.complete;
    const gap = s.run ? length(sub(s.run.position, centre)) : -1;
    const inside =
      !!s.run && s.run.status === 'running' && gap >= g.display.min && gap <= g.display.max;
    paintGoalRegion(
      ctx,
      p.x,
      p.y,
      g.display.min * c.zoom,
      g.display.max * c.zoom,
      complete,
      inside,
    );
    // Name the zone on its outer edge so a dashed ring reads as "go here", not decoration.
    // Top of the ring first; when that is off screen, the first visible point along it.
    const edge = g.display.max * c.zoom;
    const spot =
      edge > 24
        ? [-90, -60, -120, -30, -150, 0, 180, 30, 150]
            .map((d) => ({
              x: p.x + Math.cos((d * Math.PI) / 180) * edge,
              y: p.y + Math.sin((d * Math.PI) / 180) * edge,
            }))
            // Clear of the corner buttons along the top edge.
            .find((q) => q.x > 60 && q.x < w - 60 && q.y > 90 && q.y < h * 0.62)
        : undefined;
    if (spot) {
      ctx.font = LABEL_FONT;
      ctx.textAlign = 'center';
      nameTag(
        ctx,
        complete ? '목표 ✓' : '목표',
        spot.x,
        spot.y - 26,
        complete ? '#6fbf73' : '#f2cf4a',
        '#0d171c',
      );
    }
  }

  if (!foreground) {
    const path = (points: Vec[], color: string, dashed = false) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = dashed ? 2 : 3;
      ctx.setLineDash(dashed ? [5, 8] : []);
      ctx.beginPath();
      points.forEach((p, i) => {
        const q = screen(p);
        if (i) ctx.lineTo(q.x, q.y);
        else ctx.moveTo(q.x, q.y);
      });
      ctx.stroke();
      ctx.setLineDash([]);
    };
    for (const [i, trail] of (s.histories ?? []).entries()) {
      if (!trail.length) continue;
      if (s.trails !== false)
        path(
          [
            s.stage.rocket ? trail[0].position : s.stage.spawn.position,
            ...trail.map((v) => v.position),
          ],
          ['#79c7d64d', '#b6a1de4d', '#d0cc764d'][i % 3],
          true,
        );
    }
    if (s.replayTime !== undefined)
      for (const [i, trail] of [s.history ?? [], ...(s.histories ?? [])].entries()) {
        if (!trail.length || s.replayTime > trail.at(-1)!.time) continue;
        const sample = trail.reduce((a, b) =>
          Math.abs(b.time - s.replayTime!) < Math.abs(a.time - s.replayTime!) ? b : a,
        );
        if (i === 0)
          for (const [id, position] of Object.entries(sample.targets ?? {})) {
            const target =
              s.stage.bodies.find((b) => b.id === id) ?? s.stage.objects.find((o) => o.id === id);
            if (!target) continue;
            const p = screen(position);
            ctx.strokeStyle = palette.n50 + '99';
            ctx.lineWidth = 1.25;
            ctx.setLineDash([3, 5]);
            ctx.beginPath();
            ctx.arc(p.x, p.y, Math.max(6, target.radius * c.zoom), 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);
          }
        // Where the craft was at this moment of a past flight: a plotted point, not a marker.
        const q = screen(sample.position);
        leaderLabel(
          ctx,
          q,
          i === 0 ? (s.historyLabel ?? '선택 기록') : (s.historyLabels?.[i - 1] ?? '기록'),
          i === 0 ? palette.n50 : palette.n300,
          { x: q.x - 1, y: q.y + 1 },
        );
      }
    if (s.history?.length && (s.selectedHistory || s.trails !== false))
      path(
        [
          s.stage.rocket ? s.history[0].position : s.stage.spawn.position,
          ...s.history.map((v) => v.position),
        ],
        s.selectedHistory ? '#83d8ff' : '#aab8ae55',
        true,
      );
    if (
      s.run &&
      s.trails !== false &&
      (!s.selectedHistory || s.run.status === 'running' || s.replay)
    )
      path(
        [
          s.stage.rocket
            ? (s.run.trail[0]?.position ?? s.stage.spawn.position)
            : s.stage.spawn.position,
          ...s.run.trail.map((v) => v.position),
        ],
        s.run.probe ? '#80cbd5' : '#f9b671',
      );
    const observedTrail = s.replay ? s.history : s.run?.trail;
    if (s.trails !== false) paintPushMarks(ctx, screen, s.run, s.stage, observedTrail);
    if (s.trails !== false && observedTrail) {
      ctx.lineWidth = 3;
      for (let i = 1; i < observedTrail.length; i++) {
        const load = observedTrail[i].load ?? 0;
        if (load < 0.5) continue;
        const a = screen(observedTrail[i - 1].position),
          b = screen(observedTrail[i].position);
        ctx.strokeStyle = load >= 1 ? '#ef6c5d' : '#f4c164';
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    }
  }
  if (!foreground) paintRails(ctx, s.stage, t, screen, c.zoom, visible);
  for (const b of s.stage.bodies) {
    if (b.kind === 'barycenter' || !visible(b.id)) continue;
    const p = screen(bodyPosition(s.stage, b, t)),
      r = b.radius * c.zoom;
    ctx.save();
    ctx.translate(p.x, p.y);
    if (b.atmosphere) {
      // Thinning haze: densest at the ground, gone at the top of the atmosphere.
      const top = (b.radius + b.atmosphere.height) * c.zoom;
      const haze = ctx.createRadialGradient(0, 0, r, 0, 0, top);
      haze.addColorStop(0, '#7fb7d44d');
      haze.addColorStop(0.55, '#7fb7d41f');
      haze.addColorStop(1, '#7fb7d400');
      ctx.fillStyle = haze;
      ctx.beginPath();
      ctx.arc(0, 0, top, 0, 7);
      ctx.fill();
    }
    if (b.kind === 'black-hole') {
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 1.95, r * 0.55, -0.3, Math.PI, Math.PI * 2);
      ctx.strokeStyle = '#2b201a';
      ctx.lineWidth = r * 0.34;
      ctx.stroke();
      ctx.strokeStyle = '#b4552f';
      ctx.lineWidth = r * 0.24;
      ctx.stroke();
    }
    paintBody(ctx, b, r);
    if (s.selected?.has(b.id)) {
      ctx.strokeStyle = '#ffce70';
      ctx.lineWidth = 3;
      ctx.strokeRect(-r - 8, -r - 8, 2 * r + 16, 2 * r + 16);
    }
    ctx.font = LABEL_FONT;
    ctx.textAlign = 'center';
    if (s.selected?.has(b.id)) {
      // Cover the old layer's coincident label as well as its body.
      const half = ctx.measureText(b.name).width / 2 + 6;
      ctx.fillStyle = '#142b35';
      ctx.beginPath();
      ctx.roundRect(-half, r + 8, half * 2, 21, 4);
      ctx.fill();
    }
    nameTag(ctx, b.name, 0, r + 8, '#2b2950f0', '#ffffff');
    if (b.kind === 'black-hole') {
      // Accretion disc: a flat ochre band with an ink edge, its near half over the hole.
      const disc = (from: number, to: number) => {
        ctx.beginPath();
        ctx.ellipse(0, 0, r * 1.95, r * 0.55, -0.3, from, to);
        ctx.lineCap = 'round';
        ctx.strokeStyle = '#2b201a';
        ctx.lineWidth = r * 0.34;
        ctx.stroke();
        ctx.strokeStyle = '#d99b2e';
        ctx.lineWidth = r * 0.24;
        ctx.stroke();
        ctx.strokeStyle = '#f2c766';
        ctx.lineWidth = r * 0.07;
        ctx.stroke();
      };
      disc(0, Math.PI);
    }
    ctx.restore();
    // Point to a body only when none of it is on screen (a disc at the edge is seen).
    const seen = b.radius * c.zoom;
    if (p.x < -seen || p.x > w + seen || p.y < -seen || p.y > h + seen) {
      const x = Math.max(40, Math.min(w - 40, p.x)),
        y = Math.max(Math.min(55, h / 2), Math.min(Math.max(55, h - 180), p.y));
      ctx.fillStyle = '#d7d5a0';
      ctx.font = canvasFont(15, 'bold');
      ctx.textAlign = 'center';
      ctx.fillText(`◇ ${b.name}`, x, y);
    }
  }
  for (const o of s.stage.objects) {
    if (!visible(o.id)) continue;
    if (o.kind === 'path') {
      ctx.strokeStyle = '#c3be8d20';
      ctx.lineWidth = Math.max(2, o.radius * c.zoom * 2);
      ctx.beginPath();
      o.points?.forEach((v, i) => {
        const p = screen(add(o.position, v));
        if (i) ctx.lineTo(p.x, p.y);
        else ctx.moveTo(p.x, p.y);
      });
      ctx.stroke();
      ctx.strokeStyle = s.selected?.has(o.id) ? '#ffe2a0' : '#c3be8d88';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 5]);
      ctx.beginPath();
      o.points?.forEach((v, i) => {
        const p = screen(add(o.position, v));
        if (i) ctx.lineTo(p.x, p.y);
        else ctx.moveTo(p.x, p.y);
      });
      ctx.stroke();
      ctx.setLineDash([]);
      if (s.selected?.has(o.id))
        for (const v of o.points ?? []) {
          const p = screen(add(o.position, v));
          ctx.fillStyle = '#f0dc99';
          ctx.fillRect(p.x - 4, p.y - 4, 8, 8);
        }
      continue;
    }
    const p = screen(objectPosition(s.stage, o, t)),
      r = Math.max(8, o.radius * c.zoom);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.strokeStyle = s.selected?.has(o.id) ? '#ffcf73' : '#091823';
    ctx.lineWidth = 4;
    ctx.fillStyle = o.kind === 'hazard' ? '#c16b66' : o.kind === 'station' ? '#ddd8bf' : '#83c6bf';
    if (['sensor', 'gate', 'hazard'].includes(o.kind)) {
      // Measurement geometry is a diagram overlay, never a physical wall or gate.
      ctx.strokeStyle = '#83c6bf66';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 7]);
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      paintBeacon(ctx);
    } else if (o.kind === 'landing-site') {
      ctx.rotate(-Math.atan2(o.position.y, o.position.x));
      ctx.strokeStyle = '#efc370';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-4, -r);
      ctx.lineTo(-4, r);
      ctx.stroke();
      ctx.font = canvasFont(15);
      ctx.fillStyle = '#efc370';
      ctx.fillText('회수', 8, 0);
    } else if (o.kind === 'debris') {
      paintDebris(ctx, Math.max(3, o.radius * c.zoom), o.id);
    } else {
      // Drawn inside the actual circular contact surface (a readability floor aside).
      const physicalSize = physicalRadius(o) * c.zoom;
      paintMachine(
        ctx,
        physicalSize > 0 ? physicalSize : o.radius * c.zoom,
        o.id,
        o.kind !== 'station',
      );
    }
    ctx.restore();
  }
  for (const note of (foreground ? [] : (s.observations ?? []))
    .filter((n) => n.kind === 'gravity')
    .filter((_, i) => i % 4 === 0)) {
    const a = screen(note.position),
      m = length(note.vector),
      b = screen(add(note.position, scale(note.vector, 0.25 / Math.max(m, 1e-9))));
    ctx.strokeStyle = '#86d6bd99';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.fillStyle = '#9ccebd';
    ctx.fillRect(a.x - 2, a.y - 2, 4, 4);
  }
  if (s.orbits?.length && !foreground) drawOrbitSketches(ctx, s.orbits, c, w, h, s.stage);
  if (s.miss && !foreground) {
    const a = screen(s.miss.craft),
      b = screen(s.miss.target);
    ctx.save();
    ctx.strokeStyle = palette.red200;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(a.x, a.y, 4, 0, Math.PI * 2);
    ctx.stroke();
    leaderLabel(ctx, a, s.miss.text, palette.red200, b);
    ctx.restore();
  }
  if (s.triggerRing && !foreground) {
    const ring = s.triggerRing,
      o = toScreen(ring.centre, c, w, h),
      r = ring.radius * c.zoom;
    ctx.save();
    ctx.setLineDash([6, 5]);
    for (const [color, width] of [
      [palette.n950, ring.active ? 5 : 4],
      [palette.teal400, ring.active ? 2.5 : 1.5],
    ] as const) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.arc(o.x, o.y, Math.max(2, r), 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    // Too small to see at this zoom: mark its place with corner brackets the size of a
    // fingertip (the true ring is still drawn inside), so it can be found and grabbed.
    if (r < 12) {
      const k = 14;
      ctx.strokeStyle = palette.teal400;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (const [sx, sy] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ]) {
        ctx.moveTo(o.x + sx * k, o.y + sy * (k - 5));
        ctx.lineTo(o.x + sx * k, o.y + sy * k);
        ctx.lineTo(o.x + sx * (k - 5), o.y + sy * k);
      }
      ctx.stroke();
    }
    haloText(
      ctx,
      ring.label,
      { x: o.x, y: o.y - Math.max(16, r) - 8 },
      palette.teal400,
      'center',
      'bold',
    );
    ctx.restore();
  }
  if (s.effectGhost && !foreground) paintEffectGhost(ctx, s, c, w, h, t);
  // A fact from the record, not a forecast: the nose at the chosen time of the last flight.
  if (s.recordNose && !foreground) {
    const p = toScreen(s.recordNose.position, c, w, h),
      d = s.recordNose.direction,
      n = Math.hypot(d.x, d.y) || 1;
    hairArrow(
      ctx,
      { x: p.x + (d.x / n) * 6, y: p.y - (d.y / n) * 6 },
      { x: p.x + (d.x / n) * 30, y: p.y - (d.y / n) * 30 },
      palette.n50,
    );
  }
  if (s.hoverCraft && !foreground) {
    const p = toScreen(s.hoverCraft.position, c, w, h);
    ctx.save();
    ctx.strokeStyle = palette.amber400;
    ctx.lineWidth = 2;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.arc(p.x, p.y, 11, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = palette.amber400;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 3.5, 0, Math.PI * 2);
    ctx.fill();
    haloText(
      ctx,
      s.hoverCraft.label,
      { x: p.x + 14, y: p.y - 12 },
      palette.amber400,
      'left',
      'bold',
    );
    ctx.restore();
  }
  if (s.burnHandles?.handles.length && !foreground)
    drawBurnHandles(ctx, s.burnHandles.handles, c, w, h, s.burnHandles.pxPerDv);
  // Incomplete drafts must not paint an implicit spacecraft at the origin.
  if (!visible('spawn') || (s.stage.spawn.placed === false && !s.run)) return { ctx, w, h };
  const surface = surfaceLaunch(s.stage, t);
  const pad = screen(surface?.position ?? s.stage.spawn.position);
  ctx.save();
  ctx.translate(pad.x, pad.y);
  ctx.rotate(-(surface?.angle ?? s.stage.launchAngle ?? 0));
  if (surface) paintLaunchPad(ctx, c.zoom * craftScale(s.stage));
  ctx.restore();
  const sprite = (
    position: Vec,
    direction: Vec,
    count: number,
    flame: number,
    selected: boolean,
    booster = false,
    firstPart = 0,
  ) => {
    const p = screen(position),
      hull = hullSize(count, booster, craftScale(s.stage)),
      size = hull.length * c.zoom,
      r = hull.radius * c.zoom;
    ctx.save();
    if (s.replay) ctx.globalAlpha = 0.72;
    ctx.translate(p.x, p.y);
    ctx.rotate(-Math.atan2(direction.y, direction.x));
    const kz = c.zoom * craftScale(s.stage);
    paintCraftLocator(ctx, kz, count, booster, selected);
    paintExhaust(ctx, flame, kz, t, !!s.reducedMotion);
    paintRocket(ctx, count, firstPart, booster, kz);
    if (selected && s.run?.rocket && !booster) {
      const part = s.stage.rocket?.parts[s.run.rocket.partIndex];
      const load = part ? Math.max(s.run.rocket.heat / part.maxHeat, s.run.rocket.stress / 0.2) : 0;
      if (load >= 0.5) {
        ctx.fillStyle = load >= 1 ? '#e9655988' : '#efb65366';
        ctx.beginPath();
        ctx.roundRect(0, -r, size, 2 * r, r);
        ctx.fill();
      }
    }
    if (selected && s.run && !s.run.impact && !s.run.landed && (s.run.rocket?.airborne ?? true)) {
      // Corner brackets mark the tracked craft without boxing in the art.
      const x0 = -5,
        x1 = size + 5,
        y0 = -r - 5,
        y1 = r + 5,
        k = Math.min(6, (x1 - x0) / 3);
      ctx.beginPath();
      for (const [x, dx] of [
        [x0, k],
        [x1, -k],
      ] as const)
        for (const [y, dy] of [
          [y0, 4],
          [y1, -4],
        ] as const) {
          ctx.moveTo(x + dx, y);
          ctx.lineTo(x, y);
          ctx.lineTo(x, y + dy);
        }
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#0d171c';
      ctx.lineWidth = 3.5;
      ctx.stroke();
      ctx.strokeStyle = '#f2b54a';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
    ctx.restore();
  };
  for (const actor of s.run?.detached ?? []) {
    if (actor.status === 'crashed') continue;
    if (actor.payload) {
      const p = screen(actor.position),
        hull = hullSize(1, true, craftScale(s.stage));
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(-Math.atan2(actor.direction.y, actor.direction.x));
      paintCraftLocator(ctx, c.zoom * craftScale(s.stage), 1, true, actor.id === s.controlledId);
      ctx.fillStyle = '#78b5d1';
      ctx.beginPath();
      ctx.roundRect(
        0,
        -hull.radius * c.zoom,
        hull.length * c.zoom,
        2 * hull.radius * c.zoom,
        hull.radius * c.zoom,
      );
      ctx.fill();
      ctx.fillStyle = '#eee1b9';
      ctx.fillRect(
        hull.length * c.zoom * 0.4,
        -hull.radius * c.zoom * 0.7,
        hull.length * c.zoom * 0.2,
        hull.radius * c.zoom * 1.4,
      );
      ctx.restore();
    } else
      sprite(
        actor.position,
        actor.direction,
        1,
        actor.status === 'flying' && actor.fuel > 0 ? actor.throttle : 0,
        actor.id === s.controlledId,
        true,
        s.stage.rocket?.parts.findIndex((p) => p.id === actor.id) ?? 0,
      );
    const p = screen(actor.position);
    ctx.font = canvasFont(15, 'bold');
    ctx.textAlign = 'center';
    nameTag(
      ctx,
      actor.status === 'landed' ? '✓ 회수' : actor.name.split('·')[0].trim() + ' 분리체',
      p.x,
      p.y + 16,
      '#0d171cc0',
      '#c9d3cb',
    );
  }
  const ship = s.run?.position ?? surface?.position ?? s.stage.spawn.position,
    onPad = !s.run || (s.run.rocket && !s.run.rocket.airborne),
    v = s.run?.impact
      ? impactDirection(s.run.impact)
      : onPad && surface
        ? surface.normal
        : (s.run?.rocket?.direction ??
          s.thrust ??
          s.run?.attitude ??
          s.run?.velocity ??
          s.plan?.launch ?? {
            x: Math.cos(s.stage.launchAngle ?? 0),
            y: Math.sin(s.stage.launchAngle ?? 0),
          }),
    count = s.stage.rocket
      ? Math.max(0, s.stage.rocket.parts.length - (s.run?.rocket?.partIndex ?? 0))
      : 1;
  sprite(
    ship,
    v,
    count,
    s.run?.rocket &&
      count > 0 &&
      !s.run.impact &&
      !s.run.landed &&
      s.run.rocket.fuel[s.run.rocket.partIndex] > 0
      ? s.run.rocket.throttle
      : s.thrust
        ? 1
        : 0,
    s.controlledId === 'craft',
    false,
    s.run?.rocket?.partIndex ?? 0,
  );
  const p = screen(ship);
  // A push changes speed in an instant; puffs and an arrow make that moment visible.
  for (const push of recentPushes(s.run, s.stage)) paintPush(ctx, p, push, !!s.reducedMotion);
  for (const actor of s.run?.detached ?? []) {
    if (actor.age > 0.45) continue;
    const split = screen(
      add(actor.position, scale(actor.direction, hullSize(1, true, craftScale(s.stage)).length)),
    );
    ctx.save();
    ctx.globalAlpha = (1 - actor.age / 0.45) * 0.8;
    ctx.strokeStyle = '#f1d58c';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(split.x, split.y, 5 + actor.age * 20, 0, Math.PI * 2);
    ctx.stroke();
    // A few loose bolts fly off the joint.
    if (!s.reducedMotion) {
      ctx.fillStyle = '#c9cfd6';
      for (let i = 0; i < 5; i++) {
        const a = i * 1.257 + 0.4,
          d = 6 + actor.age * (40 + i * 9);
        ctx.fillRect(split.x + Math.cos(a) * d - 1.5, split.y + Math.sin(a) * d - 1.5, 3, 3);
      }
    }
    ctx.restore();
  }
  // Touchdown: dust rolls out along the ground on both sides.
  if (s.touchdownAge !== undefined && s.touchdownAge < 1.4 && s.run?.landed && !s.reducedMotion) {
    const body = s.stage.bodies.find((b) => b.id === s.run!.landed!.bodyId);
    if (body) {
      const centre = screen(bodyPosition(s.stage, body, t));
      const nx = p.x - centre.x,
        ny = p.y - centre.y,
        nl = Math.hypot(nx, ny) || 1;
      const ux = nx / nl,
        uy = ny / nl;
      const k = s.touchdownAge / 1.4;
      ctx.save();
      for (let i = 0; i < 6; i++) {
        const side = i % 2 ? 1 : -1,
          d = (8 + Math.floor(i / 2) * 9) * (0.6 + k * 1.6);
        ctx.globalAlpha = Math.max(0, 0.75 * (1 - k) - Math.floor(i / 2) * 0.12);
        puff(
          ctx,
          p.x - uy * d * side + ux * 3,
          p.y + ux * d * side + uy * 3,
          3 + k * 6 + Math.floor(i / 2),
          '#d9cbb0',
        );
      }
      ctx.restore();
    }
  }
  if (s.run?.impact) {
    const age = s.run.impact.age;
    for (let i = 0; i < 12; i++) {
      const angle = i * 2.4,
        dist = age * (18 + i * 5);
      ctx.fillStyle = i % 2 ? '#eec180' : '#b27a65';
      ctx.fillRect(
        p.x + Math.cos(angle) * dist,
        p.y + Math.sin(angle) * dist + age * age * 40,
        5,
        5,
      );
    }
  }

  if (s.selected?.has('spawn')) {
    ctx.strokeStyle = '#ffcf73';
    ctx.strokeRect(p.x - 22, p.y - 22, 44, 44);
  }
  if (s.replay) {
    const seed = s.reducedMotion ? 0 : Math.floor(performance.now() / 110);
    ctx.save();
    ctx.fillStyle = '#d5e3dd';
    ctx.globalAlpha = 0.045;
    for (let i = 0; i < 650; i++) {
      const x = (i * 7919 + seed * 137) % Math.max(1, Math.floor(w));
      const y = (i * 3571 + seed * 71) % Math.max(1, Math.floor(h));
      ctx.fillRect(x, y, 2, 1);
    }
    ctx.globalAlpha = 0.025;
    for (let y = 0; y < h; y += 4) ctx.fillRect(0, y, w, 1);
    ctx.restore();
  }
  return { w, h, screen };
}

/**
 * A coordinate grid like a graphing calculator's: major lines at a 1·2·5 × 10ⁿ step that
 * keeps them about 120 px apart at any zoom, faint minor lines between, the axes through the
 * origin a little stronger, and each major line's value in u where it meets the axis (kept on
 * screen). It gives "u" a size the eye can read at every scale.
 */
function paintGrid(
  ctx: CanvasRenderingContext2D,
  c: { x: number; y: number; zoom: number },
  w: number,
  h: number,
) {
  const px = c.zoom;
  if (!(px > 0)) return;
  const raw = 120 / px;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const mult = [1, 2, 5, 10].find((m) => m * pow >= raw) ?? 10;
  const major = mult * pow;
  const minor = major / (mult === 2 ? 4 : 5);
  const sx = (x: number) => w / 2 + (x - c.x) * px;
  const sy = (y: number) => h / 2 - (y - c.y) * px;
  const x0 = c.x - w / 2 / px,
    x1 = c.x + w / 2 / px,
    y0 = c.y - h / 2 / px,
    y1 = c.y + h / 2 / px;
  const lines = (step: number, colour: string, width: number) => {
    ctx.strokeStyle = colour;
    ctx.lineWidth = width;
    ctx.beginPath();
    for (let x = Math.ceil(x0 / step) * step; x <= x1; x += step) {
      const X = Math.round(sx(x)) + 0.5;
      ctx.moveTo(X, 0);
      ctx.lineTo(X, h);
    }
    for (let y = Math.ceil(y0 / step) * step; y <= y1; y += step) {
      const Y = Math.round(sy(y)) + 0.5;
      ctx.moveTo(0, Y);
      ctx.lineTo(w, Y);
    }
    ctx.stroke();
  };
  ctx.save();
  if (minor * px >= 14) lines(minor, 'rgba(200, 215, 255, 0.05)', 1);
  lines(major, 'rgba(200, 215, 255, 0.12)', 1);
  // Axes through the origin.
  ctx.strokeStyle = 'rgba(220, 230, 255, 0.24)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  if (sx(0) >= 0 && sx(0) <= w) {
    ctx.moveTo(sx(0), 0);
    ctx.lineTo(sx(0), h);
  }
  if (sy(0) >= 0 && sy(0) <= h) {
    ctx.moveTo(0, sy(0));
    ctx.lineTo(w, sy(0));
  }
  ctx.stroke();
  // Values on the axes (or along the nearest edge when an axis is off screen).
  const decimals = Math.max(0, -Math.floor(Math.log10(major) + 1e-9));
  const text = (v: number) => (Math.abs(v) < major / 1e6 ? '0' : v.toFixed(decimals));
  ctx.font = canvasFont(15);
  ctx.fillStyle = 'rgba(225, 232, 255, 0.62)';
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(10, 14, 36, 0.8)';
  const ay = Math.min(h - 8, Math.max(20, sy(0) + 18));
  ctx.textAlign = 'center';
  for (let x = Math.ceil(x0 / major) * major; x <= x1; x += major) {
    if (Math.abs(x) < major / 1e6) continue;
    ctx.strokeText(text(x), sx(x), ay);
    ctx.fillText(text(x), sx(x), ay);
  }
  const ax = Math.min(w - 8, Math.max(8, sx(0) - 8));
  ctx.textAlign = 'right';
  for (let y = Math.ceil(y0 / major) * major; y <= y1; y += major) {
    if (Math.abs(y) < major / 1e6) continue;
    ctx.strokeText(text(y), Math.max(ax, 40), sy(y) + 5);
    ctx.fillText(text(y), Math.max(ax, 40), sy(y) + 5);
  }
  ctx.restore();
}

/**
 * Moons and satellites run on fixed rails, so their paths and speeds are facts, not
 * forecasts: each moving thing gets its rail (a faint dashed circle about its parent, or a
 * straight line ahead) and a small speed tag, read against its parent like every speed.
 */
function paintRails(
  ctx: CanvasRenderingContext2D,
  stage: DrawState['stage'],
  t: number,
  screen: (p: Vec) => Vec,
  zoom: number,
  visible: (id: string) => boolean,
) {
  type Mover = {
    id: string;
    name: string;
    motion?: Body['motion'];
    dynamic?: Body['dynamic'];
    radius: number;
  };
  const movers: Mover[] = [
    ...stage.bodies.filter((b) => b.kind !== 'barycenter' && (b.motion || b.dynamic)),
    ...stage.objects.filter((o) => o.kind !== 'path' && !o.surface && (o.motion || o.dynamic)),
  ];
  ctx.save();
  ctx.font = canvasFont(15);
  ctx.textAlign = 'center';
  for (const m of movers) {
    if (!visible(m.id)) continue;
    const asBody = {
      position: { x: 0, y: 0 },
      ...m,
      kind: 'moon',
      mu: 0,
      color: '',
      hiddenGravity: false,
      estimateMu: 1,
    } as unknown as Body;
    const here = bodyPosition(stage, asBody, t);
    let speed = 0;
    ctx.strokeStyle = 'rgba(214, 222, 255, 0.32)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 8]);
    ctx.beginPath();
    if (m.motion) {
      const parent = stage.bodies.find((b) => b.id === m.motion!.parentId);
      if (!parent) continue;
      const centre = screen(bodyPosition(stage, parent, t));
      ctx.arc(centre.x, centre.y, m.motion.radius * zoom, 0, Math.PI * 2);
      const v = bodyVelocity(stage, asBody, t),
        pv = bodyVelocity(stage, parent, t);
      speed = Math.hypot(v.x - pv.x, v.y - pv.y);
    } else if (m.dynamic) {
      const a = screen(here),
        v = m.dynamic.velocity,
        len = Math.hypot(v.x, v.y);
      if (len > 0) {
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(a.x + (v.x / len) * 4000, a.y - (v.y / len) * 4000);
      }
      speed = len;
    }
    ctx.stroke();
    ctx.setLineDash([]);
    const p = screen(here),
      // Under the body's own name tag (r + 8 … r + 30), never on top of it.
      below = m.radius * zoom + 48;
    const text = speed.toFixed(speed < 1 ? 3 : 2) + ' u/s';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(10, 14, 36, 0.85)';
    ctx.fillStyle = 'rgba(225, 232, 255, 0.85)';
    ctx.strokeText(text, p.x, p.y + below);
    ctx.fillText(text, p.x, p.y + below);
  }
  ctx.restore();
}

function paintEffectGhost(
  ctx: CanvasRenderingContext2D,
  s: DrawState,
  c: Camera,
  w: number,
  h: number,
  t: number,
) {
  const g = s.effectGhost!;
  const p = toScreen(g.position, c, w, h);
  const kz = c.zoom * craftScale(s.stage);
  const angle = (v: Vec) => Math.atan2(v.y, v.x);
  const a0 = angle(g.before),
    a1 = angle(g.after);
  let turn = a1 - a0;
  while (turn > Math.PI) turn -= 2 * Math.PI;
  while (turn < -Math.PI) turn += 2 * Math.PI;
  ctx.save();
  // How it was: a faint outline pointing the old way.
  if (Math.abs(turn) > 1e-3) {
    ctx.save();
    ctx.globalAlpha = 0.28;
    ctx.translate(p.x, p.y);
    ctx.rotate(-a0);
    paintRocket(ctx, g.count, g.firstPart, false, kz);
    ctx.restore();
    // The turn itself: an arc from the old facing to the new, on the map's own sense.
    const R = Math.max(34, hullSize(g.count, false, craftScale(s.stage)).length * c.zoom * 0.9);
    ctx.strokeStyle = palette.amber400;
    ctx.lineWidth = 2.5;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.arc(p.x, p.y, R, -a0, -a1, turn > 0);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  // After the change: the rocket as it will be, half solid.
  ctx.save();
  ctx.globalAlpha = 0.8;
  ctx.translate(p.x, p.y);
  ctx.rotate(-a1);
  if (g.separate && g.count > 1) {
    // The dropped stage falls away behind.
    ctx.save();
    ctx.globalAlpha = 0.45;
    ctx.translate(-ROCKET_GAP * kz, 0);
    paintRocket(ctx, 1, g.firstPart, true, kz);
    ctx.restore();
    ctx.translate(ROCKET_GAP * 0.4 * kz, 0);
    paintRocket(ctx, g.count - 1, g.firstPart + 1, false, kz);
  } else {
    paintExhaust(ctx, g.throttle, kz, t, !!s.reducedMotion);
    paintRocket(ctx, g.count, g.firstPart, false, kz);
  }
  ctx.restore();
  haloText(ctx, g.label, { x: p.x + 18, y: p.y + 30 }, palette.amber400);
  ctx.restore();
}
const ROCKET_GAP = 0.18;
