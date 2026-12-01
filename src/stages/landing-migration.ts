import type { Stage } from '../world/types';
import type { Condition } from '../world/conditions';
import { safeTouchdownCondition } from '../world/landing';
import { compileMarker } from './goal-marker';
import { conditionKey } from './mission-intent';

/**
 * One landing judge, never stage-ID exceptions (user, 2026-12-01). A goal's own touchdown
 * numbers — a speed limit, the normal/tangent envelope, a lean limit — are replaced on load
 * by "landed safely by the craft's own limits" (metric touchdownSafe). Otherwise a craft
 * could settle on the ground inside its limits and still fail a stricter number the player
 * never sees; the craft's limits are what the landing instrument shows. Precision mode
 * opts out and keeps its exact speed rule.
 */
const isTouchdownRule = (c: Condition): boolean => {
  if (c.kind !== 'compare') return false;
  const text = JSON.stringify(c.left);
  if (c.left.kind === 'metric')
    return (
      ((c.left.metric === 'touchdownSpeed' || c.left.metric === 'touchdownTilt') &&
        (c.operator === 'lte' || c.operator === 'lt') &&
        c.right.kind === 'constant' &&
        c.right.value > 0) ||
      false
    );
  return (
    c.left.kind === 'calculate' &&
    text.includes('touchdownNormalSpeed') &&
    text.includes('touchdownTangentialSpeed') &&
    c.operator === 'lte'
  );
};
const actorOf = (c: Condition) => {
  const m = JSON.stringify(c).match(/"actorId":"([^"]+)"/);
  return m && m[1] !== 'craft' ? m[1] : undefined;
};
const has = (c: Condition, test: (c: Condition) => boolean): boolean =>
  test(c) ||
  ('children' in c
    ? c.children.some((x) => has(x, test))
    : 'child' in c
      ? has(c.child, test)
      : c.kind === 'capture'
        ? has(c.when, test)
        : false);

export function upgradeLandingRules(source: Stage): Stage {
  if (source.rules?.landingMode === 'precision' || !Array.isArray(source.goals)) return source;
  if (!source.goals.some((g) => has(g.condition, isTouchdownRule))) return source;
  const stage = structuredClone(source);
  function walk(c: Condition): Condition {
    if (isTouchdownRule(c)) return safeTouchdownCondition(actorOf(c));
    if ('children' in c) {
      // Speed and lean rules of one landing become one safe-landing rule.
      const seen = new Set<string>();
      const children = c.children.map(walk).filter((x) => {
        const key = JSON.stringify(x);
        if (x.kind === 'compare' && key.includes('"touchdownSafe"')) {
          if (seen.has(key)) return false;
          seen.add(key);
        }
        return true;
      });
      return { ...c, children };
    }
    if ('child' in c) return { ...c, child: walk(c.child) };
    if (c.kind === 'capture') return { ...c, when: walk(c.when) };
    return c;
  }
  for (const goal of stage.goals) {
    const before = conditionKey(goal.condition);
    goal.condition = walk(goal.condition);
    if (
      goal.marker?.kind === 'surface' &&
      goal.marker.managed !== false &&
      goal.marker.compiledKey === before
    )
      Object.assign(goal, compileMarker(stage, goal));
    if (goal.marker?.compiledKey === before) goal.marker.compiledKey = conditionKey(goal.condition);
    if (goal.sketch?.compiledKey === before) goal.sketch.compiledKey = conditionKey(goal.condition);
    if (goal.intent?.compiledKey === before) goal.intent.compiledKey = conditionKey(goal.condition);
  }
  return stage;
}
