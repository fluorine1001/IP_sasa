import type { HybridAlgebra } from './hybrid-kernel';
import type { VectorOf } from './nonlinear-kernel';

/** Candidates are sorted by stable ID by the caller. Shared by flight and inverse relations. */
export function selectInfluence<T>(
  a: HybridAlgebra<T>,
  candidates: { force: VectorOf<T>; acceleration: VectorOf<T> }[],
) {
  const c = (x: number) => a.literal(x),
    zero = c(0);
  const total = candidates.reduce(
    (s, b) => ({ x: a.add(s.x, b.force.x), y: a.add(s.y, b.force.y) }),
    { x: zero, y: zero },
  );
  let ratio = c(1e100),
    index = c(-1),
    x = zero,
    y = zero;
  candidates.forEach((b, i) => {
    const magnitude = a.hypot(b.force.x, b.force.y);
    const residual = a.hypot(
      a.subtract(a.subtract(total.x, b.acceleration.x), b.force.x),
      a.subtract(a.subtract(total.y, b.acceleration.y), b.force.y),
    );
    const score = a.divide(residual, a.max(magnitude, c(1e-100)));
    const tolerance = a.multiply(c(1e-12), a.max(c(1), a.max(score, ratio)));
    const better = a.select(
      a.lt(zero, magnitude),
      a.select(a.lt(index, zero), c(1), a.lt(score, a.subtract(ratio, tolerance))),
      zero,
    );
    ratio = a.select(better, score, ratio);
    index = a.select(better, c(i), index);
    x = a.select(better, a.add(b.force.x, b.acceleration.x), x);
    y = a.select(better, a.add(b.force.y, b.acceleration.y), y);
  });
  return { index, ratio, acceleration: { x, y } };
}
