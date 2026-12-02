// Pictures for the flight manual (user, 2026-12-02: the manual was text only and hard to
// follow). Each subject gets one figure drawn in the game's own colours: the timeline chips'
// colours, the sky-blue and orange orbit lines, the medals. Numbered marks ①②③ in a figure
// match the numbered rows under it.
import { medalBadge } from '../../ui/figures';

export const C = {
  ignite: 'var(--cmd-ignite, #ef8a3c)',
  stop: 'var(--cmd-stop, #a3abab)',
  turn: 'var(--cmd-turn, #3fb8a6)',
  separate: 'var(--cmd-separate, #a084d8)',
  push: 'var(--cmd-push, #5eb2e8)',
  deploy: 'var(--cmd-deploy, #e57fa9)',
  sky: 'var(--sky-200, #a9ddff)',
  amber: 'var(--amber-200, #ffd98a)',
  ink: '#0f1114',
  text: '#f7f3ea',
  dim: '#a8b0ba',
  track: '#2a2f36',
};

export const svg = (w: number, h: number, body: string, label: string) =>
  `<svg class="help-figure" viewBox="0 0 ${w} ${h}" role="img" aria-label="${label}">${body}</svg>`;
export const text = (
  x: number,
  y: number,
  s: string,
  o: { size?: number; fill?: string; anchor?: string } = {},
) =>
  `<text x="${x}" y="${y}" font-size="${o.size ?? 14}" fill="${o.fill ?? C.text}" text-anchor="${o.anchor ?? 'start'}">${s}</text>`;
/** A numbered mark matching a row of the manual. */
export const mark = (x: number, y: number, n: number) =>
  `<g><circle cx="${x}" cy="${y}" r="11" fill="${C.amber}" stroke="${C.ink}" stroke-width="2"/>${text(x, y + 5, String(n), { size: 13, fill: C.ink, anchor: 'middle' })}</g>`;
/** A timeline chip: a coloured tab with a stem down to its time. */
export const chip = (
  x: number,
  y: number,
  w: number,
  color: string,
  label: string,
  stemTo?: number,
) =>
  `<g>${stemTo === undefined ? '' : `<line x1="${x}" y1="${y + 22}" x2="${x}" y2="${stemTo}" stroke="${color}" stroke-width="2"/>`}<rect x="${x}" y="${y}" width="${w}" height="22" rx="5" fill="${color}" stroke="${C.ink}" stroke-width="2"/>${text(x + 8, y + 16, label, { size: 13, fill: C.ink })}</g>`;
export const arrowHead = (id: string, color: string) =>
  `<marker id="${id}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="${color}"/></marker>`;
/** A ruler of seconds along a track. */
export function ruler(x0: number, x1: number, y: number, seconds: number) {
  const step = (x1 - x0) / seconds;
  let out = `<rect x="${x0}" y="${y}" width="${x1 - x0}" height="64" rx="6" fill="${C.track}"/>`;
  for (let s = 0; s <= seconds; s++) {
    const x = x0 + s * step;
    out += `<line x1="${x}" y1="${y}" x2="${x}" y2="${y + 64}" stroke="#ffffff14"/>${text(x, y - 8, s + '초', { size: 12, fill: C.dim, anchor: 'middle' })}`;
  }
  return out;
}

