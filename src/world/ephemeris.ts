import { advanceBodies, dynamicView } from './dynamics';
import { bodyPosition, bodyVelocity, objectPosition, objectVelocity } from './celestial';
import { WORLD_STEP } from './physics-clock';
import type { Run, Stage } from './types';
type Snapshot = Pick<Run, 'time' | 'bodies' | 'objects'>;
/** Celestial motion only. The craft remains an analytical one-body calculation. */
export function celestialEphemeris(stage: Stage, epoch: number) {
  const bodies = Object.fromEntries(
    stage.bodies
      .filter((b) => b.dynamic)
      .map((b) => [
        b.id,
        { position: bodyPosition(stage, b, epoch), velocity: bodyVelocity(stage, b, epoch) },
      ]),
  );
  const objects = Object.fromEntries(
    stage.objects
      .filter((o) => o.dynamic)
      .map((o) => [
        o.id,
        { position: objectPosition(stage, o, epoch), velocity: objectVelocity(stage, o, epoch) },
      ]),
  );
  if (!Object.keys(bodies).length && !Object.keys(objects).length) return (_time: number) => stage;
  const run: Snapshot = {
    time: epoch,
    ...(Object.keys(bodies).length ? { bodies } : {}),
    ...(Object.keys(objects).length ? { objects } : {}),
  };
  const history: Snapshot[] = [structuredClone(run)];
  return (time: number): Stage => {
    const index = Math.max(0, Math.floor((time - epoch) / WORLD_STEP + 1e-9));
    while (history.length <= index + 1) {
      advanceBodies(stage, run, WORLD_STEP);
      run.time = epoch + history.length * WORLD_STEP;
      history.push(structuredClone(run));
    }
    const a = history[index],
      b = history[index + 1],
      u = Math.min(1, Math.max(0, (time - a.time) / WORLD_STEP));
    const mix = (x: Snapshot['bodies'], y: Snapshot['bodies']) =>
      x &&
      Object.fromEntries(
        Object.keys(x).map((id) => [
          id,
          {
            position: {
              x: x[id].position.x + (y![id].position.x - x[id].position.x) * u,
              y: x[id].position.y + (y![id].position.y - x[id].position.y) * u,
            },
            velocity: {
              x: x[id].velocity.x + (y![id].velocity.x - x[id].velocity.x) * u,
              y: x[id].velocity.y + (y![id].velocity.y - x[id].velocity.y) * u,
            },
          },
        ]),
      );
    return dynamicView(stage, {
      time,
      bodies: mix(a.bodies, b.bodies),
      objects: mix(a.objects, b.objects),
    });
  };
}
