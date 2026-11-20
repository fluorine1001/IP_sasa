/* Canvas mirror of src/ui/tokens.css. Canvas cannot read CSS variables cheaply every
 * frame, so the few colours the renderer needs are repeated here with the same names.
 * Keep the two files in step (tests/palette.test.ts checks it). */
export const palette = {
  n950: '#0b0f24',
  n900: '#121735',
  n700: '#3d4b7c',
  n300: '#dde1f0',
  n50: '#ffffff',
  amber400: '#ffbe3d',
  green400: '#7fd35a',
  red200: '#ffaaa0',
  red400: '#f05a4f',
  yellow400: '#ffd84a',
  sky200: '#a9ddff',
  sky400: '#56b4f0',
  /** Turn reservations (--cmd-turn). */
  teal400: '#3db6a6',
} as const;
