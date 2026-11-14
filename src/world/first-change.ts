import type { RoutePlan } from './types';
/** Earliest possible physical change, using actual predecessor times for event chains. */
export function firstChangeTime(
  a: RoutePlan,
  b: RoutePlan,
  fired: Record<string, number> = {},
): number | undefined {
  if (
    Math.hypot(a.launch.x - b.launch.x, a.launch.y - b.launch.y) > 1e-8 ||
    Math.abs((a.launchDv ?? -1) - (b.launchDv ?? -1)) > 1e-12 ||
    JSON.stringify(a.launchHold) !== JSON.stringify(b.launchHold)
  )
    return 0;
  const events = (p: RoutePlan) =>
    [
      ...p.impulses.map((v) => ({ ...v, kind: 'impulse' })),
      ...(p.engineCommands ?? []).map((v) => ({ ...v, kind: 'engine' })),
      ...(p.deployments ?? []).map((v) => ({ ...v, event: 'device' })),
    ].sort((x, y) => x.time - y.time);
  const x = events(a),
    y = events(b);
  const canonical = (item: (typeof x)[number], all: typeof x) => {
    const { id: _id, ...data } = item;
    const normalize = (v: unknown): unknown => {
      if (Array.isArray(v)) return v.map(normalize);
      if (!v || typeof v !== 'object') return v;
      const o = v as Record<string, unknown>;
      return Object.fromEntries(
        Object.keys(o)
          .sort()
          .filter((k) => !(k === 'time' && o.at && o.ref))
          .map((k) => [k, k === 'ref' ? all.findIndex((e) => e.id === o[k]) : normalize(o[k])]),
      );
    };
    return JSON.stringify(normalize(data));
  };
  const start = (item: (typeof x)[number] | undefined) => {
    if (!item) return Infinity;
    const t = 'burn' in item && item.burn ? item.burn : item;
    if ('at' in t && t.at && 'ref' in t && t.ref)
      return (fired[t.ref] ?? 0) + (t.at === 'after' ? (t.delay ?? 0) : 0);
    return item.time;
  };
  let earliest = Infinity;
  for (let i = 0; i < Math.max(x.length, y.length); i++)
    if (!x[i] || !y[i] || canonical(x[i], x) !== canonical(y[i], y))
      earliest = Math.min(earliest, start(x[i]), start(y[i]));
  return Number.isFinite(earliest) ? earliest : undefined;
}