/** 계획: placing, editing and moving reservations; the burn band. */
function planFigure() {
  const x0 = 30,
    x1 = 610,
    y = 40,
    px = (t: number) => x0 + (t / 5) * (x1 - x0);
  return svg(
    640,
    170,
    `<defs>${arrowHead('h-plan', C.amber)}</defs>${ruler(x0, x1, y, 5)}
    <rect x="${px(0.6)}" y="${y + 56}" width="${px(3.2) - px(0.6)}" height="6" rx="3" fill="${C.ignite}"/>
    ${chip(px(0.6), y + 6, 104, C.ignite, '출력 100%', y + 62)}
    ${chip(px(1.9), y + 30, 108, C.turn, '회전 진행 방향', y + 62)}
    ${chip(px(3.2), y + 6, 58, C.stop, '끄기', y + 62)}
    <g opacity="0.9"><line x1="${px(4.4)}" y1="${y}" x2="${px(4.4)}" y2="${y + 64}" stroke="${C.amber}" stroke-width="2" stroke-dasharray="4 3"/>
    <path d="M${px(4.4) - 7} ${y + 30}l7 -7 7 7" fill="none" stroke="${C.amber}" stroke-width="0"/>
    <path d="M${px(4.4) + 2} ${y + 46} l10 12 -4 0 3 7 -3 1 -3 -7 -3 3z" fill="${C.text}" stroke="${C.ink}" stroke-width="1"/></g>
    ${mark(px(4.4) + 26, y + 18, 1)}
    ${mark(px(0.6) + 118, y + 17, 2)}
    <path d="M${px(1.9) + 54} ${y + 66} q 30 20 66 0" fill="none" stroke="${C.amber}" stroke-width="2.5" marker-end="url(#h-plan)"/>
    ${mark(px(1.9) + 140, y + 74, 3)}
    ${mark(px(1.9) + 122, y + 41, 4)}
    ${mark(px(2), y + 96, 5)}
    ${text(px(2) + 18, y + 101, '엔진이 타는 구간', { size: 12, fill: C.dim })}`,
    '시간선 그림: 빈 곳을 눌러 시각 고르기, 칩을 눌러 값 바꾸기, 끌어서 옮기기, 엔진이 타는 띠',
  );
}

/** 실행 순서: reservations act in order; a moment-matched one acts at that moment; the next waits. */
function orderFigure() {
  const x0 = 120,
    x1 = 610,
    px = (t: number) => x0 + (t / 6) * (x1 - x0);
  const lane = (y: number) =>
    `<rect x="${x0}" y="${y}" width="${x1 - x0}" height="40" rx="6" fill="${C.track}"/>`;
  let ticks = '';
  for (let s = 0; s <= 6; s++)
    ticks += `${text(px(s), 26, s + '초', { size: 12, fill: C.dim, anchor: 'middle' })}`;
  return svg(
    640,
    200,
    `<defs>${arrowHead('h-order', C.amber)}</defs>${ticks}
    ${text(10, 62, '놓은 자리', { size: 13, fill: C.dim })}${lane(38)}
    ${text(10, 152, '실제 실행', { size: 13, fill: C.dim })}${lane(128)}
    <line x1="${px(4.2)}" y1="34" x2="${px(4.2)}" y2="176" stroke="${C.sky}" stroke-width="2" stroke-dasharray="5 4"/>
    ${text(px(4.2), 194, '원점 (가장 높은 곳)', { size: 12, fill: C.sky, anchor: 'middle' })}
    ${chip(px(0.5), 47, 70, C.ignite, '① 출력')}
    ${chip(px(2.2), 47, 112, C.ignite, '② 끄기 · 원점')}
    ${chip(px(3.6), 47, 74, C.turn, '③ 회전')}
    ${chip(px(0.5), 137, 70, C.ignite, '① 출력')}
    ${chip(px(4.2), 137, 70, C.ignite, '② 끄기')}
    ${chip(px(4.2) + 76, 137, 74, C.turn, '③ 회전')}
    <path d="M${px(2.2) + 56} 72 C ${px(2.2) + 60} 110, ${px(4.2) + 10} 100, ${px(4.2) + 20} 132" fill="none" stroke="${C.amber}" stroke-width="2" marker-end="url(#h-order)"/>
    <path d="M${px(3.6) + 36} 72 C ${px(3.6) + 40} 110, ${px(4.2) + 100} 100, ${px(4.2) + 110} 132" fill="none" stroke="${C.amber}" stroke-width="2" marker-end="url(#h-order)"/>
    ${text(px(4.2) + 120, 106, '②를 기다림', { size: 12, fill: C.amber })}`,
    '실행 순서 그림: 원점에 맞춘 끄기는 원점에서 실행되고, 그 뒤의 회전은 끄기를 기다린다',
  );
}

