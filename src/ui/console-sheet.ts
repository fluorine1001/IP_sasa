// The menu screens' console sheet (2026-12-01), in the look the user set on the settings
// screen: the sheet floats on the title screen's painted sky, a small title, an amber arrow
// key for the way back, tabs with a lamp, and one sunk plate with grooved rows.
// See console-sheet.css; 탐사 임무 · 튜토리얼 · 비행 안내서 use it.
import './console-sheet.css';

/** The amber arrow key back to the title, with its name on a delayed tooltip. */
export function backKey(label = '처음 화면') {
  return `<button id="back" class="ui-btn cs-back" aria-label="${label}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5l-7 7 7 7M4 12h16"/></svg><span class="cs-tip" aria-hidden="true">${label}</span></button>`;
}

/** Line icons for tabs (24 × 24, drawn with the current colour). */
export const CS_ICONS = {
  plan: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M8 14h3M14 14h3"/>',
  order: '<path d="M5 6h10M5 12h14M5 18h8"/><path d="M18 4l2 2-2 2"/>',
  launch:
    '<path d="M12 3c3 2 4.5 5.5 4.5 9.5V16h-9v-3.5C7.5 8.5 9 5 12 3z"/><path d="M9.5 16l-1.5 4M14.5 16l1.5 4M12 16v5"/>',
  result:
    '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="0.8"/>',
  orbit:
    '<ellipse cx="12" cy="12" rx="9" ry="5" transform="rotate(-25 12 12)"/><circle cx="12" cy="12" r="2.5"/><circle cx="19" cy="8.5" r="1.2"/>',
  medal:
    '<circle cx="12" cy="14" r="5.5"/><path d="M9 3l3 5.5L15 3"/><path d="M10.2 14l1.3 1.3 2.6-2.6"/>',
  keys: '<rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M6 10h1M10 10h1M14 10h1M18 10h0M7 14h10"/>',
} as const;
export function csIcon(path: string) {
  return `<svg class="cs-icon" viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
}
