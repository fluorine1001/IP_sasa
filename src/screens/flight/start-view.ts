/* Where the camera starts in a mission (user, 2026-12-03): on the rocket, zoomed so the
 * rocket is a set size on screen whatever the mission's scale, instead of the authored
 * overview where it could be a speck. The player zooms out with the wheel from there. */
import { bodyPosition } from '../../world/celestial';
import { craftScale, hullSize } from '../../world/hull';
import type { Stage } from '../../world/types';

/** The rocket's length on screen at the start, in pixels, for a `w`×`h` view. */
export const startLength = (w: number, h: number) =>
  Math.max(44, Math.min(72, Math.min(w, h) * 0.07));

/** The usual zoom range; a mission whose craft needs closer to look right gets more room. */
export const ZOOM_MAX = 350;

export function startView(stage: Stage, w: number, h: number) {
  const count = stage.rocket ? Math.max(1, stage.rocket.parts.length) : 1;
  const hull = hullSize(count, false, craftScale(stage));
  const zoom = startLength(w, h) / hull.length;
  const spawn = stage.spawn.position;
  const body = stage.bodies.find((b) => b.id === stage.launchBodyId);
  let x = spawn.x,
    y = spawn.y;
  if (body) {
    // The rocket stands on the pad pointing away from the body: centre on its middle.
    const c = bodyPosition(stage, body, 0),
      d = Math.hypot(spawn.x - c.x, spawn.y - c.y) || 1;
    x += ((spawn.x - c.x) / d) * (hull.length / 2);
    y += ((spawn.y - c.y) / d) * (hull.length / 2);
  }
  return { x, y, zoom };
}

/** The largest zoom the wheel allows in this mission. */
export const zoomCeiling = (stage: Stage, w: number, h: number) =>
  Math.max(ZOOM_MAX, startView(stage, w, h).zoom * 2);
