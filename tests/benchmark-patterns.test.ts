import { describe, expect, it, vi } from 'vitest';
import * as routes from '../src/route';
import { vec } from '../src/geometry';
import { MAX_X, MAX_Y, MIN_X } from '../src/table';
import { cushions, exercises, holdsPosition, recommend } from '../scripts/pattern-cases';

describe('golden: stay on the line of the 9', () => {
  it('holds position from Ball in Hand', () => {
    expect(holdsPosition(recommend(exercises[1]))).toBe(true);
  });

  it('holds position on the straight corner pot unless switching pockets improves the run-out', () => {
    const example = exercises[0];
    const open = recommend(example)!;
    const propose = routes.routeCandidates;
    // Keep both pockets available on the 9. Isolate the straight 8 to
    // distinguish position play from the cost of the long corner pot.
    const corner = vi.spyOn(routes, 'routeCandidates').mockImplementation((g, ...args) =>
      g.pocket.id === 'BR' ? propose(g, ...args) : [],
    );
    try {
      const straight = recommend(example)!;
      expect(holdsPosition(straight)).toBe(true);
      if (!holdsPosition(open)) {
        expect(open.shots[0].pocket.id).not.toBe('BR');
        expect(open.score * 0.98).toBeGreaterThan(straight.score);
      }
    } finally { corner.mockRestore(); }
  });

  it('rejects a detour, an unnecessary cut or an incomplete Pattern', () => {
    const pattern = recommend(exercises[1])!;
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
