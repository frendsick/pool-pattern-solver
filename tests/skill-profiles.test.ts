import { expect, it } from 'vitest';
import { evaluateStroke } from '../src/execution';
import { dist, vec } from '../src/geometry';
import { minCueTravel, shotGeometry, strokeForRoute } from '../src/shots';
import {
  ADVANCED, INTERMEDIATE, PROFESSIONAL, potProbability, routeReliability, sidespinReliability,
} from '../src/skill';
import { pocketById } from '../src/table';
import { tracePot } from '../src/throw';

const profiles = [INTERMEDIATE, ADVANCED, PROFESSIONAL];

function expectIncreasing([intermediate, advanced, professional]: number[]) {
  expect(intermediate).toBeGreaterThan(0);
  expect(advanced).toBeGreaterThan(intermediate);
  expect(professional).toBeGreaterThan(advanced);
  expect(professional).toBeLessThan(1);
}

it('improves both the Position Window pot estimate and sampled pot on a long shot', () => {
  const shot = shotGeometry(vec(88, 42), vec(50, 24), pocketById('BL'))!;
  const stroke = strokeForRoute(shot, 'follow', 0, minCueTravel(shot, 'follow'), INTERMEDIATE.hitMax)!;
  expectIncreasing(profiles.map(skill => potProbability(shot, shot.pocket, skill)));
  const pots = profiles.map(skill => evaluateStroke(shot, 'follow', 0, stroke, [], skill, false).pot);
  // Compare the same shot with the estimates in docs/skill-profiles.md.
  expect(pots.map(p => Math.round(p * 100))).toEqual([44, 59, 78]);
});

it.each([
  ['follow', 0, 25, 0, 3],
  ['draw', 0, 20, 0, 5],
  ['follow', 0, 75, 1, 5],
  ['follow', 0.5, 75, 1, 5],
  ['follow', -0.5, 75, 2, 5],
] as const)('improves the leave for %s with %s sidespin over %i inches and %i rails',
  (type, sidespin, travel, rails, radius) => {
    const base = shotGeometry(vec(53, 20), vec(74, 15), pocketById('BR'))!;
    const { g, trace, powerTravel } = tracePot(base, type, sidespin, [], travel)!;
    expect(trace.rails).toBe(rails);
    const stroke = strokeForRoute(g, type, sidespin, powerTravel, INTERMEDIATE.hitMax)!;
    // Keep the intended stroke fixed and condition on the pot. Better
    // potting alone should not get credit for better speed control.
    expectIncreasing(profiles.map(skill => {
      const result = evaluateStroke(g, type, sidespin, stroke, [], skill, false,
        p => Number(dist(p, trace.end) <= radius));
      return result.joint / result.pot;
    }));
  });

it('keeps a delivery cost for long draw and moderate sidespin at all levels', () => {
  expectIncreasing(profiles.map(skill => routeReliability('draw', 60, skill)));
  expectIncreasing(profiles.map(skill => sidespinReliability(0.5, 40, skill)));
});
