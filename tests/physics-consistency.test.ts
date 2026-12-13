import { describe, expect, it, vi } from 'vitest';
import { rebound } from '../src/cushion';
import { add, angleBetween, dist, norm, rotate, scale, sub, vec } from '../src/geometry';
import { BALL_R, MIN_X, MIN_Y, pocketById } from '../src/table';
import * as shots from '../src/shots';
import * as routes from '../src/route';
import { finalSafetyRoute, expectedNextPot, pocketRisk } from '../src/route';
import { solve } from '../src/solver';
import { INTERMEDIATE, potProbability, routeEase, walkExit, exitLine } from '../src/skill';
import { zoneContext, zoneValue } from '../src/zone';

const ball = vec(50, 25);
const pocket = pocketById('TS');
const ghost = vec(50, 22.75);
const geometry = (cut: number) => shots.shotGeometry(
  add(ghost, scale(rotate(vec(0, -1), cut * Math.PI / 180), 20)), ball, pocket,
)!;

describe('physical shot constraints', () => {
  it('rejects contact through a solid cushion', () => {
    const cue = vec(10, 1.5), object = vec(30, 1.5), corner = pocketById('TR');
    expect(shots.shotGeometry(cue, object, corner)).toBeNull();
    expect(zoneValue(cue, zoneContext(object, corner, []), INTERMEDIATE)).toBe(0);
  });

  it('scratches at a pocket opening, not on the cloth beside it', () => {
    const path = [vec(45, 2.5), vec(55, 2.5)];
    expect(shots.tracePath(path[0], vec(1, 0), 10, []).outcome).toBe('ok');
    expect(pocketRisk(path)).toBe(1);
    expect(shots.tracePath(vec(50, 10), vec(0, -1), 7.5, []).outcome).toBe('ok');
    const scratch = shots.tracePath(vec(50, 10), vec(0, -1), 10, []);
    expect(scratch.outcome).toBe('scratch');
    expect(scratch.end.y).toBeCloseTo(MIN_Y);
  });

  it('only freezes the cue ball on a straight stop shot', () => {
    const g = geometry(8);
    expect(finalSafetyRoute(add(g.ghost, scale(g.cueDir, -20)), ball, INTERMEDIATE)!.type)
      .not.toBe('stop');
    expect(finalSafetyRoute(vec(50, 16), ball, INTERMEDIATE)!.type).toBe('stop');
    expect(shots.departureDir(geometry(0.5), 'stun')).not.toBeNull();
  });

  it('does not share cached stop control with a small cut', () => {
    const nextValue = (p: { x: number; y: number }) => dist(p, ghost) < 0.01 ? 1 : 0;
    const context = () => zoneContext(ball, pocket, [], [], nextValue);
    const zc = context();
    const cue = (cut: number) => add(ghost, scale(geometry(cut).cueDir, -20));
    const straight = zoneValue(cue(0), zc, INTERMEDIATE);
    const smallCut = zoneValue(cue(0.1), zc, INTERMEDIATE);
    expect(smallCut).toBe(zoneValue(cue(0.1), context(), INTERMEDIATE));
    expect(smallCut).toBeLessThan(straight);
  });

  it('applies sidespin at a cushion reached during the slide', () => {
    const object = vec(3, 25), corner = pocketById('TL');
    const aim = norm(sub(corner.target, object));
    const contact = sub(object, scale(aim, 2.25));
    const cue = add(contact, scale(rotate(aim, Math.PI / 6), -20));
    const g = shots.shotGeometry(cue, object, corner)!;
    const dir = shots.departureDir(g, 'follow')!;
    const curve = shots.caromCurve(g, 'follow', 100)!;
    const left = shots.tracePath(contact, dir, 100, [], { curve, sidespin: -0.5 });
    const right = shots.tracePath(contact, dir, 100, [], { curve, sidespin: 0.5 });
    const rail = left.points.findIndex(p => Math.abs(p.x - 1.125) < 1e-6);
    expect(rail).toBeGreaterThan(0);
    expect(dist(left.points[rail + 1], right.points[rail + 1])).toBeGreaterThan(0.01);
  });

  it('carries rail-induced spin to the second cushion when hit firmly', () => {
    const start = vec(88, 30), dir = norm(vec(1, 1));
    const soft = shots.tracePathAtPower(start, dir, 60, []);
    const firm = shots.tracePathAtPower(start, dir, 150, []);
    expect(soft.outcome).toBe('ok');
    expect(firm.outcome).toBe('ok');
    expect(soft.rails).toBe(2);
    expect(firm.rails).toBe(2);
    expect(dist(soft.points[2], firm.points[2])).toBeLessThan(1e-9);

    // Only the slower ball has time to lose all its spin between cushions.
    const incoming = norm(sub(soft.points[2], soft.points[1]));
    const unspun = rebound(incoming, 'y', 1, 0);
    expect(dist(soft.dirAt, unspun.dir)).toBeLessThan(1e-9);
    expect(angleBetween(firm.dirAt, unspun.dir)).toBeGreaterThan(0.05);

    const replay = shots.tracePath(start, dir, firm.travelled, []);
    expect(replay.outcome).toBe('ok');
    expect(replay.powerTravel).toBeCloseTo(150, 2);
    expect(dist(replay.end, firm.end)).toBeLessThan(0.001);
  });

  it.each([
    ['stun', -0.25, 53], ['runThrough', -0.25, 67], ['follow', -0.5, 259],
    ['follow', 0, 205], // An intermediate estimate scratches at the second rail.
  ] as const)('recovers the %s stroke even when trial powers cross a rail', (type, sidespin, power) => {
    const g = shots.shotGeometry(vec(53, 20), vec(74, 15), pocketById('BR'))!;
    const known = shots.traceShotAtPower(g, type, power, [], { sidespin });
    const traced = shots.traceShot(g, type, known.travelled, [], { sidespin });
    expect(known.outcome).toBe('ok');
    expect(traced.outcome).toBe('ok');
    expect(dist(known.end, traced.end)).toBeLessThan(0.01);
  });

  it('validates obstacles at the resolved power, including the slide', () => {
    const cue = vec(53, 20), eight = vec(74, 15), pocket = pocketById('BR');
    const g = shots.shotGeometry(cue, eight, pocket)!;
    const known = shots.traceShotAtPower(g, 'follow', 140, [], { sidespin: 0.25 });
    const traced = shots.traceShot(g, 'follow', known.travelled, [vec(77, 17)], { sidespin: 0.25 });
    expect(traced.outcome).toBe('ok');
    expect(dist(known.end, traced.end)).toBeLessThan(0.01);

    const blocked = zoneContext(eight, pocket, [vec(74, 20)], [],
      p => dist(p, vec(80, 34)) < 2 ? 1 : 0);
    expect(zoneValue(cue, blocked, INTERMEDIATE)).toBe(0);
    const clear = zoneContext(eight, pocket, [vec(80, 17)], [],
      p => dist(p, known.end) < 3 ? 1 : 0);
    expect(zoneValue(cue, clear, INTERMEDIATE)).toBeGreaterThan(0);

    // Blocked lower speeds must not exhaust the scan. The longer slide
    // clears the ball and the two rebounds leave only 57 inches of travel.
    const late = zoneContext(eight, pocket, [vec(77, 18)], [],
      p => dist(p, vec(72, 33)) < 3 ? 1 : 0);
    expect(zoneValue(cue, late, INTERMEDIATE)).toBeGreaterThan(0);
  });

  it('starts stun spin decay at the end of the straight slide', () => {
    const g = geometry(30);
    const power = 60;
    const hit = shots.hitDistance(g, 'stun', power);
    const state = shots.caromSpin(g, 'stun', 0.25, hit)!;
    // At roll a sliding ball retains 5/7 of its initial tangent speed.
    expect(state.rollingStart).toBeCloseTo(hit * (5 / 7 * Math.sin(g.cut)) ** 2, 9);
    expect(state.rollingStart).toBeLessThan(power);
  });

  it('scales the slide curve for every distance-error sample', () => {
    const g = geometry(30), curve = shots.caromCurve(g, 'draw', 40)!;
    const trace = vi.spyOn(shots, 'traceShot');
    try {
      const skill = { ...INTERMEDIATE, aimSigma: 0,
        dirSigma: { stop: 0, follow: 0, stun: 0, runThrough: 0, lowTouch: 0, draw: 0 } };
      expectedNextPot(g.ghost, shots.departureDir(g, 'draw')!, 40, 'draw', 0, [],
        zoneContext(vec(60, 25), pocket, []), skill, 0, { g, pocket }, curve);
      expect(trace.mock.calls.length).toBeGreaterThan(1);
      let checked = 0;
      for (let i = 0; i < trace.mock.calls.length; i++) {
        const result = trace.mock.results[i].value;
        if (result.outcome !== 'ok' || result.rails !== 0) continue;
        expect(result.curve.arc).toBeCloseTo(shots.caromCurve(g, 'draw', trace.mock.calls[i][2])!.arc, 6);
        checked++;
      }
      expect(checked).toBeGreaterThan(1);
    } finally { trace.mockRestore(); }
  });

  it('distinguishes a rail limit from coming to rest', () => {
    const trace = shots.tracePath(vec(25, 25), vec(0, 1), 220, [], { maxRails: 3 });
    expect(trace.travelled).toBeLessThan(220);
    expect(trace.outcome).not.toBe('ok');
    expect(shots.tracePath(vec(25, 25), vec(NaN, 1), 10, []).outcome).toBe('invalid');
  });

  it('tries another beam candidate when the first has no complete finish', () => {
    const finish = vi.spyOn(routes, 'finalSafetyRoute').mockReturnValueOnce(null);
    try {
      expect(solve({ seed: 0, balls: [{ num: 9, pos: ball }] }, INTERMEDIATE)).not.toBeNull();
      expect(finish.mock.calls.length).toBeGreaterThan(1);
    } finally { finish.mockRestore(); }
  });

  it('uses the same slide and roll energy for pot pace and hit power', () => {
    const g = geometry(0);
    const travel = shots.minCueTravel(g, 'follow');
    // Full rolling follow keeps about 16% of the object ball's travel.
    expect(travel).toBeCloseTo(25 * shots.POCKET_PACE * 0.16, 1);
    expect(shots.hitDistance(g, 'follow', travel)).toBeCloseTo(
      shots.hitDistance({ ...g, dCueGhost: 6 }, 'stop', 0), 6,
    );
  });

  it('narrows the pocket margin when the object ball arrives faster', () => {
    const g = geometry(30);
    expect(potProbability(g, pocket, INTERMEDIATE, 200))
      .toBeLessThan(potProbability(g, pocket, INTERMEDIATE, 25 * shots.POCKET_PACE));
  });

  it('charges the energy lost at the actual rail contact', () => {
    const first = vec(25, 25), rail = vec(25, MIN_Y), end = vec(25, 20);
    const dir = vec(0, -1);
    const travel = dist(first, rail) + dist(rail, end);
    const retained = rebound(dir, 'y', 1, 0).speed ** 2;
    const expected = dist(first, rail) + dist(rail, end) / retained;
    const route = shots.tracePath(first, dir, travel, []);
    expect(route.outcome).toBe('ok');
    expect(route.powerTravel).toBeCloseTo(expected, 6);
    expect(dist(route.end, end)).toBeLessThan(1e-9);
    const g = geometry(30);
    expect(routeEase(g, 'follow', 0, travel, 1, dist(first, rail), INTERMEDIATE, expected))
      .toBeLessThan(routeEase(g, 'follow', 0, travel, 1, dist(first, rail), INTERMEDIATE, travel));
  });

  it('resolves a curved rail route with a slide scaled to the required energy', () => {
    const g = geometry(30);
    const route = shots.traceShot(g, 'follow', 80, []);
    expect(route.outcome).toBe('ok');
    expect(route.rails).toBeGreaterThan(0);
    expect(route.powerTravel).toBeGreaterThan(route.travelled);
    expect(route.curve!.arc).toBeCloseTo(shots.caromCurve(g, 'follow', route.powerTravel)!.arc, 2);
  });

  it('charges an immediate rebound when starting against a cushion', () => {
    const contact = vec(MIN_X, 25), corner = pocketById('TL');
    const object = add(contact, scale(norm(sub(corner.target, contact)), 2 * BALL_R));
    const g = shots.shotGeometry(vec(11, 15), object, corner)!;
    const locus = shots.caromLocus(g, 'stun')!;
    const power = 50;
    const [step] = walkExit(g, 'stun', 0, [], INTERMEDIATE, power, 100, locus, exitLine(g, locus, [], 100));
    expect(step.rails).toBe(1);
    expect(step.travel).toBeCloseTo(power * rebound(locus.dir, 'x', 1, 0).speed ** 2, 6);
    expect(step.ease).toBeCloseTo(routeEase(g, 'stun', 0, step.travel, 1, 0, INTERMEDIATE, power), 6);

    const route = shots.traceShot(g, 'stun', step.travel, []);
    expect(route.outcome).toBe('ok');
    expect(route.firstRail).toBe(0);
    expect(route.powerTravel).toBeCloseTo(power, 6);
    expect(dist(route.end, step.point)).toBeLessThan(1e-9);
  });

  it('uses the same straight approximation for the near-straight locus and trace', () => {
    const g = geometry(1.7);
    for (const type of ['follow', 'lowTouch', 'draw'] as const) {
      const locus = shots.caromLocus(g, type)!;
      const tr = shots.traceShot(g, type, 15, []);
      expect(tr.outcome).toBe('ok');
      expect(tr.rails).toBe(0);
      expect(dist(tr.end, add(g.ghost, scale(locus.dir, 15 * locus.eta)))).toBeLessThan(1e-9);
    }
  });
});
