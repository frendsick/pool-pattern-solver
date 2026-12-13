import { describe, it, expect } from 'vitest';
import { vec, norm, dist, sub, scale, type Vec } from '../src/geometry';
import { BALL_R, MAX_X, pocketById, Layout } from '../src/table';
import { SIDESPINS, type Sidespin, shotGeometry, minCueTravel, strokeForRoute, tracePath, traceShot } from '../src/shots';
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
  const cue = vec(53, 20);
  const eight = vec(74, 15);
  const g = shotGeometry(cue, eight, pocketById('BR'))!;
  const from = (distance: number) => sub(g.ghost, scale(g.cueDir, distance));
  const withNine = (nine: Vec): Layout => ({
    seed: 0, balls: [{ num: 8, pos: eight }, { num: 9, pos: nine }],
  });

  // Replay the distances selected before cushion friction changed the rebound.
  it.each([
    { start: cue, nine: vec(42, 17), travel: 94.8 },
    { start: from(10), nine: vec(67, 40), travel: 77.6 },
  ])('rejects a $travel-inch follow with firm right spin above the launch limit', ({ start, nine, travel }) => {
    const shot = shotGeometry(start, eight, g.pocket)!;
    const tr = traceShot(shot, 'follow', travel, [nine], { sidespin: 0.625 });
    expect(tr).toMatchObject({ outcome: 'ok', rails: 1 });
    expect(strokeForRoute(shot, 'follow', 0.625, tr.powerTravel, Infinity)).not.toBeNull();
    expect(strokeForRoute(shot, 'follow', 0.625, tr.powerTravel, INTERMEDIATE.hitMax)).toBeNull();
    const [first] = solveFromCue(withNine(nine), INTERMEDIATE, 0, start)!.shots;
    // A different rebound can still be playable. Check the actual stroke
    // and the entire cue path for the route that replaces the power shot.
    expect(first.pocket).toBe(g.pocket);
    const contact = shotGeometry(start, eight, first.pocket, first.ghost)!;
    const chosen = traceShot(contact, first.type!, first.travel, [nine], { sidespin: first.sidespin });
    expect(chosen.outcome).toBe('ok');
    expect(dist(chosen.end, first.landing!)).toBeLessThan(1e-8);
    const stroke = strokeForRoute(contact, first.type!, first.sidespin, chosen.powerTravel, INTERMEDIATE.hitMax)!;
    expect(stroke.speed).toBeCloseTo(first.stroke.speed, 10);
    expect(stroke.height).toBeCloseTo(first.stroke.height, 10);
  });

  it('rejects the former long-approach rebound that now hits the 9', () => {
    const nine = vec(67, 40);
    const start = from(40);
    const shot = shotGeometry(start, eight, g.pocket)!;
    const tr = traceShot(shot, 'follow', 82.4, [nine], { sidespin: 0.25 });
    expect(tr).toMatchObject({ outcome: 'ball', rails: 1 });
    const [first] = solveFromCue(withNine(nine), INTERMEDIATE, 0, start)!.shots;
    expect(first.pocket).toBe(g.pocket);
    const contact = shotGeometry(start, eight, first.pocket, first.ghost)!;
    const chosen = traceShot(contact, first.type!, first.travel, [nine], { sidespin: first.sidespin });
    expect(chosen.outcome).toBe('ok');
    expect(dist(chosen.end, first.landing!)).toBeLessThan(1e-8);
    expect(dist(chosen.end, nine)).toBeGreaterThan(2 * BALL_R);
  });

  it.each([
    { nine: vec(73, 45), start: cue },
    { nine: vec(74, 45), start: from(10) },
    { nine: vec(74, 44), start: from(40) },
  ])('keeps a natural one-rail follow to $nine from $start', ({ nine, start }) => {
    const [first, last] = solveFromCue(withNine(nine), INTERMEDIATE, 0, start)!.shots;
    expect(first).toMatchObject({ type: 'follow', rails: 1, sidespin: 0 });
    expect(last.cutDeg).toBeLessThan(25);
  });

  it('chooses right spin over a playable natural follow off the same rail', () => {
    const layout = withNine(vec(74, 43));
    const natural = solveFromCue(layout, { ...INTERMEDIATE, sidespinReliability: 0 }, 0, cue)!;
    const pattern = solveFromCue(layout, INTERMEDIATE, 0, cue)!;
    expect(natural.shots[0]).toMatchObject({ type: 'follow', rails: 1, sidespin: 0 });
    expect(pattern.shots[0]).toMatchObject({ type: 'follow', rails: 1 });
    for (const first of [natural.shots[0], pattern.shots[0]]) {
      expect(Math.max(...first.path!.map(p => p.x))).toBeCloseTo(MAX_X);
    }
    expect(pattern.shots[0].sidespin).toBeGreaterThan(0);
    expect(pattern.shots[0].pocket).toBe(natural.shots[0].pocket);
    expect(pattern.shots[1].pocket).toBe(natural.shots[1].pocket);
    expect(natural.shots[1].cutDeg - pattern.shots[1].cutDeg).toBeGreaterThan(10);
    expect(pattern.shots[1].cutDeg).toBeLessThan(10);
    expect(pattern.score).toBeGreaterThan(natural.score);
  });

  it('chooses less spin from farther back on the same cut line', () => {
    const layout = withNine(vec(74, 44));
    const play = (distance: number) => solveFromCue(layout, INTERMEDIATE, 0, from(distance))!.shots;
    const [near, nearNine] = play(10);
    const [far, farNine] = play(40);
    // Compare the same rebound. A change of pocket or an extra rail
    // would confound distance with a different positional problem.
    expect(near.pocket.id).toBe(g.pocket.id);
    expect(near.pocket.id).toBe(far.pocket.id);
    expect(nearNine.pocket.id).toBe(farNine.pocket.id);
    expect(near).toMatchObject({ type: 'follow', rails: 1 });
    expect(far).toMatchObject({ type: 'follow', rails: 1 });
    expect(far.sidespin).toBeGreaterThanOrEqual(0);
    expect(near.sidespin).toBeGreaterThan(far.sidespin);
    expect(nearNine.cutDeg).toBeLessThan(farNine.cutDeg);
    expect(nearNine.cutDeg).toBeLessThan(15);
    expect(farNine.cutDeg).toBeLessThan(25);
  });

  it('values a spin-assisted leave in onward control only when it is reachable', () => {
    const value = (nine: Vec, target: Vec, skill = INTERMEDIATE) => {
      const zone = zoneContext(eight, g.pocket, [nine], [], p => dist(p, target) < 3 ? 1 : 0);
      return zoneValue(cue, zone, skill);
    };
    expect(value(vec(42, 17), vec(33, 41))).toBe(0);
    const natural = { ...INTERMEDIATE, sidespinReliability: 0 };
    const leave = (nine: Vec) => solveFromCue(withNine(nine), INTERMEDIATE, 0, cue)!.shots[0].landing!;
    const open = vec(73, 28);
    expect(value(open, leave(open), natural)).toBeGreaterThan(0);
    const nine = vec(72, 43);
    // Hold the test window fixed. The preferred spin Route now passes
    // within three inches of a natural Route to the same pocket.
    const target = vec(59, 40);
    expect(value(nine, target, natural)).toBe(0);
    expect(value(nine, target)).toBeGreaterThan(0);
  });

  it('needs less power with running spin and more with reverse spin for the same travel', () => {
    const start = vec(92, 22);
    const dir = norm(vec(2, 1));
    const neutral = tracePath(start, dir, 25, []);
    const right = tracePath(start, dir, 25, [], { sidespin: 0.5 });
    const left = tracePath(start, dir, 25, [], { sidespin: -0.5 });

    for (const tr of [left, neutral, right]) expect(tr).toMatchObject({ outcome: 'ok', rails: 1 });
    expect(left.end.y).toBeGreaterThan(neutral.end.y);
    expect(right.end.y).toBeLessThan(neutral.end.y);
    expect(left.powerTravel).toBeLessThan(neutral.powerTravel);
    expect(right.powerTravel).toBeGreaterThan(neutral.powerTravel);
  });

  it('loses sidespin before a slow square rebound but retains it at higher speed', () => {
    const start = vec(25, 10);
    const offset = (travel: number, sidespin: Sidespin) => {
      const tr = tracePath(start, vec(0, 1), travel, [], { sidespin });
      expect(tr).toMatchObject({ outcome: 'ok', rails: 1 });
      return tr.end.x - start.x;
    };
    expect(offset(55, 0.5)).toBeCloseTo(0);
    const right = offset(80, 0.5);
    expect(right).toBeGreaterThan(0);
    expect(offset(80, -0.5)).toBeCloseTo(-right);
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
