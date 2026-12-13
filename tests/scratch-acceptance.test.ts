import { describe, it, expect } from 'vitest';
import { distPointSegment, vec } from '../src/geometry';
import { pocketRisk } from '../src/route';
import { shotGeometry, strokeForRoute, traceShot } from '../src/shots';
import { INTERMEDIATE } from '../src/skill';
import { solve } from '../src/solver';
import { type Layout, MIN_Y, pocketById } from '../src/table';
import { zoneBar, zoneValue } from '../src/zone';

describe('golden: follow into position for the 8 (seed 663545194)', () => {
  const layout: Layout = {
    seed: 0,
    balls: [
      { num: 7, pos: vec(8.4, 28.7) },
      { num: 8, pos: vec(75.1, 32.1) },
      { num: 9, pos: vec(83.0, 15.7) },
    ],
  };
  const obstacles = layout.balls.slice(1).map(b => b.pos);

  it('only penalizes an approach that can enter the side pocket', () => {
    // The original round-12 follow (8a37b81) passes closest to the bottom
    // side pocket on the outgoing leg. Keep that distance for a head-on approach.
    const bottom = vec(42.13, MIN_Y);
    const leave = vec(57, 14.82);
    const pocket = pocketById('BS').center;
    const clearance = distPointSegment(pocket, bottom, leave);
    expect(pocketRisk([vec(11.23, 29.58), bottom, leave])).toBe(1);
    expect(pocketRisk([vec(pocket.x, 15), vec(pocket.x, clearance)])).toBeLessThan(1);
  });

  it('requires more than the available power for the former two-rail follow', () => {
    // Ball in Hand placement for the 83.5-inch follow in ac17d41.
    const g = shotGeometry(vec(12.5924, 38.004), layout.balls[0].pos, pocketById('BL'))!;
    const trace = traceShot(g, 'follow', 83.5, obstacles);
    expect(trace).toMatchObject({ outcome: 'ok', rails: 2 });
    expect(strokeForRoute(g, 'follow', 0, trace.powerTravel, Infinity)).not.toBeNull();
    expect(strokeForRoute(g, 'follow', 0, trace.powerTravel, INTERMEDIATE.hitMax)).toBeNull();
  });

  it('leaves a routine cut on the 8 with room for speed error', () => {
    const pattern = solve(layout, INTERMEDIATE);
    expect(pattern).not.toBeNull();
    const [first, eight] = pattern!.shots;
    expect(first.type).toBe('follow');
    expect(first.rails).toBeGreaterThanOrEqual(1);
    expect(first.rails).toBeLessThanOrEqual(2);
    expect(first.cuePos.x).toBeLessThan(15);
    // Either end of the left rail offers an opening angle on the 7.
    expect(first.cutDeg).toBeLessThan(25);
    expect(pocketRisk(first.path!)).toBe(1);
    expect(eight.cutDeg).toBeLessThan(10);
    expect(eight.potProb).toBeGreaterThan(0.85);

    // Check both sides of the leave even when the path crosses the shot line.
    const g = shotGeometry(first.cuePos, first.ball.pos, first.pocket, first.ghost)!;
    const bar = zoneBar(first.zone!, INTERMEDIATE, 0, first.windowRef!);
    for (let delta = -10; delta <= 6; delta++) {
      const trace = traceShot(g, first.type!, first.travel + delta, obstacles, { sidespin: first.sidespin });
      expect(trace.outcome).toBe('ok');
      expect(strokeForRoute(g, first.type!, first.sidespin, trace.powerTravel, INTERMEDIATE.hitMax)).not.toBeNull();
      expect(zoneValue(trace.end, first.zone!, INTERMEDIATE)).toBeGreaterThanOrEqual(bar);
    }
  });
});
