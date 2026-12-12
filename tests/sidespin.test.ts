import { describe, it, expect } from 'vitest';
import { vec, norm, dist, sub, scale } from '../src/geometry';
import { pocketById, Layout, MAX_Y, MIN_Y, TABLE_W } from '../src/table';
import { SIDESPINS, shotGeometry, minCueTravel, tracePath } from '../src/shots';
import {
  directionSigma,
  INTERMEDIATE,
  routeEase,
  sidespinReliability,
} from '../src/skill';
import { finalSafetyRoute } from '../src/route';
import { zoneContext, zoneValue } from '../src/zone';
import { solve, solveFromCue } from '../src/solver';
import { explainShot } from '../src/explain';
import type { PlannedShot } from '../src/solver';

describe('sidespin cue-ball model', () => {
  it('compares a one-rail follow with right spin to a playable natural two-rail follow', () => {
    const cue = vec(53, 20);
    const layout = { seed: 0, balls: [
      { num: 8, pos: vec(74, 15) },
      { num: 9, pos: vec(42, 17) },
    ] };
    const natural = solveFromCue(layout, { ...INTERMEDIATE, sidespinReliability: 0 }, 0, cue)!;
    const pattern = solveFromCue(layout, INTERMEDIATE, 0, cue)!;
    expect(natural.shots[0]).toMatchObject({ type: 'follow', rails: 2, sidespin: 0 });
    expect(pattern.shots[0]).toMatchObject({ type: 'follow', rails: 1 });
    expect(pattern.shots[0].sidespin).toBeGreaterThan(0);
    expect(pattern.shots[1].pocket).toBe(natural.shots[1].pocket);
    expect(pattern.shots[1].cutDeg).toBeLessThan(10);
    expect(pattern.score).toBeGreaterThan(natural.score);
  });

  it('chooses less spin from farther back on the same cut line', () => {
    const eight = vec(74, 15);
    const layout = { seed: 0, balls: [
      { num: 8, pos: eight },
      { num: 9, pos: vec(67, 40) },
    ] };
    const g = shotGeometry(vec(53, 20), eight, pocketById('BR'))!;
    const play = (distance: number) => {
      const cue = sub(g.ghost, scale(g.cueDir, distance));
      return solveFromCue(layout, INTERMEDIATE, 0, cue)!.shots;
    };
    const [near, nearNine] = play(10);
    const [far, farNine] = play(40);
    // Compare the same rebound. A change of pocket or an extra rail
    // would confound distance with a different positional problem.
    expect(near.pocket.id).toBe(g.pocket.id);
    expect(near.pocket.id).toBe(far.pocket.id);
    expect(nearNine.pocket.id).toBe(farNine.pocket.id);
    expect(near.rails).toBe(1);
    expect(far.rails).toBe(1);
    expect(far.sidespin).toBeGreaterThanOrEqual(0);
    expect(near.sidespin).toBeGreaterThan(far.sidespin);
    expect(nearNine.cutDeg).toBeLessThan(10);
    expect(farNine.cutDeg).toBeLessThan(25);
  });

  it('values onward position that only a spin-assisted rebound reaches', () => {
    const value = (reliability: number) => {
      const zone = zoneContext(vec(74, 15), pocketById('BR'), [vec(42, 17)], [],
        p => dist(p, vec(33, 41)) < 3 ? 1 : 0);
      return zoneValue(vec(53, 20), zone, { ...INTERMEDIATE, sidespinReliability: reliability });
    };
    expect(value(0)).toBe(0);
    expect(value(INTERMEDIATE.sidespinReliability)).toBeGreaterThan(0);
  });

  it('keeps mirror rebound without spin and bends left/right spin in opposite directions', () => {
    const start = vec(90, 25);
    const dir = norm(vec(1, 1));
    const neutral = tracePath(start, dir, 25, []);
    const right = tracePath(start, dir, 25, [], { sidespin: 0.5 });
    const left = tracePath(start, dir, 25, [], { sidespin: -0.5 });

    expect(neutral.rails).toBe(1);
    expect(right.rails).toBe(1);
    expect(left.rails).toBe(1);
    expect(dist(right.end, left.end)).toBeGreaterThan(0.8);
    expect(dist(neutral.end, right.end)).toBeGreaterThan(0.4);
    expect(dist(neutral.end, left.end)).toBeGreaterThan(0.4);
  });

  it('moves one diamond on a straight long-rail rebound with half-maximum spin', () => {
    const start = vec(25, 10);
    const crossTable = MAX_Y - MIN_Y;
    const oneDiamond = TABLE_W / 8;
    const reboundAngle = Math.atan(oneDiamond / crossTable);
    const travelToTopRail = MAX_Y - start.y;
    const travelBackToBottomRail = crossTable / Math.cos(reboundAngle);

    const right = tracePath(start, vec(0, 1), travelToTopRail + travelBackToBottomRail, [], {
      sidespin: 0.5,
    });
    const left = tracePath(start, vec(0, 1), travelToTopRail + travelBackToBottomRail, [], {
      sidespin: -0.5,
    });

    expect(right.end.y).toBeCloseTo(MIN_Y, 3);
    expect(left.end.y).toBeCloseTo(MIN_Y, 3);
    expect(right.end.x).toBeCloseTo(start.x + oneDiamond, 1);
    expect(left.end.x).toBeCloseTo(start.x - oneDiamond, 1);
  });

  it('eases short approaches without easing rebound uncertainty', () => {
    const reliability = (d: number) => sidespinReliability(0.5, d, INTERMEDIATE);
    const reference = INTERMEDIATE.sidespinReferenceDistance;
    expect(reliability(reference / 2) ** 2).toBeCloseTo(INTERMEDIATE.sidespinReliability);
    expect(reliability(10)).toBeGreaterThan(reliability(25));
    expect(reliability(25)).toBeGreaterThan(reliability(50));
    expect(reliability(80)).toBe(reliability(reference));
    expect(sidespinReliability(-0.25, 10, INTERMEDIATE)).toBeGreaterThan(reliability(10));
    expect(sidespinReliability(-0.625, 10, INTERMEDIATE)).toBeLessThan(reliability(10));
    expect(SIDESPINS).toEqual([0, -0.25, 0.25, -0.5, 0.5, -0.625, 0.625]);
    const spread = (d: number) => directionSigma('follow', 1, INTERMEDIATE, d, undefined, false, 0.5);
    expect(spread(10)).toBe(spread(50));
    expect(spread(10) - directionSigma('follow', 1, INTERMEDIATE, 10))
      .toBeCloseTo(INTERMEDIATE.sidespinRailDirSigma);
  });

  it('prices half-maximum sidespin and adds rebound direction uncertainty', () => {
    const g = shotGeometry(vec(40, 10), vec(50, 25), pocketById('TS'))!;
    const travel = Math.max(30, minCueTravel(g, 'follow'));
    expect(sidespinReliability(0, 10, INTERMEDIATE)).toBe(1);
    expect(sidespinReliability(0.5, 50, INTERMEDIATE)).toBe(INTERMEDIATE.sidespinReliability);
    expect(routeEase(g, 'follow', 0.5, travel, 1, 20, INTERMEDIATE)).toBeLessThan(
      routeEase(g, 'follow', 0, travel, 1, 20, INTERMEDIATE),
    );
    expect(directionSigma('follow', 1, INTERMEDIATE, g.dCueGhost, undefined, false, 0.5))
      .toBeGreaterThan(directionSigma('follow', 1, INTERMEDIATE, g.dCueGhost));
  });

  it('does not assign sidespin to final-ball safety routes', () => {
    const route = finalSafetyRoute(vec(50, 8), vec(50, 25), INTERMEDIATE)!;
    expect(route.sidespin).toBe(0);
  });

  it('does not keep nonzero sidespin on no-rail planned routes', () => {
    const layout: Layout = {
      seed: 0,
      balls: [
        { num: 7, pos: vec(25, 35) },
        { num: 8, pos: vec(50, 15) },
        { num: 9, pos: vec(75, 35) },
      ],
    };
    const pattern = solve(layout, INTERMEDIATE)!;
    for (const shot of pattern.shots) {
      if (shot.rails === 0) expect(shot.sidespin).toBe(0);
    }
  });

  it('explains player-facing spin as left spin or right spin', () => {
    const shot: PlannedShot = {
      ball: { num: 7, pos: vec(50, 25) },
      pocket: pocketById('TS'),
      cuePos: vec(40, 10),
      ghost: vec(50, 22.75),
      cutDeg: 20,
      potProb: 0.9,
      stroke: { speed: 1, height: 0.4 },
      type: 'follow',
      sidespin: 0.5,
      path: [vec(50, 22.75), vec(70, 22.75)],
      landing: vec(70, 22.75),
      rails: 1,
      travel: 30,
      eNext: 0.7,
      windowRef: 1,
      zoneLen: 20,
      entryDeg: 20,
      zone: null,
      explanation: '',
    };
    const next = { ...shot, ball: { num: 8, pos: vec(70, 25) }, sidespin: 0 as const };
    expect(explainShot(shot, next, false, INTERMEDIATE)).toContain('moderate right spin');
    expect(explainShot({ ...shot, sidespin: -0.5 }, next, false, INTERMEDIATE))
      .toContain('moderate left spin');
  });
});
