import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { SHORTCUTS, keyCaps } from '../src/ui/shortcuts';
import { startView, startLength } from '../src/screens/flight/start-view';
import { parseStage } from '../src/stages/validation';
import { craftScale, hullSize } from '../src/world/hull';

describe('단축키 목록', () => {
  it('분류마다 키가 있고, 한 분류 안에 같은 키가 두 번 나오지 않는다', () => {
    for (const g of SHORTCUTS) {
      expect(g.keys.length, g.title).toBeGreaterThan(0);
      const caps = g.keys.map(keyCaps);
      expect(new Set(caps).size, g.title).toBe(caps.length);
    }
  });
  it('떨어진 두 키와 이어진 범위를 구분해 쓴다', () => {
    expect(keyCaps({ keys: [['1'], ['4']], action: '' })).toBe('<kbd>1</kbd> · <kbd>4</kbd>');
    expect(keyCaps({ keys: [['1'], ['5']], range: true, action: '' })).toBe(
      '<kbd>1</kbd>–<kbd>5</kbd>',
    );
  });
});

describe('임무 시작 화면', () => {
  const stages = readdirSync('data/stages')
    .map((f) => JSON.parse(readFileSync('data/stages/' + f, 'utf8')))
    .filter(Boolean)
    .map((s) => parseStage(s));
  it('어느 임무든 로켓이 같은 크기로 보이게 맞추고 로켓을 가운데 둔다', () => {
    for (const s of stages) {
      const view = startView(s, 1440, 900);
      const count = s.rocket ? Math.max(1, s.rocket.parts.length) : 1;
      const onScreen = hullSize(count, false, craftScale(s)).length * view.zoom;
      expect(onScreen, s.title).toBeCloseTo(startLength(1440, 900), 6);
      const d = Math.hypot(view.x - s.spawn.position.x, view.y - s.spawn.position.y);
      expect(d, s.title).toBeLessThan(hullSize(count, false, craftScale(s)).length);
    }
  });
});
