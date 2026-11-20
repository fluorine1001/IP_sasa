/** Canvas text uses the same bundled family as the interface (see src/ui/tokens.css). */
const FAMILY = "'Jua', 'Pretendard Variable', 'Malgun Gothic', 'Apple SD Gothic Neo', sans-serif";
/** The game's one face has one weight: `weight` is accepted for callers but never faked. */
/** Map words are read from the same distance as the panels: 1.2× the size asked (15 → 18px). */
export const CANVAS_TEXT_SCALE = 1.2;
export const canvasFont = (size = 13, _weight: 'normal' | 'bold' | number = 'normal') =>
  `${Math.round(size * CANVAS_TEXT_SCALE)}px ${FAMILY}`;
