import { describe, expect, it } from 'vitest';
import { vec } from '../src/geometry';
import {
  contactRoll, hitDistance, minCueTravel, minStrokeTravel, shotGeometry, strokeForRoute, traceShot, traceShotAtPower,
} from '../src/shots';
import {
  contactAt, launchSpin, maximumContactHit, minimumContactHit, rollingEnergy, rollingSpeed, strokeForContact,
} from '../src/stroke';
import { INTERMEDIATE, routeEase } from '../src/skill';
import { pocketById } from '../src/table';

describe('cloth friction before contact', () => {
  it('takes one low stroke through draw, stun, partial follow and natural roll', () => {
    const stroke = { speed: rollingSpeed(400), height: -0.2 };
    expect(stroke.speed).toBeCloseTo(1.412, 3);
    expect(contactAt(stroke, 0)!.roll).toBeCloseTo(-0.5);
    expect(contactAt(stroke, 5)!.roll).toBeLessThan(0);
    // Stun occurs when the speed has dropped by one fifth.
    const stun = contactAt(stroke, 7.2)!;
    expect(stun.roll).toBeCloseTo(0, 10);
    expect(stun.speed).toBeCloseTo(0.8 * stroke.speed, 10);
    expect(contactAt(stroke, 10)!.roll).toBeCloseTo(0.32843, 5);
    const rolling = contactAt(stroke, 15)!;
    expect(rolling.roll).toBe(1);
    expect(rollingEnergy(contactAt(stroke, 25)!.speed)).toBeCloseTo(rollingEnergy(rolling.speed) - 10);
    expect(contactAt(stroke, 200)).toBeNull();
  });

  it('accelerates an overspin stroke only until the ball rolls', () => {
    const stroke = { speed: rollingSpeed(400), height: 0.5 };
    expect(contactAt(stroke, 1)!.speed).toBeGreaterThan(stroke.speed);
    expect(contactAt(stroke, 1)!.roll).toBeGreaterThan(1);
    expect(contactAt(stroke, 5)!.roll).toBe(1);
    expect(contactAt(stroke, 10)!.speed).toBeLessThan(contactAt(stroke, 5)!.speed);
  });

  it('rejects invalid strokes, impossible distances and contact at rest', () => {
    const speed = rollingSpeed(300);
    expect(contactAt({ speed, height: 0.4 }, 300)).toBeNull();
    expect(contactAt({ speed, height: 0.501 }, 1)).toBeNull();
    expect(contactAt({ speed, height: -0.501 }, 1)).toBeNull();
    expect(contactAt({ speed, height: NaN }, 1)).toBeNull();
    expect(contactAt({ speed, height: 0 }, -1)).toBeNull();
    expect(contactAt({ speed: 0, height: 0 }, 1)).toBeNull();
    expect(contactAt({ speed: Infinity, height: 0 }, 1)).toBeNull();
  });
});

describe('stroke limits', () => {
  it('shares the tip limit between backspin and sidespin', () => {
    expect(launchSpin(-0.2, -0.5)).toEqual({ roll: -0.5, spin: -0.625 });
    const roll = contactRoll('draw');
    const hit = minimumContactHit(20, roll, 0.5);
    const stroke = strokeForContact(20, hit, roll, 0.5, 2000)!;
    expect(Math.hypot(stroke.height, 0.25)).toBeCloseTo(0.5, 10);
    expect(strokeForContact(20, hit - 1, roll, -0.5, 2000)).toBeNull();
    expect(strokeForContact(20, hit - 1, roll, 0, 2000)).not.toBeNull();
    expect(strokeForContact(40, hit, roll, 0.5, 2000)).toBeNull();
  });

  it('limits launch speed even when the impact is within the power ceiling', () => {
    const hit = maximumContactHit(20, 0, 0, 600);
    expect(hit).toBeCloseTo(200);
    expect(strokeForContact(20, hit, 0, 0, 600)).toBeNull();
    expect(strokeForContact(20, hit - 1, 0, 0, 600)).not.toBeNull();
  });

  it('needs room for a firm sidespin stroke to reach natural roll', () => {
    expect(minimumContactHit(1, 1, 0.625)).toBe(0);
    const hit = maximumContactHit(1, 1, 0.625, 2000);
    expect(hit).toBeLessThan(maximumContactHit(1, 1, 0.5, 2000));
    expect(strokeForContact(1, hit + 1, 1, 0.625, 2000)).toBeNull();
    const stroke = strokeForContact(1, hit, 1, 0.625, 2000)!;
    expect(stroke.height).toBeLessThan(0.4);
    expect(contactAt(stroke, 1)!.roll).toBeCloseTo(1, 10);
  });
});

