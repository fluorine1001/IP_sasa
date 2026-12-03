/* Every keyboard shortcut in one list, grouped by what it works on (user, 2026-12-03: the
 * lists in settings, the flight manual and the pause menu had drifted apart, and a longer
 * list would be hard to search). A new shortcut is added here once, under its group, and
 * every screen that lists keys shows it. */

export type Shortcut = {
  /** Alternatives; each is a combination pressed together, e.g. [['Ctrl', 'Z']]. */
  keys: string[][];
  action: string;
  /** A short extra line (a modifier that changes it, where it works). */
  note?: string;
  /** The two keys are the ends of a run (1–5), not two keys. */
  range?: boolean;
};
export type ShortcutGroup = {
  id: 'flight' | 'plan' | 'map' | 'menu';
  title: string;
  /** Where the group's keys work. */
  where: string;
  keys: Shortcut[];
};

export const SHORTCUTS: ShortcutGroup[] = [
  {
    id: 'flight',
    title: '비행',
    where: '임무 화면',
    keys: [
      { keys: [['Space']], action: '발사 · 일시정지' },
      { keys: [['R']], action: '다시 발사' },
      { keys: [['E']], action: '끝까지 바로 비행' },
      { keys: [['1'], ['4']], action: '1배속 · 4배속' },
      { keys: [['Esc']], action: '일시정지 메뉴' },
    ],
  },
  {
    id: 'plan',
    title: '계획 편집',
    where: '발사 전',
    keys: [
      { keys: [['←'], ['→']], action: '고른 예약 옮기기', note: 'Shift를 누르면 1초씩' },
      { keys: [['Delete']], action: '고른 예약 지우기' },
      { keys: [['Ctrl', 'Z']], action: '되돌리기' },
      { keys: [['Ctrl', 'Shift', 'Z']], action: '다시 하기' },
      { keys: [['Ctrl', 'S']], action: '진행 저장', note: '다음에 이 임무를 열면 이어서' },
      { keys: [['Ctrl', 'Delete']], action: '저장한 진행 지우기', note: '두 번 눌러 확인' },
    ],
  },
  {
    id: 'map',
    title: '지도와 시점',
    where: '임무 화면',
    keys: [
      { keys: [['W', 'A', 'S', 'D']], action: '지도 이동', note: 'Shift를 누르면 빠르게' },
      { keys: [['휠']], action: '확대 · 축소', note: '시간선 위에서는 옆으로 넘기기' },
      { keys: [['C']], action: '시점 바꾸기', note: '본체 → 분리체 → 자유' },
      { keys: [['H']], action: '패널 모두 접기 · 펴기' },
    ],
  },
  {
    id: 'menu',
    title: '메뉴',
    where: '메뉴 화면',
    keys: [
      { keys: [['Esc']], action: '뒤로' },
      // Chapters and lessons may grow in number; the keys run 1–9 (Digit1–9) whatever
      // the count, so the row shows the run rather than today's last number.
      { keys: [['1'], ['9']], range: true, action: '챕터 · 튜토리얼 고르기' },
      { keys: [['Enter']], action: '고른 튜토리얼 시작' },
    ],
  },
];

/** One shortcut's keys as key caps: "Ctrl Z", alternatives joined by "·" ("1 · 4"),
 * a run of keys as "1–5". */
export function keyCaps(s: Shortcut) {
  const cap = (k: string) => `<kbd>${k}</kbd>`;
  if (s.range && s.keys.length === 2) return `${cap(s.keys[0][0])}–${cap(s.keys[1][0])}`;
  return s.keys
    .map((combo) =>
      combo.length === 4 && combo.join('') === 'WASD'
        ? combo.map(cap).join('')
        : combo.map(cap).join(' '),
    )
    .join(' · ');
}

/** The groups as rows for a list: [group title, [key caps, action (+ note)][]]. */
export function shortcutRows(groups = SHORTCUTS): [string, [string, string][]][] {
  return groups.map((g) => [
    `${g.title} <small>${g.where}</small>`,
    g.keys.map((s) => [keyCaps(s), s.note ? `${s.action} <small>(${s.note})</small>` : s.action]),
  ]);
}

/** Grouped definition lists, one titled section per group. */
export function shortcutSections(groups = SHORTCUTS, className = 'shortcut-list') {
  return shortcutRows(groups)
    .map(
      ([title, rows]) =>
        `<section class="shortcut-group"><h4>${title}</h4><dl class="${className}">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl></section>`,
    )
    .join('');
}
