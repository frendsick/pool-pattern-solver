import { describe, expect, it } from 'vitest';
import { approachDeflection, cueClearance, cueElevation, launchLimit } from '../src/clearance';
import { evaluateStroke } from '../src/execution';
import { add, dist, norm, scale, sub, vec, type Vec } from '../src/geometry';
import { finalSafetyRoute } from '../src/route';
import { minStrokeTravel, shotGeometry, strokeForRoute } from '../src/shots';
import { elevationReliability, INTERMEDIATE, routeEase } from '../src/skill';
import { initialNodes, solveFromCue } from '../src/solver';
import { contactAt, rollingEnergy } from '../src/stroke';
import { BALL_R, MIN_Y, pocketById } from '../src/table';
import { potGeometry, tracePot } from '../src/throw';
import { recoveryControl, zoneContext, zoneValue } from '../src/zone';

const eight = vec(50, 25);
const top = pocketById('TS');
const layout = (nine: Vec) => ({ seed: 0, balls: [{ num: 8, pos: eight }, { num: 9, pos: nine }] });
const max = INTERMEDIATE.hitMax;

describe('cueing over a ball', () => {
  const cue = vec(50, 14);
  const g = shotGeometry(cue, eight, top)!;
  const near = vec(50, 11.6);
  const partial = vec(50, 10.2);
  const clear = vec(50, 2);
  const side = vec(52.4, 14);

  it('gradually restores bridge comfort, low tip access and launch power', () => {
    const value = (obstacles: Vec[]) => zoneValue(cue, zoneContext(eight, top, obstacles), INTERMEDIATE);
    const open = value([]);
    expect(value([near])).toBeLessThan(open / 4);
    expect(value([partial])).toBeGreaterThan(value([near]));
    expect(value([partial])).toBeLessThan(open);
    expect(value([clear])).toBe(open);
    expect(value([side])).toBe(open);

    const stop = (ball: Vec) => strokeForRoute(g, 'stop', 0, 0, max, [ball]);
    expect(stop(near)).toBeNull();
    expect(stop(partial)!.height).toBeLessThan(0);
    expect(stop(partial)!.height).toBeGreaterThan(stop(clear)!.height);
    expect(stop(side)).toEqual(stop(clear));
    expect(contactAt(stop(partial)!, g.dCueGhost)!.roll).toBeCloseTo(0);

    const follow = (ball: Vec, power: number) => strokeForRoute(g, 'follow', 0, power, max, [ball]);
    expect(follow(near, 10)!.height).toBeGreaterThan(0);
    expect(follow(near, 35)).toBeNull();
    expect(follow(partial, 35)).not.toBeNull();
    expect(follow(partial, 80)).toBeNull();
    expect(follow(clear, 80)).toEqual(follow(side, 80));
    expect(follow(clear, 80)).not.toBeNull();
    expect(launchLimit(cueClearance(g, [clear]), max)).toBe(max);
  });

  it('keeps the restricted stop out of both onward estimates in a shared distance bin', () => {
    const zone = zoneContext(eight, top, [near], [], p => Number(dist(p, g.ghost) < 1));
    const room = vec(50, 15.4);
    expect(zoneValue(room, zone, INTERMEDIATE)).toBeGreaterThan(0);
    expect(zoneValue(cue, zone, INTERMEDIATE)).toBe(0);
    expect(recoveryControl(room, zone, INTERMEDIATE)).toBeGreaterThan(0);
    expect(recoveryControl(cue, zone, INTERMEDIATE)).toBe(0);
  });

  it('avoids the obstructed opening placement but still solves it with a soft follow when fixed', () => {
    const placed = vec(50, 14.75);
    const blocked = vec(50, 12.35);
    const offered = (nine: Vec) => initialNodes(layout(nine), INTERMEDIATE, []).some(({ pending }) =>
      pending.pocket === top && dist(pending.cuePos, placed) < 1e-6);
    expect(offered(vec(52.4, 14.75))).toBe(true);
    expect(offered(blocked)).toBe(false);
    const [opening] = solveFromCue(layout(blocked), INTERMEDIATE, 0, placed)!.shots;
    expect(opening).toMatchObject({ type: 'follow', pocket: top });
    expect(opening.stroke.elevation).toBeGreaterThan(20 * Math.PI / 180);
    expect(opening.stroke.speed).toBeLessThan(1);
  });

  it('moves off a straight stop on the 7 when the 9 would obstruct the stroke on the 8', () => {
    const stop = vec(50, 14.75);
    const line = norm(sub(pocketById('BR').target, stop));
    const seven = add(stop, scale(line, 2 * BALL_R));
    const start = sub(stop, scale(line, 10));
    function play(gap: number) {
      const nine = vec(stop.x, stop.y - 2 * BALL_R - gap);
      const balls = [{ num: 7, pos: seven }, ...layout(nine).balls];
      return solveFromCue({ seed: 0, balls }, INTERMEDIATE, 0, start)!.shots;
    }

    const [open] = play(9);
    expect(open.type).toBe('stop');
    expect(dist(open.landing!, stop)).toBeLessThan(1e-6);

    const [, next, last] = play(0.15);
    const shot = shotGeometry(next.cuePos, eight, next.pocket, next.ghost)!;
    const clearance = cueClearance(shot, [last.ball.pos], next.sidespin, next.stroke.aimAdjustment);
    expect(dist(next.cuePos, stop)).toBeGreaterThan(BALL_R);
    expect(clearance?.bridge ?? 0).toBe(0);
  });

  it('rejects inaccessible tip and speed in execution from hand and on arrival', () => {
    for (const fromHand of [false, true]) {
      const stop = strokeForRoute(g, 'stop', 0, 0, max)!;
      const soft = strokeForRoute(g, 'follow', 0, 10, max)!;
      const firm = strokeForRoute(g, 'follow', 0, 80, max)!;
      const follow = (stroke: typeof soft, ball: Vec) =>
        evaluateStroke(g, 'follow', 0, stroke, [ball], INTERMEDIATE, fromHand).pot;
      expect(evaluateStroke(g, 'stop', 0, stop, [near], INTERMEDIATE, fromHand).pot).toBe(0);
      expect(follow(firm, near)).toBe(0);
      expect(follow(soft, near)).toBeGreaterThan(0);
      expect(follow(soft, near)).toBeLessThan(follow(soft, clear));
    }
  });
});

