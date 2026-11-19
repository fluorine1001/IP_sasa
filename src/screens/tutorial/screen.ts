import './style.css';
import { controls, type App, type Screen } from '../../app/core';
export function helpScreen(app: App): Screen {
  const abort = new AbortController();
  const keys: [string, string][] = [
    ['<kbd>Space</kbd>', '발사 · 일시정지'],
    ['<kbd>R</kbd>', '다시 발사'],
    ['<kbd>Esc</kbd>', '일시정지 메뉴'],
    ['<kbd>C</kbd>', '로켓 따라가기'],
    ['<kbd>Tab</kbd>', '분리된 단 선택'],
    ['<kbd>1</kbd> <kbd>4</kbd>', '1배속 · 4배속'],
    ['<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>', '지도 이동'],
    ['휠', '확대 · 축소'],
  ];
  app.root.innerHTML =
    '<main class="menu-sheet"><h1>비행 안내서</h1><div class="help-grid">' +
    '<article><b>계획</b><p>시간선 클릭 · 그 시각에 예약</p><p>칩 클릭 · 값 바꾸기 / 끌기 · 시각 옮기기</p><p>방향 · 지도의 화살표나 다이얼을 끌어 가리키기</p><p>색 띠 · 엔진 연소 구간</p></article>' +
    '<article><b>실행 순서</b><p>예약은 시간선 순서대로 · 앞 예약이 늦어지면 뒤 예약은 기다림</p><p>사건 예약 · 그 시각 이후 첫 근점·원점·높이·접근</p><p>발사 연소가 끝날 때 · 분리 등에 사용</p></article>' +
    '<article><b>발사</b><p>발사 후 계획 변경 불가</p><p>분리 후 다음 단은 점화 예약이 있어야 연소</p></article>' +
    '<article><b>결과</b><p>목표에서 빗나간 쪽 · 늦음/이름, 높음/낮음, 빠름/느림</p><p>직전 비행과 나란히 · 무엇이 움직였는지</p><p>리플레이 · 두 비행을 같은 시각으로 비교</p></article>' +
    '<article><b>궤도 계산</b><p><span class="info">하늘 점선</span> 지금 궤도 · 가장 강한 천체 하나만 본 근사</p><p><span class="plan">주황 점선</span> 예약 추진 반영 · 직전 비행 기준</p><p>다른 천체 · 공기 · 연소 중 변화는 넣지 않음</p></article>' +
    '<article><b>메달</b><p><b class="m-success">성공</b> 성공 조건 충족</p><p><b class="m-budget">예산 안</b> 연료·추진 사용 ≤ 90%</p><p><b class="m-clean">무손상</b> 예산 안 · 하중 한계 미만</p></article>' +
    '</div><section class="control-card help-keys"><b>조작키</b><dl>' +
    keys.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('') +
    '</dl></section><div class="help-actions"><button id="practice" class="ui-btn primary">튜토리얼에서 연습</button><button id="back" class="ui-btn">← 처음 화면</button></div></main>';
  controls(
    app.root,
    { back: () => app.go('title'), practice: () => app.go('tutorials') },
    abort.signal,
  );
  return { dispose: () => abort.abort() };
}