describe('achievable Route strokes', () => {
  // Same cut and cue travel as the offline pooltool controls.
  const g = shotGeometry(vec(53, 20), vec(74, 15), pocketById('BR'))!;

  it.each([
    ['draw', -5 / 9], ['lowTouch', -10 / 39], ['stun', 0], ['runThrough', 1 / 4], ['follow', 1],
  ] as const)('delivers the direct %s at the requested speed and roll', (type, roll) => {
    const stroke = strokeForRoute(g, type, 0, 20, 2000)!;
    const contact = contactAt(stroke, g.dCueGhost)!;
    expect(contact.roll).toBeCloseTo(roll, 10);
    expect(contact.speed).toBeCloseTo(rollingSpeed(hitDistance(g, type, 20)), 10);
    if (type === 'lowTouch') expect(launchSpin(stroke.height, 0).roll).toBeLessThan(-5 / 9);
  });

  it('rejects a one-rail leave above the launch ceiling', () => {
    const trace = traceShot(g, 'follow', 105, [], { sidespin: 0.5 });
    expect(trace.outcome).toBe('ok');
    expect(trace.rails).toBe(1);
    const limit = maximumContactHit(g.dCueGhost, 1, 0.5, 2000);
    expect(hitDistance(g, 'follow', 105)).toBeLessThan(limit);
    expect(hitDistance(g, 'follow', trace.powerTravel)).toBeGreaterThan(limit);
    expect(strokeForRoute(g, 'follow', 0.5, trace.powerTravel, 2000)).toBeNull();
  });

  it('includes the hit needed to recover energy lost on the rail', () => {
    const trace = traceShot(g, 'follow', 75, [], { sidespin: 0.5 });
    expect(trace.outcome).toBe('ok');
    expect(trace.rails).toBe(1);
    const stroke = strokeForRoute(g, 'follow', 0.5, trace.powerTravel, 2000)!;
    const contact = contactAt(stroke, g.dCueGhost)!;
    expect(rollingEnergy(contact.speed)).toBeCloseTo(hitDistance(g, 'follow', trace.powerTravel), 8);
    expect(rollingEnergy(contact.speed)).toBeGreaterThan(hitDistance(g, 'follow', 75));
    const replay = traceShotAtPower(g, 'follow', trace.powerTravel, [], { sidespin: 0.5 });
    expect(replay.travelled).toBeCloseTo(75, 3);
    expect(replay.end).toEqual(trace.end);
  });

  it('distinguishes pot pace from the softest stroke that can retain draw', () => {
    const travel = minStrokeTravel(g, 'draw');
    expect(travel).toBeGreaterThan(minCueTravel(g, 'draw'));
    expect(strokeForRoute(g, 'draw', 0, travel, 2000)!.height).toBeCloseTo(-0.5, 10);
    expect(strokeForRoute(g, 'draw', 0, travel - 0.01, 2000)).toBeNull();
    expect(strokeForRoute(g, 'follow', 0, minCueTravel(g, 'follow') - 0.01, 2000)).toBeNull();
  });

  it('keeps a short stun at the tip limit after tracing the exact path', () => {
    const cut = shotGeometry(vec(46.5, 3.5), vec(50, 25), pocketById('TS'))!;
    const trace = traceShot(cut, 'stun', minStrokeTravel(cut, 'stun'), []);
    const stroke = strokeForRoute(cut, 'stun', 0, trace.powerTravel, 2000)!;
    expect(stroke.height).toBeCloseTo(-0.5, 10);
    expect(contactAt(stroke, cut.dCueGhost)!.roll).toBeCloseTo(0, 10);
  });

  it('rejects a four-inch touch of low after a long approach to the 8', () => {
    const cut = shotGeometry(vec(28, 25), vec(74, 15), pocketById('BR'))!;
    expect(minCueTravel(cut, 'lowTouch')).toBeLessThan(4);
    expect(minStrokeTravel(cut, 'lowTouch')).toBeGreaterThan(4);
    expect(strokeForRoute(cut, 'lowTouch', 0, 4, INTERMEDIATE.hitMax)).toBeNull();
  });

  it('excludes a stop at the launch ceiling from both onward control and selection', () => {
    const straight = shotGeometry(vec(50, 2.75), vec(50, 35), pocketById('TS'))!;
    const skill = { ...INTERMEDIATE, hitMax: 800 };
    expect(routeEase(straight, 'stop', 0, 0, 0, null, skill)).toBe(0);
    expect(strokeForRoute(straight, 'stop', 0, 0, skill.hitMax)).toBeNull();
    expect(routeEase(straight, 'stop', 0, 0, 0, null, INTERMEDIATE)).toBeGreaterThan(0);
  });

  it('allows a stronger straight stop to retain stun right at the tip limit', () => {
    const straight = shotGeometry(vec(50, 2.75), vec(50, 25), pocketById('TS'))!;
    const stop = strokeForRoute(straight, 'stop', 0, 0, 2000)!;
    expect(stop.height).toBeCloseTo(-0.5, 10);
    expect(contactAt(stop, 20)!.roll).toBeCloseTo(0, 10);
    expect(strokeForRoute(g, 'stop', 0, 0, 2000)).toBeNull();
    expect(strokeForRoute(straight, 'stun', 0, 0, 2000)).toBeNull();
  });
});