export const rocket = (
  x: number,
  y: number,
  o: { upperFlame?: boolean; lower?: boolean; lowerFlame?: boolean; lowerFall?: boolean },
) => {
  const upper = `<path d="M${x} ${y} q 14 14 14 34 v 30 h -28 v -30 q 0 -20 14 -34z" fill="#e9ecef" stroke="${C.ink}" stroke-width="2"/><circle cx="${x}" cy="${y + 34}" r="5" fill="${C.sky}" stroke="${C.ink}" stroke-width="1.5"/>`;
  const flame = (fx: number, fy: number) =>
    `<path d="M${fx - 9} ${fy} q 9 30 9 34 q 0 -4 9 -34z" fill="${C.ignite}" stroke="${C.ink}" stroke-width="1.5"/>`;
  const lowerY = y + 64 + (o.lowerFall ? 26 : 0);
  const lower = o.lower
    ? `<g ${o.lowerFall ? `transform="rotate(14 ${x} ${lowerY + 30})" opacity="0.75"` : ''}><rect x="${x - 16}" y="${lowerY}" width="32" height="58" rx="3" fill="#c9ced4" stroke="${C.ink}" stroke-width="2"/><path d="M${x - 16} ${lowerY + 58} l -8 10 h 48 l -8 -10z" fill="#8f979f" stroke="${C.ink}" stroke-width="2"/>${o.lowerFlame ? flame(x, lowerY + 68) : ''}</g>`
    : '';
  return `${lower}${upper}${o.upperFlame ? flame(x, y + 64) : ''}`;
};

/** 발사: after a separation, the next stage burns only when an ignition is reserved. */
function launchFigure() {
  return svg(
    640,
    230,
    `${rocket(90, 20, { lower: true, lowerFlame: true })}${text(90, 222, '발사 · 1단이 밂', { size: 13, anchor: 'middle' })}
    <path d="M150 110h60" stroke="${C.amber}" stroke-width="3"/><path d="M206 102l12 8-12 8z" fill="${C.amber}"/>
    ${rocket(290, 20, { lower: true, lowerFall: true })}${text(290, 222, '분리 · 빈 1단이 떨어짐', { size: 13, anchor: 'middle' })}
    <path d="M350 80l60 -30" stroke="${C.dim}" stroke-width="2" stroke-dasharray="4 3"/><path d="M350 140l60 30" stroke="${C.dim}" stroke-width="2" stroke-dasharray="4 3"/>
    ${rocket(470, 14, {})}${text(470, 120, '출력 예약 없음', { size: 12, fill: C.dim, anchor: 'middle' })}${text(470, 136, '→ 꺼진 채 떨어짐', { size: 12, fill: C.dim, anchor: 'middle' })}
    ${rocket(580, 30, { upperFlame: true })}${text(580, 156, '출력 예약 있음', { size: 12, fill: C.amber, anchor: 'middle' })}${text(580, 172, '→ 2단이 밂', { size: 12, fill: C.amber, anchor: 'middle' })}
    ${mark(372, 24, 2)}${mark(150, 30, 1)}`,
    '발사 그림: 1단이 밀고, 분리 뒤 2단은 출력 예약이 있어야 켜진다',
  );
}

