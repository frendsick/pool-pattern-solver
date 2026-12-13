import { describe, expect, it } from 'vitest';
import { decaySpin } from '../src/cushion';
import { evaluateStroke } from '../src/execution';
import { cross, dist, distPointSegment, dot, rotate, scale, sub, vec } from '../src/geometry';
import { buildPlayback } from '../src/playback';
import { finalSafetyRoute } from '../src/route';
import { sceneForStep } from '../src/scene';
import { contactRoll, cuePathClear, shotGeometry, SLIDING_DISTANCE_SHARE, strokeForRoute, traceContact, tracePathAtPower, traceShot } from '../src/shots';
import { INTERMEDIATE } from '../src/skill';
import { solveFromCue } from '../src/solver';
import { contactAt, launchSpin, rollingEnergy, strokeForContact } from '../src/stroke';
import { BALL_R, pocketById } from '../src/table';
import { potGeometry, throwAngle, tracePot } from '../src/throw';
import { zoneBar, zoneContext, zoneValue } from '../src/zone';

const pocket = pocketById('TS');
const ball = vec(50, 25);
const ghost = vec(50, 25 - 2 * BALL_R);
function cut(degrees: number) {
  const cue = sub(ghost, scale(rotate(vec(0, 1), degrees * Math.PI / 180), 10));
  return shotGeometry(cue, ball, pocket)!;
}

describe('throw at contact', () => {
  const speed = 1.341;
  const halfBall = cut(30);

  // TP A.14, friction fit and equations 15-17. Use the same speed and cut
  // with the roll that actually reaches contact for each named action.
  it.each([
    ['stun', 3.55], ['draw', 2.03], ['follow', 1.00],
  ] as const)('compares %s at the same half-ball hit', (type, degrees) => {
    const angle = throwAngle(halfBall, speed, contactRoll(type), 0);
    expect(angle * 180 / Math.PI).toBeCloseTo(degrees, 2);
    expect(throwAngle(halfBall, 2 * speed, contactRoll(type), 0)).toBeLessThan(angle);
    expect(throwAngle(cut(-30), speed, contactRoll(type), 0)).toBeCloseTo(-angle, 10);
  });

  it('adds inside spin, gears with outside spin and reverses with excess outside spin', () => {
    const right = cut(10);
    const gearing = speed * Math.sin(right.cut);
    const natural = throwAngle(right, speed, 0, 0);
    expect(natural).toBeGreaterThan(0);
    expect(throwAngle(right, speed, 0, gearing)).toBeGreaterThan(natural);
    expect(throwAngle(right, speed, 0, -gearing)).toBeCloseTo(0, 10);
    expect(throwAngle(right, speed, 0, -2 * gearing)).toBeLessThan(0);
    expect(throwAngle(cut(0), speed, 0, 0)).toBe(0);
    expect(throwAngle(cut(0), speed, 0, gearing)).toBeGreaterThan(0);
  });

  it('requires compensation with an exact stroke into a narrow opening', () => {
    const skill = { ...INTERMEDIATE, aimSigma: 0, throwSigma: 0, tipHeightSigma: 0, tipSideSigma: 0,
      launchSpeedSigma: { ...INTERMEDIATE.launchSpeedSigma, stun: 0 } };
    const base = halfBall;
    const blockers = [vec(47.7, 37), vec(52.3, 37)];
    const hit = rollingEnergy(speed);
    const g = potGeometry(base, { type: 'stun', sidespin: 0, hit }, skill.hitMax)!.g;
    const make = (shot: typeof base, error = skill) => {
      const stroke = strokeForContact(shot.dCueGhost, hit, 0, 0, skill.hitMax)!;
      return evaluateStroke(shot, 'stun', 0, stroke, blockers, error, false).pot;
    };
    expect(make(base)).toBe(0);
    expect(make(g)).toBeCloseTo(1);
    expect(make(g, { ...skill, throwSigma: INTERMEDIATE.throwSigma })).toBeLessThan(0.5);
    expect(make(g, { ...skill, tipSideSigma: 0.1 })).toBe(0);
  });

  it('rejects a blocker that clips only the corrected approach', () => {
    const planned = tracePot(halfBall, 'stun', 0, [], 40)!;
    const shift = sub(planned.g.ghost, ghost);
    const blocker = sub(planned.g.ghost, scale(shift, -2.24 / dist(ghost, planned.g.ghost)));
    expect(distPointSegment(blocker, halfBall.cue, ghost)).toBeGreaterThan(2 * BALL_R);
    expect(tracePot(halfBall, 'stun', 0, [blocker], 40)).toBeNull();
  });
});

