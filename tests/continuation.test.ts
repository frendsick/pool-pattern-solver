import { describe, it, expect, vi } from 'vitest';
import { editCue } from '../src/continuation';
import { vec } from '../src/geometry';
import { Layout } from '../src/table';
import { INTERMEDIATE } from '../src/skill';
import { finalSafetyRoute } from '../src/route';
import * as solver from '../src/solver';
import { gateFor, surfacesForLayout } from '../src/value';

const layout: Layout = {
  seed: 0,
  balls: [
    { num: 7, pos: vec(25, 35) },
    { num: 8, pos: vec(50, 15) },
    { num: 9, pos: vec(75, 35) },
  ],
};

describe('fixed-cue continuation solver', () => {
  const pattern = solver.solve(layout, INTERMEDIATE);
  if (!pattern) throw new Error('fixture failed to solve');
  const original = { pattern, placements: [] };
  const eight = { index: 1, cue: vec(61, 39) };

  it('solves a full Pattern from an exact opening Ball in Hand cue', () => {
    const fixed = solver.solveFromCue(layout, INTERMEDIATE, 0, pattern.shots[0].cuePos);

    expect(fixed).not.toBeNull();
    expect(fixed!.shots.map((s) => s.ball.num)).toEqual([7, 8, 9]);
    expect(fixed!.score).toBeGreaterThan(0);
    expect(fixed!.shots[0].explanation).toMatch(/^Ball in hand:/);
  });

  it('prices only the selected leave as exact and permits a downstream fork', () => {
    const surfaces = surfacesForLayout(layout, INTERMEDIATE);
    const first = editCue(layout, INTERMEDIATE, original, eight)!;
    const suffix = solver.solveFromCue(layout, INTERMEDIATE, 1, eight.cue)!;
    const old = solver.solveFromCue(layout, INTERMEDIATE, 1, pattern.shots[1].cuePos)!;
    expect(first.pattern.shots[0]).toBe(pattern.shots[0]);
    expect(first.pattern.shots.slice(1)).toEqual(suffix.shots);
    expect(first.pattern.shots[1].zone).not.toBeNull();
    expect(first.pattern.score).toBeCloseTo(pattern.score / old.score * suffix.score, 12);

    const ball = layout.balls[2].pos;
    const arrival = first.pattern.shots[2];
    const normal = finalSafetyRoute(arrival.cuePos, ball, INTERMEDIATE)!;
    const exact = finalSafetyRoute(arrival.cuePos, ball, INTERMEDIATE, true)!;
    expect(arrival.potProb).toBe(normal.potProb);
    expect(arrival.potProb).not.toBe(exact.potProb);

    const nine = { index: 2, cue: vec(67, 25) };
    const second = editCue(layout, INTERMEDIATE, first, nine)!;
    const selected = finalSafetyRoute(nine.cue, ball, INTERMEDIATE, true)!;
    expect(second.placements).toEqual([eight, nine]);
    expect(second.pattern.shots[1]).toBe(first.pattern.shots[1]);
    expect(second.pattern.shots[2].cuePos).toEqual(nine.cue);
    expect(second.pattern.score).toBeCloseTo(first.pattern.score / exact.value * selected.value, 12);
    expect(surfacesForLayout(layout, INTERMEDIATE)).toBe(surfaces);
    expect(original.placements).toEqual([]);
    expect(first.placements).toEqual([eight]);
  });

  it('keeps the active Pattern and placements if a replacement fails', () => {
    const first = editCue(layout, INTERMEDIATE, original, eight)!;
    const before = first.pattern.shots.slice();
    const score = first.pattern.score;
    const invalid = { index: 1, cue: layout.balls[1].pos };
    expect(editCue(layout, INTERMEDIATE, first, invalid)).toBeNull();
    expect(first.pattern.shots).toEqual(before);
    expect(first.pattern.score).toBe(score);
    expect(first.placements).toEqual([eight]);
  });

  it.each([null, 0])('uses a prefix of one when the old continuation scores %s', score => {
    const nine = { index: 2, cue: vec(43, 26) };
    const suffix = solver.solveFromCue(layout, INTERMEDIATE, 2, nine.cue)!;
    const solveCue = vi.spyOn(solver, 'solveFromCue')
      .mockReturnValueOnce(suffix)
      .mockReturnValueOnce(score === null ? null : { ...suffix, score });
    try {
      const edited = editCue(layout, INTERMEDIATE, original, nine)!;
      expect(edited.pattern.score).toBe(suffix.score);
    } finally { solveCue.mockRestore(); }
  });

  it('uses the active probability when revisiting an earlier shot', () => {
    const nine = { index: 2, cue: vec(43, 26) };
    const later = editCue(layout, INTERMEDIATE, original, nine)!;
    const earlier = editCue(layout, INTERMEDIATE, later, eight)!;
    const old = solver.solveFromCue(layout, INTERMEDIATE, 1, later.pattern.shots[1].cuePos)!;
    const replacement = solver.solveFromCue(layout, INTERMEDIATE, 1, eight.cue)!;
    expect(earlier.placements).toEqual([eight]);
    expect(earlier.pattern.score).toBeCloseTo(later.pattern.score / old.score * replacement.score, 12);
  });

  it('replaces a leave without replaying the opening or changing earlier shots', () => {
    const opening = { index: 0, cue: pattern.shots[0].cuePos };
    const placed = editCue(layout, INTERMEDIATE, original, opening)!;
    const nine = { index: 2, cue: placed.pattern.shots[2].cuePos };
    const first = editCue(layout, INTERMEDIATE, placed, nine)!;
    const replacement = { index: 2, cue: vec(nine.cue.x + 0.1, nine.cue.y) };
    const solveCue = vi.spyOn(solver, 'solveFromCue');
    try {
      const edited = editCue(layout, INTERMEDIATE, first, replacement)!;
      expect(solveCue.mock.calls.map(([, , index]) => index)).toEqual([2, 2]);
      expect(edited.pattern.shots[0]).toBe(first.pattern.shots[0]);
      expect(edited.pattern.shots[1]).toBe(first.pattern.shots[1]);
      expect(edited.placements).toEqual([opening, replacement]);
    } finally { solveCue.mockRestore(); }
  });

  it('builds a live single-leg preview to the already selected next window', () => {
    const shot = pattern.shots[0];
    if (!shot.zone) throw new Error('fixture has no next window');

    const preview = solver.previewLegFromCue(layout, INTERMEDIATE, 0, shot.cuePos, shot.zone);

    expect(preview).not.toBeNull();
    expect(preview!.ball.num).toBe(7);
    expect(preview!.zone).toBe(shot.zone);
    expect(preview!.path?.length).toBeGreaterThan(1);
    expect(preview!.landing).not.toBeNull();
    expect(preview!.eNext).toBeGreaterThan(0);
  });

  it('preserves absolute backward-surface gates for mid-rack suffix zones', () => {
    const rack: Layout = {
      seed: 15,
      balls: (
        [
          [1, 37.8, 18.1], [2, 74.2, 8.1], [3, 84.4, 18.1],
          [4, 30, 7.6], [5, 36.2, 25.1], [6, 91.7, 14.6],
          [7, 57.4, 32.6], [8, 78.8, 37], [9, 10.9, 10.4],
        ] as const
      ).map(([num, x, y]) => ({ num, pos: vec(x, y) })),
    };
    const full = solver.solve(rack, INTERMEDIATE);
    if (!full) throw new Error('rack fixture failed to solve');
    const surfaces = surfacesForLayout(rack, INTERMEDIATE);
    const suffix = solver.solveFromCue(rack, INTERMEDIATE, 1, full.shots[1].cuePos, surfaces);

    expect(suffix).not.toBeNull();
    expect(suffix!.shots[0].ball.num).toBe(2);
    expect(suffix!.shots[0].zone!.nextValue).toBe(gateFor(surfaces, 3));
  });
});
