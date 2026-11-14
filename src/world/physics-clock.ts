export const WORLD_STEP = 0.01;
export function nextPhysicsBoundary(time: number) {
  return (Math.floor((time + 1e-9) / WORLD_STEP) + 1) * WORLD_STEP;
}
