import { expect, it } from 'vitest';
import { evaluateCondition, type Condition } from '../src/world/conditions';
import { goalMiss } from '../src/world/goal-miss';
import type { GoalContext, GoalProgress } from '../src/world/types';

// Two parts met at different moments must not read as "0.000": the reading is the moment
// they were together least far from the goal, every part at that one moment.
it('an "all" goal is read at the moment its parts were together closest', () => {
  const goal: Condition = {
    kind: 'all',
    children: [
      {
        kind: 'compare',
        left: { kind: 'constant', value: 0 },
        operator: 'lte',
        right: { kind: 'constant', value: 0.2 },
      },
      {
        kind: 'compare',
        left: { kind: 'constant', value: 0 },
        operator: 'lte',
        right: { kind: 'constant', value: 0.06 },
      },
    ],
  };
  const p: GoalProgress = { complete: false, ratio: 0 };
  // distance, relative speed over three moments: near but fast, then far but slow, then both middling.
  const samples = [
    [0.1, 0.5],
    [1.0, 0.03],
    [0.3, 0.09],
  ];
  samples.forEach(([d, v], i) => {
    const node = structuredClone(goal) as { kind: 'all'; children: Condition[] };
    (node.children[0] as { left: { value: number } }).left.value = d;
    (node.children[1] as { left: { value: number } }).left.value = v;
    evaluateCondition(
      node,
      { run: { time: i, goals: {} }, previousTime: i, dt: 1 } as unknown as GoalContext,
      p,
    );
  });
  // Each part on its own was met at some moment...
  expect(p.closest?.['root.0']?.distance).toBe(0);
  expect(p.closest?.['root.1']?.distance).toBe(0);
  // ...but together the closest was the third moment: 0.3 of 0.2 (0.5 over), 0.09 of 0.06 (0.5 over).
  const miss = goalMiss(p)!;
  expect(miss.time).toBe(2);
  expect(miss.parts!.map((x) => x.value)).toEqual([0.3, 0.09]);
  expect(miss.distance).toBeCloseTo(0.5);
});