it('rules out a low hit away from the rail and keeps follow for the opening and finish', () => {
  const cue = vec(45, MIN_Y);
  const g = shotGeometry(cue, eight, top)!;
  const power = minStrokeTravel(g, 'draw');
  expect(strokeForRoute(g, 'draw', 0, power, max)).toBeNull();
  expect(routeEase(g, 'draw', 0, power, 0, null, INTERMEDIATE)).toBe(0);
  const room = shotGeometry(vec(45, 4), eight, top)!;
  expect(strokeForRoute(room, 'draw', 0, minStrokeTravel(room, 'draw'), max)).not.toBeNull();
  const [opening] = solveFromCue(layout(vec(65, 35)), INTERMEDIATE, 0, cue)!.shots;
  expect(opening.type).toBe('follow');
  expect(opening.stroke.elevation).toBeGreaterThan(0);
  for (const hand of [false, true]) {
    expect(finalSafetyRoute(cue, eight, INTERMEDIATE, hand, top)!.type).toBe('follow');
  }
});

describe('squirt and swerve', () => {
  it('raises the cue over a ball that only obstructs the corrected aim', () => {
    const base = shotGeometry(vec(45, 14), eight, top)!;
    const obstacles = [vec(42.85, 12.46)];
    const { g, powerTravel, travel, trace } = tracePot(base, 'lowTouch', 0.5, obstacles, 52.54)!;
    expect(cueClearance(g, obstacles, 0.5)).toBeNull();
    const stroke = strokeForRoute(g, 'lowTouch', 0.5, powerTravel, max, obstacles)!;
    expect(stroke).not.toBeNull();
    const clearance = cueClearance(g, obstacles, 0.5, stroke.aimAdjustment);
    expect(clearance).not.toBeNull();
    expect(stroke.elevation).toBeCloseTo(cueElevation(clearance, stroke.height), 4);
    const ease = (balls: Vec[]) =>
      routeEase(g, 'lowTouch', 0.5, travel, trace.rails, trace.firstRail, INTERMEDIATE, powerTravel, balls);
    expect(ease(obstacles)).toBeCloseTo(ease([]) * elevationReliability(stroke.elevation!, INTERMEDIATE), 6);
  });

  it('excludes a two-rail exit that exceeds the launch limit only after aim correction', () => {
    const cue = vec(45, 14);
    const base = shotGeometry(cue, eight, top)!;
    const obstacles = [vec(44.835, 11.33)];
    const { g, powerTravel, travel, trace } = tracePot(base, 'follow', 0.5, obstacles, 80.22)!;
    expect(trace).toMatchObject({ outcome: 'ok', rails: 2 });
    const open = strokeForRoute(g, 'follow', 0.5, powerTravel, max)!;
    const uncorrectedLimit = launchLimit(cueClearance(g, obstacles, 0.5), max);
    expect(rollingEnergy(open.speed)).toBeLessThan(uncorrectedLimit);
    expect(strokeForRoute(g, 'follow', 0.5, powerTravel, max, obstacles)).toBeNull();
    const ease = routeEase(g, 'follow', 0.5, travel, trace.rails, trace.firstRail, INTERMEDIATE, powerTravel, obstacles);
    expect(ease).toBe(0);

    const onward = (p: Vec) => Number(dist(p, trace.end) < 0.1);
    const restricted = zoneContext(eight, top, obstacles, [], onward);
    expect(zoneValue(cue, zoneContext(eight, top, [], [], onward), INTERMEDIATE)).toBeGreaterThan(0);
    expect(zoneValue(cue, restricted, INTERMEDIATE)).toBe(0);
    expect(recoveryControl(cue, restricted, INTERMEDIATE)).toBe(0);
  });

  it('opposes squirt earlier at low speed and more strongly with elevation', () => {
    const short = approachDeflection(6, 1.8, -0.2, 0.5);
    const long = approachDeflection(40, 1.8, -0.2, 0.5);
    expect(short).toBeGreaterThan(long);
    expect(short).toBeGreaterThan(approachDeflection(6, 1, -0.2, 0.5));
    expect(long).toBeGreaterThan(0);
    expect(approachDeflection(40, 1.8, -0.2, -0.5)).toBe(-long);
    expect(approachDeflection(40, 1.8, -0.2, 0.5, 20 * Math.PI / 180)).toBeLessThan(0);
    expect(approachDeflection(40, 1.8, -0.2, 0)).toBe(0);
  });

  it('compensates the intended sidespin but a tip error can miss from farther back', () => {
    const ball = vec(74, 15);
    const g = shotGeometry(vec(53, 20), ball, pocketById('BR'))!;
    const play = (distance: number, tipSideSigma: number) => {
      const cue = sub(g.ghost, scale(g.cueDir, distance));
      const base = shotGeometry(cue, ball, g.pocket)!;
      const { g: shot, powerTravel } = tracePot(base, 'stun', 0.5, [], 35)!;
      const stroke = strokeForRoute(shot, 'stun', 0.5, powerTravel, max)!;
      expect(stroke.aimAdjustment).toBeLessThan(0);
      const skill = { ...INTERMEDIATE, aimSigma: 0, throwSigma: 0, tipHeightSigma: 0, tipSideSigma,
        launchSpeedSigma: { ...INTERMEDIATE.launchSpeedSigma, stun: 0 } };
      return evaluateStroke(shot, 'stun', 0.5, stroke, [], skill, false).pot;
    };
    expect(play(6, 0.05)).toBeCloseTo(1);
    expect(play(40, 0)).toBeCloseTo(1);
    expect(play(40, 0.05)).toBe(0);
  });
});

