/* Restating older directions as the one kind a player sets now: an angle from where the
 * nose points as the turn or push begins (user, 2026-12-02). A direction read from the
 * orbit (진행, 바깥 …) or fixed on the map becomes the angle the flight actually turned
 * through when it acted. Turns convert one at a time in the order they acted, since each
 * changes where the nose points for the next. */
import { execute } from '../world/engine';
import type { RoutePlan, Stage } from '../world/types';
import type { Vec } from '../physics/vector';

type Item = { id: string; rotate?: number; heading?: unknown; direction?: Vec; vector?: Vec };

// A push with no angle is fixed on the map (or read from the orbit); a turn is older when
// it has an orbit direction or a map one.
const older = (x: Item, push: boolean) =>
  x.rotate === undefined && (push || !!x.heading || !!x.direction);

/** Signed degrees from `a` to `b` (+ counter-clockwise), to a tenth. */
function turned(a: Vec, b: Vec) {
  const d = (Math.atan2(a.x * b.y - a.y * b.x, a.x * b.x + a.y * b.y) * 180) / Math.PI;
  return Math.round(d * 10) / 10;
}

/**
 * The plan with every turn and push that used an older direction set as an angle from the
 * nose instead (`only`: just that reservation). One that never acted becomes 0°.
 */
export function noseRelative(stage: Stage, plan: RoutePlan, only?: string): RoutePlan {
  let p = structuredClone(plan);
  const pending = () => {
    const turns = (p.engineCommands ?? []).filter(
      (c) => !c.burn && c.throttle === undefined && older(c as Item, false),
    );
    const pushes = p.impulses.filter((m) => older(m as Item, true));
    return [...turns, ...pushes].filter((x) => !only || x.id === only) as Item[];
  };
  for (let guard = 0; guard < 64; guard++) {
    const left = pending();
    if (!left.length) break;
    let aimed: Record<string, { from: Vec; to: Vec }> = {};
    try {
      aimed = execute(stage, p).aimed ?? {};
    } catch {
      // An unflyable plan still converts: every turn starts from 0°.
    }
    const firstAt = (x: Item) => {
      const a = aimed[x.id];
      return a ? Object.keys(aimed).indexOf(x.id) : Infinity;
    };
    const next = [...left].sort((a, b) => firstAt(a) - firstAt(b))[0];
    const a = aimed[next.id];
    const angle = a ? turned(a.from, a.to) : 0;
    p = structuredClone(p);
    const target = ([...(p.engineCommands ?? []), ...p.impulses] as Item[]).find(
      (x) => x.id === next.id,
    )!;
    const push = p.impulses.some((m) => m.id === next.id);
    delete target.heading;
    if (!push) delete target.direction;
    target.rotate = angle;
    if (push) {
      const m = target as RoutePlan['impulses'][number];
      m.magnitude ??= Math.hypot(m.vector.x, m.vector.y);
    }
  }
  return p;
}
