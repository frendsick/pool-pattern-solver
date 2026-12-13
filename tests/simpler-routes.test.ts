import { describe, it, expect } from 'vitest';
import { vec, dist } from '../src/geometry';
import { Layout } from '../src/table';
import { INTERMEDIATE } from '../src/skill';
import { solve, solveFromCue } from '../src/solver';

// Seed 349500940, 5 balls (round after the long-follow calibration): the
// solver had started stringing together long follow routes, including a
// two-rail follow on the 7 when a short touch/stun route toward the 8 was
// available.
describe('simpler routes over long multi-rail follow', () => {
  const layout: Layout = {
    seed: 349500940,
    balls: [
      { num: 5, pos: vec(56.86, 15.69) },
      { num: 6, pos: vec(95.00, 19.10) },
      { num: 7, pos: vec(77.85, 19.85) },
      { num: 8, pos: vec(38.49, 24.95) },
      { num: 9, pos: vec(49.84, 25.07) },
    ],
  };

  it('takes the short direct Route from the original leave on the 7', () => {
    // Keep the choice on the 7 independent of a change to the opening
    // placement or to the pocket selected on the 6.
    const pattern = solveFromCue(layout, INTERMEDIATE, 2, vec(67.04, 32.68));
    expect(pattern).not.toBeNull();

    const [seven, eight] = pattern!.shots;
    expect(seven.ball.num).toBe(7);
    expect(seven.rails).toBe(0);
    expect(seven.travel).toBeLessThan(25);
    expect(dist(seven.landing!, seven.ball.pos)).toBeLessThan(25);
    expect(eight.cutDeg).toBeLessThan(15);
    expect(pattern!.score).toBeGreaterThan(0.5);
  });

  it('uses short routes when stop or draw is already in the next window', () => {
    const pattern = solve({
      seed: 569419188,
      balls: [
        { num: 5, pos: vec(9.26, 4.84) },
        { num: 6, pos: vec(56.51, 11.42) },
        { num: 7, pos: vec(73.98, 44.27) },
        { num: 8, pos: vec(34.19, 44.44) },
        { num: 9, pos: vec(51.28, 16.25) },
      ],
    }, INTERMEDIATE);
    expect(pattern).not.toBeNull();

    const s7 = pattern!.shots[2];
    const s8 = pattern!.shots[3];
    expect(s7.ball.num).toBe(7);
    // The old straight route relied on more than half a radius of tip
    // offset on both the 6 and 8. A short rebound can leave an easy 8.
    expect(s7.rails).toBeLessThanOrEqual(1);
    expect(s8.cutDeg).toBeLessThan(20);
    expect(s7.travel).toBeLessThan(30);
    expect(dist(s7.landing!, s7.ball.pos)).toBeLessThan(30);

    expect(s8.ball.num).toBe(8);
    expect(s8.rails).toBe(0);
    expect(s8.travel).toBeLessThan(30);
    expect(s8.eNext).toBeGreaterThan(0.8);
  });

  it('does not prefer rail follow when the 8 is already in the 9 window', () => {
    // Fix the leave on the 7. A new Ball in Hand solution can
    // approach the 8 from the other side, outside the 9 window.
    const pattern = solveFromCue({
      seed: 336928854,
      balls: [
        { num: 5, pos: vec(83.13, 34.05) },
        { num: 6, pos: vec(24.19, 43.69) },
        { num: 7, pos: vec(30.87, 13.26) },
        { num: 8, pos: vec(77.76, 16.20) },
        { num: 9, pos: vec(29.34, 6.57) },
      ],
    }, INTERMEDIATE, 2, vec(43, 25.5));
    expect(pattern).not.toBeNull();

    const [s7, s8, s9] = pattern!.shots;
    expect(s7.ball.num).toBe(7);
    // A cushion can help on the 7. The 8 already has a direct leave.
    expect(s7.rails).toBeLessThanOrEqual(1);
    // The leave on the 8 should give a small cut and a short direct
    // path into the 9 window, even if the 7 needs a longer rebound.
    expect(s8.cutDeg).toBeLessThan(20);

    expect(s8.ball.num).toBe(8);
    expect(s8.rails).toBe(0);
    expect(s8.travel).toBeLessThan(30);
    expect(dist(s8.landing!, s8.ball.pos)).toBeLessThan(25);
    // A shorter Route can spend its entire length inside the window.
    expect(s8.zoneLen!).toBeGreaterThanOrEqual(Math.min(10, s8.travel) - 1e-8);
    expect(s9.cutDeg).toBeLessThan(15);
  });
});
