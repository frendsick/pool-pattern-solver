// The final ball (the 9) gets a Route too — but no next Position Window to
// reach, so it is chosen for SAFETY (issue #18, ADR-0006, CONTEXT.md: Route /
// Run-out Probability). The pocket x shot type maximizing P(pot) x P(no
// scratch | pot) at minimal natural travel. The reported probability
// counts only strokes that both make the pot and avoid the scratch.

import { describe, it, expect } from 'vitest';
import { vec } from '../src/geometry';
import { Layout } from '../src/table';
import { INTERMEDIATE } from '../src/skill';
import { evaluateStroke } from '../src/execution';
import { finalSafetyRoute } from '../src/route';
import { sceneForStep } from '../src/scene';
import { minCueTravel, minStrokeTravel, strokeForRoute } from '../src/shots';
import { solve, solveFromCue } from '../src/solver';

describe('final ball safety Route (issue #18)', () => {
  it('assigns the final ball a real Route that the diagram draws', () => {
    const layout: Layout = {
      seed: 0,
      balls: [
        { num: 7, pos: vec(25, 35) },
        { num: 8, pos: vec(50, 15) },
        { num: 9, pos: vec(75, 35) },
      ],
    };
    const pattern = solve(layout, INTERMEDIATE)!;
    expect(pattern).not.toBeNull();
    const nine = pattern.shots[2];
    // No null pot-only shot anymore: it carries a shot type, a traced cue path,
    // and a landing ghost — but never a next Position Window.
    expect(nine.type).not.toBeNull();
    expect(nine.path).not.toBeNull();
    expect(nine.path!.length).toBeGreaterThanOrEqual(2);
    expect(nine.landing).not.toBeNull();
    expect(nine.zone).toBeNull();

    // The renderer draws the cue path + landing like every other shot: the
    // final step's Scene exposes the route geometry without any animation.
    const scene = sceneForStep(layout, pattern, pattern.shots.length + 1, INTERMEDIATE);
    expect(scene.shot).not.toBeNull();
    expect(scene.shot!.path).not.toBeNull();
    expect(scene.shot!.landing).not.toBeNull();
  });

  it('plays a straight-in 9 as a safe stop and keeps the cue off a scratch', () => {
    // Cue dead behind the 9, straight into the top side pocket: the stop shot
    // (easiest type) leaves the cue put — no scratch — and wins the tie-break.
    const route = finalSafetyRoute(vec(50, 16), vec(50, 25), INTERMEDIATE)!;
    expect(route).not.toBeNull();
    expect(route.pocket.id).toBe('TS');
    expect(route.type).toBe('stop');
    expect(route.potProb).toBeGreaterThan(0.95);
    expect(route.noScratch).toBeCloseTo(1, 5);
  });

  it('keeps the longer straight 9 safe when stopping would require a faster hit', () => {
    const route = finalSafetyRoute(vec(50, 8), vec(50, 25), INTERMEDIATE)!;
    expect(route.pocket.id).toBe('TS');
    expect(route.potProb).toBeGreaterThan(0.95);
    expect(route.noScratch).toBeCloseTo(1, 5);
    expect(route.rails).toBe(0);
    expect(route.travel).toBeLessThan(6);
  });

  it('tries a firmer stroke when the slowest pot loses the required spin', () => {
    const route = finalSafetyRoute(vec(75, 25), vec(34, 25), INTERMEDIATE)!;
    expect(route.noScratch).toBeGreaterThan(0.95);
    const soft = minCueTravel(route.g, route.type);
    expect(strokeForRoute(route.g, route.type, 0, soft, INTERMEDIATE.hitMax)).toBeNull();
    expect(route.powerTravel).toBeGreaterThanOrEqual(minStrokeTravel(route.g, route.type));
  });

  it('prices a finish with an intended scratch from actual deviations', () => {
    const route = finalSafetyRoute(vec(54.5, 31), vec(47, 40), INTERMEDIATE)!;
    expect(route).not.toBeNull();
    expect(route.noScratch).toBeLessThan(0.5);
  });

  it('folds the final-leg scratch risk into the reported run-out probability', () => {
    // Solve the single-ball leg from the forced-scratch cue placement so the
    // arrival position is fixed (the multi-ball solver would route around it).
    const layout: Layout = { seed: 0, balls: [{ num: 9, pos: vec(47, 40) }] };
    const pattern = solveFromCue(layout, INTERMEDIATE, 0, vec(54.5, 31))!;
    expect(pattern).not.toBeNull();
    expect(pattern.shots).toHaveLength(1);
    const nine = pattern.shots[0];
    const route = finalSafetyRoute(vec(54.5, 31), vec(47, 40), INTERMEDIATE, true)!;
    expect(nine.type).toBe(route.type);
    expect(nine.pocket.id).toBe(route.pocket.id);

    const sample = evaluateStroke(route.g, route.type, 0, route.stroke, [], INTERMEDIATE, true);
    expect(nine.potProb).toBeCloseTo(sample.pot, 8);
    expect(pattern.score).toBeCloseTo(sample.safe, 8);
    expect(pattern.score).toBeCloseTo(nine.potProb * route.noScratch, 8);
    // Collapsed well below the per-shot acceptance bar generation rejects on.
    expect(pattern.score).toBeLessThan(0.49);
  });
});
