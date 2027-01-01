import { expect, it, vi } from 'vitest';
import * as generator from '../src/generator';
import { vec } from '../src/geometry';
import { packPuzzle, solveRequest, unpackPuzzle, type GenerationRequest } from '../src/generation';
import { clampCuePosition, pointInPolygons } from '../src/interaction';
import { originWindowForStep, sceneForStep } from '../src/scene';
import { ADVANCED, INTERMEDIATE, PROFESSIONAL } from '../src/skill';
import { surfacesForLayout } from '../src/value';
import { solve, solveFromCue } from '../src/solver';

function solved(request: GenerationRequest) {
  const result = solveRequest(request);
  if (typeof result === 'string') throw new Error(result);
  return result;
}

it.each([2, 9])('preserves the complete %i-ball puzzle across the worker boundary', (ballCount) => {
  // Use the known full-rack fixture so transport checks need only one solve.
  const balls = [
    [1, 37.8, 18.1], [2, 74.2, 8.1], [3, 84.4, 18.1], [4, 30, 7.6],
    [5, 36.2, 25.1], [6, 91.7, 14.6], [7, 57.4, 32.6], [8, 78.8, 37], [9, 10.9, 10.4],
  ].slice(-ballCount).map(([num, x, y]) => ({ num, pos: vec(x, y) }));
  const layout = { seed: 15, balls };
  const original = { layout, pattern: solve(layout, INTERMEDIATE)! };
  expect(original.pattern).not.toBeNull();
  const message = structuredClone(packPuzzle(original, INTERMEDIATE));
  const restored = unpackPuzzle(message, INTERMEDIATE);

  expect(restored.pattern.shots.map((shot) => shot.ball.num)).toEqual(
    Array.from({ length: ballCount }, (_, i) => 10 - ballCount + i),
  );
  expect(packPuzzle(restored, INTERMEDIATE)).toEqual(packPuzzle(original, INTERMEDIATE));
  // Later cue-placement solves must reuse the received grids, not rebuild them.
  expect(surfacesForLayout(restored.layout, INTERMEDIATE)[1]!.grid).toBe(message.surfaces[1]!.grid);
  for (const step of [0, 1, 3, ballCount + 1]) {
    expect(sceneForStep(restored.layout, restored.pattern, step, INTERMEDIATE)).toEqual(
      sceneForStep(original.layout, original.pattern, step, INTERMEDIATE),
    );
  }
});

it('regenerates a shared layout with its original profile and solves it with the selected one', () => {
  const request = { seed: 5, ballCount: 2, generated: 'professional' } as const;
  const original = solved({ ...request, skill: 'professional' });
  const { layout, pattern } = original.puzzle;
  expect(pattern.score).toBe(solve(layout, PROFESSIONAL)!.score);

  const changed = solved({ layout, skill: 'intermediate', placements: [] });
  expect(changed.puzzle.layout.balls).toEqual(layout.balls);
  expect(changed.puzzle.pattern.score).toBeLessThan(pattern.score);
  expect(changed.surfaces[1]!.grid).not.toEqual(original.surfaces[1]!.grid);
  // Both profiles can accept the same first candidate for this seed.
  const generate = vi.spyOn(generator, 'generatePuzzle');
  try {
    expect(solveRequest({ ...request, skill: 'intermediate' })).toEqual(changed);
    expect(generate).toHaveBeenCalledWith(request.seed, request.ballCount, PROFESSIONAL);
  } finally { generate.mockRestore(); }
});

function threeBalls() {
  return { seed: 0, balls: [
    { num: 7, pos: vec(25, 35) },
    { num: 8, pos: vec(50, 15) },
    { num: 9, pos: vec(75, 35) },
  ] };
}

it('restores both solver and player Patterns with the new profile and exact cue positions', () => {
  const layout = threeBalls();
  const original = solve(layout, INTERMEDIATE)!;
  const opening = original.shots[0].cuePos;
  const leave = original.shots[1].cuePos;
  const message = structuredClone(solved({
    skill: 'advanced', layout, placements: [{ index: 0, cue: opening }, { index: 1, cue: leave }],
  }));
  const restored = unpackPuzzle(message, ADVANCED);
  const grids = surfacesForLayout(restored.layout, ADVANCED);
  expect(grids[2]!.grid).toBe(message.surfaces[2]!.grid);
  for (const pattern of [restored.pattern, restored.placed!]) {
    expect(pattern.shots[0].zone!.nextValue).toBe(grids[2]!.at);
  }
  expect(restored.placed!.shots[0].cuePos).toEqual(opening);
  const suffix = solveFromCue(restored.layout, ADVANCED, 1, leave)!;
  expect(restored.placed!.shots.slice(1)).toEqual(suffix.shots);
  expect(restored.placed!.score).toBeGreaterThan(0);
});

it('reports an unsolvable Layout before attempting any placements', () => {
  const cue = vec(50, 25);
  const layout = { seed: 1, balls: [{ num: 9, pos: vec(0, 0) }] };
  expect(solveRequest({ layout, skill: 'advanced', placements: [{ index: 0, cue }] })).toBe('unsolved');
});

it('rejects a switch if the chosen cue cannot start a continuation', () => {
  const layout = { seed: 1, balls: [{ num: 9, pos: vec(50, 25) }] };
  expect(solve(layout, ADVANCED)).not.toBeNull();
  const placements = [{ index: 0, cue: layout.balls[0].pos }];
  expect(solveRequest({ layout, skill: 'advanced', placements })).toBe('incompatible-placement');
});

it('rejects a switch if the new Route puts an Alternative Leave outside its Position Window', () => {
  const request = { seed: 1, ballCount: 2, generated: 'intermediate', skill: 'intermediate' } as const;
  const { layout, pattern } = unpackPuzzle(solved(request), INTERMEDIATE);
  const cue = vec(47, 35);
  expect(pointInPolygons(cue, originWindowForStep(pattern, 3, INTERMEDIATE))).toBe(true);
  expect(solveFromCue(layout, PROFESSIONAL, 1, cue)).not.toBeNull();
  const placements = [{ index: 1, cue }];
  expect(solveRequest({ layout, skill: 'professional', placements })).toBe('incompatible-placement');
});

it('accepts a leave on the shared boundary of both Position Windows', () => {
  const request = { seed: 3, ballCount: 2, generated: 'intermediate', skill: 'intermediate' } as const;
  const { layout, pattern } = unpackPuzzle(solved(request), INTERMEDIATE);
  const window = originWindowForStep(pattern, 3, INTERMEDIATE);
  const cue = clampCuePosition(vec(45, 0), window, layout.balls.slice(1));
  const placements = [{ index: 1, cue }];
  const switched = solved({ layout, skill: 'professional', placements });
  expect(switched.puzzle.placed!.shots[1].cuePos).toEqual(cue);
});
