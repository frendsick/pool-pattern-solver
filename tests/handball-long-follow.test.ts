import { describe, it, expect } from 'vitest';
import { vec, add, scale, norm, sub, rotate, dist } from '../src/geometry';
import { BALL_R, Layout, pocketById } from '../src/table';
import { INTERMEDIATE } from '../src/skill';
import { routeCandidates, zoneTargets } from '../src/route';
import { solve, type PlannedShot } from '../src/solver';
import { shotGeometry, traceShot, traceShotAtPower } from '../src/shots';
import { zoneBar, zoneValue } from '../src/zone';
import { surfacesForLayout } from '../src/value';

const layout: Layout = {
  seed: 791175205,
  balls: [
    { num: 5, pos: vec(75.3094895069371, 10.944515586947091) },
    { num: 6, pos: vec(9.644633474992588, 23.86299910431262) },
    { num: 7, pos: vec(41.6190182613791, 28.5393512378796) },
    { num: 8, pos: vec(94.99240890878718, 11.97652654047124) },
    { num: 9, pos: vec(32.09963130642427, 46.25752083142288) },
  ],
};

function handGeometry(pid: 'BL' | 'TS', signedCutDeg: number) {
  const five = layout.balls[0];
  const pocket = pocketById(pid);
  const aim = norm(sub(pocket.target, five.pos));
  const ghost = sub(five.pos, scale(aim, 2.25));
  const cue = add(ghost, scale(rotate(scale(aim, -1), (signedCutDeg * Math.PI) / 180), 8));
  const g = shotGeometry(cue, five.pos, pocket);
  if (!g) throw new Error('invalid hand geometry');
  return { pocket, cue, g };
}

function firstShotTargets(balls = layout.balls) {
  const surfaces = surfacesForLayout({ ...layout, balls }, INTERMEDIATE);
  return zoneTargets(balls, 1, surfaces, INTERMEDIATE);
}

function expectSpeedRoom(shot: PlannedShot, short: number, long: number) {
  const g = shotGeometry(shot.cuePos, shot.ball.pos, shot.pocket)!;
  const zone = shot.zone!;
  const bar = zoneBar(zone, INTERMEDIATE, 0, shot.windowRef!);
  for (let delta = -short; delta <= long; delta++) {
    const probe = traceShot(g, shot.type!, shot.travel + delta,
      [zone.ball, ...zone.obstacles], { sidespin: shot.sidespin });
    expect(probe.outcome).toBe('ok');
    expect(zoneValue(probe.end, zone, INTERMEDIATE)).toBeGreaterThanOrEqual(bar);
  }
}

describe('handball long follow fallback (seed 791175205)', () => {
  it('route discovery sees the curved 5 -> BL follow into the lower 6 window', () => {
    const { g } = handGeometry('BL', -30);
    const obstacles = layout.balls.slice(1).map((b) => b.pos);
    const candidates = routeCandidates(
      g,
      obstacles,
      firstShotTargets(),
      INTERMEDIATE,
      false,
    );

    expect(candidates.some((c) =>
      c.type === 'follow' &&
      c.nextPocket.id === 'TL' &&
      c.rails >= 1 &&
      c.travel > 90 &&
      c.landing.x < 25 &&
      c.landing.y < 18
    )).toBe(true);
  });

  it('catches the far jaw of the bottom side on the former four-rail follow', () => {
    const { g } = handGeometry('TS', -30);
    const obstacles = layout.balls.slice(1, -1).map((b) => b.pos);
    // The mirror model required 264.26 equivalent rolling inches for a
    // 172.4-inch path through the 9's spot. Replay that hit with cushion friction.
    const tr = traceShotAtPower(g, 'follow', 264.26, obstacles, { sidespin: -0.5 });
    const side = pocketById('BS');
    expect(tr.outcome).toBe('ok');
    expect(tr.rails).toBe(3);
    const rail = tr.points.at(-2)!;
    expect(rail.y).toBeCloseTo(BALL_R);
    // At the cushion limit the center is inside the mouth. The incoming
    // line reaches the lip beyond the left jaw.
    const incoming = sub(rail, tr.points.at(-3)!);
    expect(dist(rail, side.center)).toBeLessThan(side.mouth / 2);
    expect(rail.x - rail.y * incoming.x / incoming.y).toBeLessThan(side.center.x - side.mouth / 2);
  });

  it('removing the 9 opens a top-side follow across the table to the 6', () => {
    const ballsNoNine = layout.balls.filter((b) => b.num !== 9);
    const nine = layout.balls[4].pos;
    const { g } = handGeometry('TS', 4);
    const obstacles = ballsNoNine.slice(1).map((b) => b.pos);
    const candidates = routeCandidates(g, obstacles, firstShotTargets(ballsNoNine), INTERMEDIATE, true);
    const route = candidates.find((c) =>
      c.type === 'follow' && c.rails === 1 && c.landing.x < 25 && c.nextPocket.id === 'BL',
    )!;
    expect(route).toBeDefined();
    const options = { sidespin: route.sidespin };
    const open = traceShot(g, 'follow', route.travel, obstacles, options);
    expect(open.outcome).toBe('ok');
    expect(dist(open.end, route.landing)).toBeLessThan(0.001);

    const blocked = traceShotAtPower(g, 'follow', open.powerTravel, [...obstacles, nine], options);
    expect(blocked.outcome).toBe('ball');
    expect(blocked.rails).toBe(1);
    expect(dist(blocked.end, nine)).toBeCloseTo(2 * BALL_R);
  });

  it('gets across the table with room to play the 6 and 7', () => {
    const pattern = solve(layout, INTERMEDIATE);
    expect(pattern).not.toBeNull();
    const [first, six, seven] = pattern!.shots;
    // The 6 is near the opposite end rail. Allow a different stroke or
    // pocket if it leaves a simple cut and a usable window on the 7.
    expect(dist(six.cuePos, six.ball.pos)).toBeLessThan(25);
    expect(six.cutDeg).toBeLessThan(30);
    // The 5 can now reach a short approach to the 6 via both long rails.
    expect(first.rails).toBeLessThanOrEqual(2);
    expect(first.travel).toBeLessThan(100);
    // With a powered slide the path beyond the landing can differ from
    // an extension of the last segment. Check both sides of the actual leave.
    const g = shotGeometry(first.cuePos, first.ball.pos, first.pocket)!;
    const zone = first.zone!;
    for (const delta of [-4, -3, -2, -1, 0, 1, 2, 3]) {
      const probe = traceShot(g, first.type!, first.travel + delta,
        [zone.ball, ...zone.obstacles], { sidespin: first.sidespin });
      expect(probe.outcome).toBe('ok');
      const value = zoneValue(probe.end, zone, INTERMEDIATE);
      expect(value).toBeGreaterThan(0.5);
      if (Math.abs(delta) <= 2) {
        expect(value).toBeGreaterThanOrEqual(zoneBar(zone, INTERMEDIATE, 0, first.windowRef!));
      }
    }
    expectSpeedRoom(six, 2, 5);
    expect(seven.potProb).toBeGreaterThan(0.8);
    expect(pattern!.score).toBeGreaterThan(0.08);
  });
});
