import { execute } from '../world/engine';
import { previewStates, recordedPreviewState } from '../world/plan-preview';
import { replayAt } from '../world/replay';
import { segmentLength } from '../world/hull';
import { conicOf } from '../world/conic';
import type { RoutePlan, Stage } from '../world/types';
/** Author-only proof of calculator fidelity for this plan's recorded vacuum changes. */
export function calculatedControls(stage: Stage, plan: RoutePlan): Set<string> {
  const run = execute(stage, plan, true),
    good = new Set<string>();
  const at = (t: number) => {
    const frame = replayAt(run.frames!, t, run.plan, segmentLength(stage));
    return frame && recordedPreviewState(stage, frame);
  };
  for (const entry of previewStates(
    stage,
    plan,
    (t) => (t <= run.time ? at(Math.max(0, t - 1e-6)) : undefined),
    undefined,
    run.firedAt,
  )) {
    const commands = plan.engineCommands ?? [],
      light = commands.find((c) => c.id === entry.change.id),
      cut = commands.find((c) => c.ref === entry.change.id && c.throttle === 0),
      done = run.firedAt?.[cut?.id ?? entry.change.id];
    if (done === undefined) continue;
    const actual = at(done);
    if (!actual) continue;
    const a = conicOf(
        entry.state.world ?? stage,
        entry.state.position,
        entry.state.velocity,
        entry.state.time,
      ),
      b = conicOf(actual.world ?? stage, actual.position, actual.velocity, actual.time);
    if (!a || !b || a.body.id !== b.body.id) continue;
    if (
      !(['periapsis', 'apoapsis'] as const).every((k) =>
        Number.isFinite(a[k]) && Number.isFinite(b[k])
          ? Math.abs(a[k] - b[k]) <= Math.max(0.01, Math.abs(b[k] - b.body.radius) * 0.01)
          : a[k] === b[k],
      )
    )
      continue;
    good.add(entry.change.id);
    if (cut) good.add(cut.id);
    if (light) {
      const turn =
        commands.find((c) => c.id === light.ref && (c.heading || c.direction)) ??
        commands
          .slice(0, commands.indexOf(light))
          .reverse()
          .find((c) => c.actorId === light.actorId && (c.heading || c.direction));
      if (turn) good.add(turn.id);
    }
  }
  return good;
}
