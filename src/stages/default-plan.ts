import { surfaceLaunch } from '../world/launch';
import type { RoutePlan, Stage } from '../world/types';

/**
 * The plan a player starts a mission with. A rocket on a pad starts with a full-power
 * launch along its launch direction; a cold-gas craft with a gentle push. A rocket that
 * starts already flying (falling toward a planet, in orbit) starts with its engine off:
 * "발사" is then its first throttle, and a full burn from the first instant was a plan
 * nobody would choose (user, 2026-12-01: missions should not be decided before the
 * player does anything).
 */
export function defaultPlan(stage: Stage): RoutePlan {
  const flying = !!stage.rocket && !surfaceLaunch(stage);
  const power = flying ? 0 : stage.rules.launchLimit * (stage.rocket ? 1 : 0.75);
  const angle = (stage.launchAngle ?? 0) + (stage.rocket ? 0 : Math.PI / 2);
  return {
    launch: { x: Math.cos(angle) * power, y: Math.sin(angle) * power },
    impulses: [],
    deployments: [],
  };
}