/** 결과: which way a flight missed, and two flights side by side. */
function resultFigure() {
  const cx = 170,
    cy = 112;
  return svg(
    640,
    230,
    `<defs>${arrowHead('h-res', C.amber)}</defs>
    <circle cx="${cx}" cy="${cy}" r="62" fill="#ffd98a14" stroke="${C.amber}" stroke-width="2" stroke-dasharray="6 4"/>
    <circle cx="${cx}" cy="${cy}" r="6" fill="${C.amber}"/>
    ${text(cx, cy - 74, '높음', { size: 13, anchor: 'middle' })}${text(cx, cy + 88, '낮음', { size: 13, anchor: 'middle' })}
    ${text(cx - 76, cy + 5, '늦음', { size: 13, anchor: 'end' })}${text(cx + 76, cy + 5, '이름', { size: 13 })}
    <path d="M${cx - 150} ${cy + 80} Q ${cx - 120} ${cy - 110}, ${cx + 26} ${cy - 92}" fill="none" stroke="${C.text}" stroke-width="2.5"/>
    <circle cx="${cx + 26}" cy="${cy - 92}" r="6" fill="${C.text}" stroke="${C.ink}" stroke-width="2"/>
    <path d="M${cx + 20} ${cy - 84} L ${cx + 6} ${cy - 16}" stroke="${C.amber}" stroke-width="2" marker-end="url(#h-res)"/>
    ${text(cx + 34, cy - 50, '높고 이름', { size: 12, fill: C.amber })}
    ${mark(cx - 110, cy - 70, 1)}
    <g transform="translate(360 30)">
      <rect width="250" height="160" rx="8" fill="${C.track}"/>
      <circle cx="40" cy="140" r="26" fill="#3d7f6f" stroke="${C.ink}" stroke-width="2"/>
      <path d="M58 122 Q 110 40, 220 30" fill="none" stroke="${C.dim}" stroke-width="2.5" stroke-dasharray="6 5"/>
      <path d="M58 122 Q 120 70, 228 70" fill="none" stroke="${C.amber}" stroke-width="2.5"/>
      <circle cx="200" cy="56" r="7" fill="none" stroke="${C.amber}" stroke-width="2"/>
      ${text(132, 22, '지난 비행', { size: 12, fill: C.dim })}${text(150, 94, '이번 비행', { size: 12, fill: C.amber })}
    </g>
    ${mark(372, 40, 2)}${text(485, 216, '같은 시각으로 맞춰 비교', { size: 12, fill: C.dim, anchor: 'middle' })}${mark(380, 212, 3)}`,
    '결과 그림: 목표에서 높음·낮음·늦음·이름으로 빗나간 쪽을 알려 주고, 지난 비행과 나란히 비교한다',
  );
}

/** 궤도 계산: the two dashed orbit lines and what they leave out. */
function orbitFigure() {
  return svg(
    640,
    230,
    `<ellipse cx="250" cy="118" rx="150" ry="92" fill="none" stroke="${C.amber}" stroke-width="2.5" stroke-dasharray="9 6"/>
    <ellipse cx="226" cy="118" rx="100" ry="70" fill="none" stroke="${C.sky}" stroke-width="2.5" stroke-dasharray="6 6"/>
    <circle cx="210" cy="118" r="38" fill="#3d7f6f" stroke="${C.ink}" stroke-width="2.5"/>
    <circle cx="326" cy="118" r="6" fill="#e9ecef" stroke="${C.ink}" stroke-width="2"/>
    <path d="M326 110 l 0 -26" stroke="${C.ignite}" stroke-width="3"/><path d="M320 88l6 -10 6 10z" fill="${C.ignite}"/>
    ${text(412, 124, '← 예약한 추진', { size: 12, fill: C.ignite })}
    ${mark(140, 70, 1)}${text(98, 40, '지금 궤도', { size: 13, fill: C.sky })}
    ${mark(420, 60, 2)}${text(434, 40, '추진을 반영한 궤도', { size: 13, fill: C.amber })}
    <g opacity="0.55"><circle cx="560" cy="170" r="16" fill="#9aa3ab" stroke="${C.ink}" stroke-width="2"/>${text(560, 210, '다른 천체', { size: 12, fill: C.dim, anchor: 'middle' })}<path d="M545 155 l30 30 M575 155 l-30 30" stroke="#e5484d" stroke-width="3"/></g>
    ${mark(520, 132, 3)}`,
    '궤도 계산 그림: 하늘색 점선은 지금 궤도, 주황 점선은 예약한 추진을 반영한 궤도, 다른 천체는 계산에 넣지 않는다',
  );
}