it('checks a stop near the rail at the required impact speed', () => {
  const shot = shotGeometry(vec(50, 1.5), eight, top)!;
  const finish = tracePot(shot, 'stop', 0, [], 0.5, true)!;
  const stroke = strokeForRoute(shot, 'stop', 0, 0, max)!;
  const impact = contactAt(stroke, shot.dCueGhost)!;
  expect(finish.hit).toBeCloseTo(rollingEnergy(impact.speed), 8);
});

it('checks the compensated shaft when only the original line is blocked', () => {
  const cue = vec(35, 12), blockers = [vec(34.73, 9.715)];
  const base = shotGeometry(cue, eight, top)!;
  const { g, powerTravel, hit } = tracePot(base, 'stun', 0.625, blockers, 55.05)!;
  const stroke = strokeForRoute(g, 'stun', 0.625, powerTravel, max, blockers)!;
  expect(stroke.height).toBeLessThan(cueClearance(g, blockers, 0.625)!.minHeight);
  expect(cueClearance(g, blockers, 0.625, stroke.aimAdjustment)).toBeNull();
  const pot = potGeometry(base, { type: 'stun', sidespin: 0.625, hit }, max, blockers)!;
  expect(pot.hit).toBeCloseTo(hit, 8);
});

it('does not reuse a clear sidespin exit at a nearby obstructed leave', () => {
  const cue = vec(45, 14), blocker = vec(45.15, 11.33);
  const zone = zoneContext(eight, top, [blocker], [], p => Number(dist(p, vec(55.87, 40.89)) < 1.1));
  const other = add(cue, scale(shotGeometry(cue, eight, top)!.cueDir, 1.04));
  for (const value of [zoneValue, recoveryControl]) {
    expect(value(other, zone, INTERMEDIATE)).toBeGreaterThan(0);
    expect(value(cue, zone, INTERMEDIATE)).toBe(0);
  }
});
