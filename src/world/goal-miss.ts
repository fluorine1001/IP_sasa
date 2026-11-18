import type { GoalProgress } from './types';
/**
 * The reading a flight screen gives of an unmet goal: when the goal needs several things
 * at once, the moment they were together least far from it (of the groups still open, the
 * one the flight came closest to); otherwise the closest single comparison. One rule,
 * shared by every screen and audit.
 */
export function jointClosest(progress: GoalProgress | undefined) {
  return (
    Object.entries(progress?.closest ?? {})
      // A finished step of a sequence reads 0: the open step is the one still to reach.
      .filter(([k, v]) => k.endsWith('#joint') && v.parts && v.distance > 0)
      .sort((a, b) => a[1].distance - b[1].distance || a[0].length - b[0].length)[0]?.[1]
  );
}
export function goalMiss(progress: GoalProgress | undefined) {
  const joint = jointClosest(progress);
  if (joint) return joint;
  return Object.values(progress?.closest ?? {})
    .filter((v) => !v.parts && v.distance > 0)
    .sort((a, b) => a.distance - b.distance)[0];
}