/** 메달: the three medals and the fuel line of the budget medal. */
function medalFigure() {
  const badge = (x: number, kind: 'success' | 'budget' | 'clean', label: string, sub: string) =>
    `<g transform="translate(${x} 18)">${medalBadge(kind, true, 64).replace('<svg', '<svg x="-32" y="0"')}${text(0, 96, label, { size: 15, anchor: 'middle' })}${text(0, 116, sub, { size: 12, fill: C.dim, anchor: 'middle' })}</g>`;
  return svg(
    640,
    210,
    `${badge(110, 'success', '성공', '목표를 채움')}${badge(320, 'budget', '예산 안', '연료 · 추진 90% 이하')}${badge(530, 'clean', '무손상', '예산 안 + 하중 한계 미만')}
    <g transform="translate(220 160)"><rect width="200" height="16" rx="8" fill="${C.track}" stroke="${C.ink}" stroke-width="2"/><rect x="2" y="2" width="150" height="12" rx="6" fill="${C.ignite}"/><line x1="180" y1="-6" x2="180" y2="22" stroke="${C.amber}" stroke-width="2.5"/>${text(180, 40, '90%', { size: 12, fill: C.amber, anchor: 'middle' })}${text(76, 40, '쓴 연료', { size: 12, fill: C.dim, anchor: 'middle' })}</g>`,
    '메달 그림: 성공, 예산 안(연료 90% 이하), 무손상',
  );
}

/** 조작키: the keys on a keyboard. */
function keysFigure() {
  const key = (x: number, y: number, w: number, label: string, hint: string, hot = true) =>
    `<g><rect x="${x}" y="${y}" width="${w}" height="40" rx="6" fill="${hot ? '#3b414a' : '#23272d'}" stroke="${C.ink}" stroke-width="2"/><rect x="${x + 3}" y="${y + 3}" width="${w - 6}" height="28" rx="4" fill="${hot ? '#4a515b' : '#2a2f36'}"/>${text(x + w / 2, y + 23, label, { size: 14, anchor: 'middle', fill: hot ? C.text : '#5d656f' })}${hint ? text(x + w / 2, y + 58, hint, { size: 11, fill: C.amber, anchor: 'middle' }) : ''}</g>`;
  return svg(
    640,
    250,
    `${key(20, 10, 56, 'Esc', '메뉴')}${key(110, 10, 44, '1', '1배속')}${key(166, 10, 44, '4', '4배속')}
    ${key(20, 90, 70, 'Tab', '단 선택')}${key(140, 90, 44, 'W', '')}${key(250, 90, 44, 'R', '다시 발사')}
    ${key(88, 170, 44, 'A', '')}${key(140, 170, 44, 'S', '')}${key(192, 170, 44, 'D', '')}${text(162, 238, 'WASD · 지도 이동', { size: 11, fill: C.amber, anchor: 'middle' })}
    ${key(270, 170, 44, 'C', '따라가기')}
    ${key(340, 170, 190, 'Space', '발사 · 일시정지')}
    <g transform="translate(560 40)"><rect x="0" y="0" width="56" height="86" rx="28" fill="#3b414a" stroke="${C.ink}" stroke-width="2"/><line x1="28" y1="0" x2="28" y2="34" stroke="${C.ink}" stroke-width="2"/><rect x="23" y="12" width="10" height="18" rx="5" fill="${C.amber}" stroke="${C.ink}" stroke-width="1.5"/>${text(28, 110, '지도 위 · 확대', { size: 11, fill: C.amber, anchor: 'middle' })}${text(28, 126, '시간선 위 · 넘기기', { size: 11, fill: C.amber, anchor: 'middle' })}</g>`,
    '조작키 그림: Space 발사·일시정지, R 다시 발사, Esc 메뉴, C 따라가기, Tab 단 선택, 1·4 배속, WASD 지도 이동, 휠 확대',
  );
}

export const HELP_FIGURES: Record<string, () => string> = {
  plan: planFigure,
  order: orderFigure,
  launch: launchFigure,
  result: resultFigure,
  orbit: orbitFigure,
  medal: medalFigure,
  keys: keysFigure,
};
