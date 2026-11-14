import { planRegion, orthogonalityWarnings } from '../stages/region';
import type { Stage } from '../world/types';
self.onmessage = (event: MessageEvent<Stage>) => {
  try {
    const stage = event.data,
      plan = stage.referencePlans[0];
    if (!plan) throw Error('직접 성공한 시험 비행을 먼저 보관하세요.');
    const report = planRegion(stage, plan, { stopWhenPassed: true });
    report.warnings = orthogonalityWarnings(stage, plan);
    self.postMessage({ report });
  } catch (error) {
    self.postMessage({ error: String(error) });
  }
};
