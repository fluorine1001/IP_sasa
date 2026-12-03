import type { Stage } from '../../world/types';

/**
 * What a mission's screen needs to show, read from the stage (plan v2, 2026-12-03: a panel
 * that a mission never uses is one more thing to read). Nothing here looks at the plan.
 */

/** Goals that read only heights over the ground, touchdown or gates: no orbit is involved. */
export function orbital(stage: Stage) {
  if (stage.objects.some((o) => o.kind === 'station' || o.kind === 'satellite')) return true;
  if (stage.bodies.filter((b) => b.mu > 0 && b.kind !== 'barycenter').length > 1) return true;
  if (!stage.rocket) return true;
  const text = JSON.stringify(stage.goals);
  const metrics = [...text.matchAll(/"metric":\s*"([^"]+)"/g)].map((m) => m[1]);
  const ground = new Set(['altitude', 'landed', 'touchdownSafe', 'throttle', 'radialSpeed']);
  return metrics.some((m) => !ground.has(m));
}

/** Only one craft from launch to the end: no stage drops, no satellites. */
export function singleCraft(stage: Stage) {
  return (stage.rocket?.parts.length ?? 0) <= 1 && !stage.rocket?.payloads?.length;
}
