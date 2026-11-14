import type { Stage } from '../world/types';
import type { RegionReport } from '../stages/region';
const cache = new Map<string, RegionReport>();
/** On-demand creator analysis; never run expensive flights in the UI thread. */
export function regionReview(host: HTMLElement, stage: Stage) {
  const details = document.createElement('details'),
    summary = document.createElement('summary'),
    body = document.createElement('div');
  summary.textContent = '성공 폭 · 입력 결합 점검';
  details.append(summary, body);
  host.append(details);
  let worker: Worker | undefined;
  const key = JSON.stringify(stage);
  const line = (text: string) => {
    const p = document.createElement('p');
    p.textContent = text;
    body.append(p);
  };
  const show = (r: RegionReport) => {
    body.replaceChildren();
    if (!r.referenceWon) line('현재 기준 계획이 성공하지 않습니다. 직접 시험 비행으로 확인하세요.');
    for (const w of r.widths)
      line(
        `${w.label}: ${(w.share * 100).toFixed(1)}%${w.censored ? ' 이상 확인' : ''} · ${w.passed ? '5% 통과' : '5% 미달'}`,
      );
    if (r.limited) line('시간·비행 횟수 예산 소진: 확인하지 못한 구간이 있습니다.');
    for (const warning of r.warnings) line(warning);
    line(`실제 비행 ${r.flights}회로 확인한 표본 구간입니다. 표본 사이 전체의 보증은 아닙니다.`);
  };
  details.addEventListener('toggle', () => {
    if (!details.open || worker) return;
    const saved = cache.get(key);
    if (saved) {
      show(saved);
      return;
    }
    body.textContent = '실제 비행으로 확인 중…';
    worker = new Worker(new URL('./region.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => {
      worker?.terminate();
      if (!details.isConnected) return;
      if (e.data.report) {
        cache.set(key, e.data.report);
        if (cache.size > 4) cache.delete(cache.keys().next().value!);
        show(e.data.report);
      } else body.textContent = e.data.error;
    };
    worker.onerror = () => {
      body.textContent = '검사를 마치지 못했습니다. 다시 열어 확인하세요.';
      worker?.terminate();
      worker = undefined;
    };
    worker.postMessage(stage);
  });
  return () => worker?.terminate();
}
