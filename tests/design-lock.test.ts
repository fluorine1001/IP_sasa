import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

// The design is fixed (2026-11-20, user's choice): the riveted control-room console.
// These checks fail if a page stops loading it, or another colour scheme creeps in.
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : [p];
  });

describe('디자인 고정: 관제실 리벳 철판', () => {
  it('게임과 제작소 시험 비행이 같은 디자인 묶음을 불러온다', () => {
    expect(readFileSync('src/main.ts', 'utf8')).toContain("import './ui/game-style'");
    expect(readFileSync('src/editor/main.ts', 'utf8')).toContain("import '../ui/game-style'");
    const bundle = readFileSync('src/ui/game-style.ts', 'utf8');
    // The console look is the last word: nothing is imported after it.
    expect(bundle.trim().split('\n').at(-1)).toBe("import './themes.css';");
  });
  it('리벳 철판 값이 그대로다 (철판·머리띠·경고 줄무늬·초록 판독창)', () => {
    const css = readFileSync('src/ui/themes.css', 'utf8');
    for (const value of [
      '--k-surface: #474e57',
      '--k-head: #22262c',
      'repeating-linear-gradient(-45deg, #ffbe3d',
      '--well-ink: #9cf28a',
    ])
      expect(css).toContain(value);
  });
  it('다른 색 체계나 테마 전환 장치가 없다', () => {
    for (const f of files('src').filter((p) => /\.(css|ts)$/.test(p))) {
      const text = readFileSync(f, 'utf8');
      expect(text, f).not.toMatch(/data-theme\s*=|dataset\.theme|\[data-theme/);
    }
  });
});
