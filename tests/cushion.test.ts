import { describe, expect, it } from 'vitest';
import { decaySpin, rebound } from '../src/cushion';
import { len, norm, vec } from '../src/geometry';
import { SLIDE_ROLL_RATIO } from '../src/stroke';

describe('rolling ball at a cushion', () => {
  it('distinguishes the immediate rebound from the shorter roll-out', () => {
    // Pooltool 1.0.1, stock 2D resolver, 1 m/s normal arrival. Compare the
    // speed at separation and the full travel after the slide.
    const hit = rebound(vec(1, 0), 'x', 1, 0);
    expect(hit.dir.x).toBeCloseTo(-1);
    expect(hit.dir.y).toBeCloseTo(0);
    expect(hit.spin).toBe(0);
    expect(Math.abs(hit.immediateSpeed - 0.811)).toBeLessThan(0.01);
    expect(Math.abs(hit.rollingSpeed - 0.548)).toBeLessThan(0.01);
    expect(Math.abs(hit.speed ** 2 - 0.318)).toBeLessThan(0.01);
  });

  it('widens with running spin and checks with reverse spin', () => {
    const dir = vec(Math.sqrt(3) / 2, 0.5);
    const running = rebound(dir, 'x', 1, -0.5);
    const natural = rebound(dir, 'x', 1, 0);
    const reverse = rebound(dir, 'x', 1, 0.5);
    expect(running.dir.y).toBeGreaterThan(natural.dir.y);
    expect(reverse.dir.y).toBeLessThan(natural.dir.y);
    expect(running.speed).toBeGreaterThan(natural.speed);
    expect(reverse.speed).toBeLessThan(natural.speed);
    // Reference energy fractions for the same 30 degree impacts.
    expect(Math.abs(running.speed ** 2 - 0.453)).toBeLessThan(0.01);
    expect(Math.abs(natural.speed ** 2 - 0.338)).toBeLessThan(0.01);
    expect(Math.abs(reverse.speed ** 2 - 0.261)).toBeLessThan(0.01);
  });

  it('picks up spin from an oblique hit without sidespin and carries it to the next rail', () => {
    const first = rebound(norm(vec(1, 1)), 'x', 1, 0);
    expect(Math.abs(first.immediateSpin + 0.429)).toBeLessThan(0.01);
    expect(Math.abs(first.spin + 0.392)).toBeLessThan(0.01);
    const speed = first.rollingSpeed - 0.05;
    const spin = decaySpin(first.spin, first.rollingSpeed, speed);
    const second = rebound(first.dir, 'y', speed, spin);
    const withoutSpin = rebound(first.dir, 'y', speed, 0);
    expect(second.dir.x).toBeLessThan(withoutSpin.dir.x);
    expect(second.speed).toBeGreaterThan(withoutSpin.speed);
  });

  it('mirrors sidespin across opposite rails and scales with speed', () => {
    const a = rebound(vec(0.6, 0.8), 'y', 1, 0.4);
    const b = rebound(vec(0.6, -0.8), 'y', 2, -0.8);
    expect(len(a.dir)).toBeCloseTo(1);
    expect(a.dir.y).toBeLessThan(0);
    expect(b.dir.x).toBeCloseTo(a.dir.x);
    expect(b.dir.y).toBeCloseTo(-a.dir.y);
    expect(b.speed).toBeCloseTo(2 * a.speed);
    expect(b.spin).toBeCloseTo(-2 * a.spin);
  });

  it('applies no impulse without a normal approach speed', () => {
    const stopped = rebound(vec(1, 0), 'x', 0, 0.5);
    expect(stopped.rollingSpeed).toBe(0);
    expect(stopped.spin).toBe(0.5);
    const parallel = rebound(vec(0, 1), 'x', 1, -0.5);
    expect(parallel.rollingSpeed).toBe(1);
    expect(parallel.spin).toBe(-0.5);
  });

  it('limits friction at grazing incidence even with large spin', () => {
    const hit = rebound(norm(vec(-0.001, 1)), 'x', 1, -2);
    expect(hit.dir.x).toBeGreaterThan(0);
    expect(hit.speed).toBeCloseTo(1, 2);
    expect(hit.spin).toBeCloseTo(-2, 2);
  });
});

describe('sidespin on the cloth', () => {
  it('loses spin in proportion to travel time without reversing it', () => {
    expect(decaySpin(0.5, 1, 0.9)).toBeCloseTo(0.1825, 4);
    expect(decaySpin(-0.5, 1, 0.9)).toBeCloseTo(-0.1825, 4);
    expect(decaySpin(-0.5, 1, 0.8)).toBe(0);
    expect(decaySpin(0, 1, 0.8)).toBe(0);
    expect(decaySpin(0.5, 1, 1.1, SLIDE_ROLL_RATIO)).toBeCloseTo(0.484125, 6);
  });
});