it('uses the same corrected contact for the Route, Position Window, diagram and replay', () => {
  const cue = vec(53, 20), eight = vec(74, 15), nine = vec(74, 44);
  const layout = { seed: 0, balls: [{ num: 8, pos: eight }, { num: 9, pos: nine }] };
  const pattern = solveFromCue(layout, INTERMEDIATE, 0, cue)!;
  const [first, last] = pattern.shots;
  expect(first).toMatchObject({ type: 'follow', sidespin: 0.25, rails: 1 });
  for (const [i, shot] of pattern.shots.entries()) {
    const g = shotGeometry(shot.cuePos, shot.ball.pos, shot.pocket, shot.ghost)!;
    const impact = contactAt(shot.stroke, g.dCueGhost)!;
    const spin = launchSpin(shot.stroke.height, shot.sidespin).spin * shot.stroke.speed;
    const angle = throwAngle(g, impact.speed, impact.roll, decaySpin(spin, impact.loss, 0));
    expect(Math.abs(angle)).toBeGreaterThan(0.001);
    expect(Math.atan2(cross(g.normal, g.aim), dot(g.normal, g.aim))).toBeCloseTo(angle, 6);
    expect(shot.cutDeg).toBeCloseTo(g.cut * 180 / Math.PI, 8);
    expect(shot.path![0]).toEqual(shot.ghost);
    const trace = traceContact(g, impact, spin, i ? [] : [nine]);
    expect(dist(trace.end, shot.landing!)).toBeLessThan(1e-6);
    const scene = sceneForStep(layout, pattern, 2 + i, INTERMEDIATE);
    expect(scene.shot!.ghost).toEqual(shot.ghost);
    expect(scene.shot!.pocketTarget).toEqual(shot.pocket.target);
    const playback = buildPlayback(shot);
    const rolling = Array.from({ length: 100 }, (_, n) => playback.at(playback.duration * n / 100))
      .find(state => state.object && dist(state.object, shot.ball.pos) > 0.1);
    expect(distPointSegment(rolling!.object!, shot.ball.pos, shot.pocket.target)).toBeLessThan(1e-8);
    expect(playback.at(playback.duration).cue).toEqual(shot.landing);
  }

  const base = shotGeometry(cue, eight, first.pocket)!;
  const uncorrected = traceShot(base, first.type!, first.travel, [nine], { sidespin: first.sidespin });
  expect(dist(uncorrected.end, first.landing!)).toBeGreaterThan(0.5);
  const zone = first.zone!;
  const finish = shotGeometry(first.landing!, nine, zone.pocket)!;
  expect(dist(potGeometry(finish, zone.potStroke!, INTERMEDIATE.hitMax)!.g.ghost, last.ghost)).toBeLessThan(1e-6);
  expect(zoneValue(first.landing!, zone, INTERMEDIATE))
    .toBeGreaterThanOrEqual(zoneBar(zone, INTERMEDIATE, 0, first.windowRef!));
});

it('keeps a pot when only the uncorrected approach clips the 9', () => {
  const cue = vec(51.74, 12.9), eight = vec(50, 25), nine = vec(52.9, 19.2);
  const layout = { seed: 0, balls: [{ num: 8, pos: eight }, { num: 9, pos: nine }] };
  const [shot] = solveFromCue(layout, INTERMEDIATE, 0, cue)!.shots;
  expect(shot.pocket.id).toBe('TS');
  const base = shotGeometry(cue, eight, pocketById('TS'))!;
  expect(cuePathClear(cue, base.ghost, [nine])).toBe(false);
  expect(cuePathClear(cue, shot.ghost, [nine])).toBe(true);
});

it('retains stun at a longer approach by recalculating the pace and throw', () => {
  const base = shotGeometry(vec(40, 28), vec(62, 38), pocketById('TR'))!;
  const stroke = { type: 'stun', sidespin: 0, hit: 113.223 } as const;
  const { g, hit } = potGeometry(base, stroke, INTERMEDIATE.hitMax)!;
  expect(strokeForContact(g.dCueGhost, stroke.hit, 0, 0, INTERMEDIATE.hitMax)).toBeNull();
  expect(strokeForContact(g.dCueGhost, hit, 0, 0, INTERMEDIATE.hitMax)).not.toBeNull();
  expect(potGeometry(base, stroke, hit)).toBeNull();
});

it('drops an exact short follow at the minimum shelf pace', () => {
  const base = shotGeometry(vec(6, 10), vec(3, 3.25), pocketById('BL'))!;
  const { g, powerTravel } = tracePot(base, 'follow', 0, [], 2, true)!;
  const stroke = strokeForRoute(g, 'follow', 0, powerTravel, INTERMEDIATE.hitMax)!;
  const exact = { ...INTERMEDIATE, aimSigma: 0, throwSigma: 0, tipHeightSigma: 0, tipSideSigma: 0,
    launchSpeedSigma: { ...INTERMEDIATE.launchSpeedSigma, follow: 0 } };
  expect(evaluateStroke(g, 'follow', 0, stroke, [], exact, false).pot).toBeCloseTo(1);
});

it('rejects a finish that only drops after an execution error', () => {
  const cue = vec(14.7, 31), nine = vec(29.82, 8.77);
  const finish = finalSafetyRoute(cue, nine, INTERMEDIATE, false, pocketById('BS'))!;
  const { g, stroke } = finish;
  const impact = contactAt(stroke, g.dCueGhost)!;
  const rollout = rollingEnergy(impact.speed) * SLIDING_DISTANCE_SHARE * Math.cos(g.cut) ** 2;
  expect(tracePathAtPower(nine, g.aim, rollout, []).outcome).toBe('scratch');
});

it('excludes a blocked tip from the resolved window even when a rolling pot fits', () => {
  const cue = vec(50, 14), nine = vec(50, 11.6);
  const zone = zoneContext(ball, pocket, [nine]);
  expect(zoneValue(cue, zone, INTERMEDIATE)).toBeGreaterThan(0);
  zone.potStroke = { type: 'stop', sidespin: 0, hit: 100 };
  expect(zoneValue(cue, zone, INTERMEDIATE)).toBe(0);
  zone.potStroke = { type: 'follow', sidespin: 0, hit: 100 };
  expect(zoneValue(cue, zone, INTERMEDIATE)).toBeGreaterThan(0);
});
