import { describe, expect, it } from 'vitest';
import { vec } from '../src/geometry';
import { MAX_X, MAX_Y, MIN_X } from '../src/table';
import { cushions, exercises, holdsPosition, recommend } from '../scripts/pattern-cases';

describe('golden: stay on the line of the 9', () => {
  it.each(exercises)('$id leaves a simple 9 without moving away from contact', example => {
    const pattern = recommend(example);
    expect(pattern).not.toBeNull();
    expect(holdsPosition(pattern)).toBe(true);
  });

  it('rejects a detour, an unnecessary cut or an incomplete Pattern', () => {
    const pattern = recommend(exercises[0])!;
    const [eight, nine] = pattern.shots;
    const original = eight.landing;
    eight.landing = vec(eight.ghost.x + 10, eight.ghost.y);
    expect(holdsPosition(pattern)).toBe(false);
    eight.landing = original;
    nine.cutDeg = 35;
    expect(holdsPosition(pattern)).toBe(false);
    expect(holdsPosition(null)).toBe(false);
  });
});

it('reports observed rail order without counting endpoints or curve vertices', () => {
  const path = [vec(MAX_X, 12), vec(23, 24), vec(MIN_X, 43), vec(12, MAX_Y), vec(17, 26)];
  expect(cushions(path)).toBe('LT');
  expect(cushions(path.reverse())).toBe('TL');
});
