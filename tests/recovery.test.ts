import { describe, expect, it, vi } from 'vitest';
import { add, cross, dist, norm, scale, sub, vec } from '../src/geometry';
import * as routes from '../src/route';
import { evaluateRoute, finalSafetyRoute, recoveryValue, routeCandidates, zoneTargets } from '../src/route';
import { shotGeometry, strokeForRoute, traceContact } from '../src/shots';
import { INTERMEDIATE } from '../src/skill';
import { solveFromCue } from '../src/solver';
import { contactAt } from '../src/stroke';
import { pocketById } from '../src/table';
import { buildSurfaces } from '../src/value';
import { recoveryControl, zoneBar, zoneValue } from '../src/zone';

describe('recovery from a speed error', () => {
  const cue = vec(44, 14), seven = vec(30, 15), eight = vec(50, 25), nine = vec(75, 35);
  const balls = [{ num: 8, pos: eight }, { num: 9, pos: nine }];
  const zones = zoneTargets(balls, 0, buildSurfaces(balls, INTERMEDIATE), INTERMEDIATE);
  const corner = zones.find(t => t.pocket.id === 'BR')!;
  const side = zones.find(t => t.pocket.id === 'BS')!;
  const g = shotGeometry(cue, seven, pocketById('TL'))!;
  const stroke = strokeForRoute(g, 'runThrough', 0, 277, INTERMEDIATE.hitMax)!;
  function leave(speed: number) {
    const contact = contactAt({ ...stroke, speed: stroke.speed * speed }, g.dCueGhost)!;
    const trace = traceContact(g, contact, 0, [eight, nine]);
    expect(trace.outcome).toBe('ok');
    return trace.end;
  }

  const planned = leave(1);
  const value = recoveryValue(planned, corner.zc, zones, INTERMEDIATE);
  const cornerOnly = recoveryValue(planned, corner.zc, [corner], INTERMEDIATE);

  function continuation(p: typeof planned, target: routes.ZoneTarget) {
    return zoneValue(p, target.zcPot, INTERMEDIATE) * recoveryControl(p, target.zc, INTERMEDIATE);
  }

  it('prefers the harder pot when it keeps a better angle to reach the 9', () => {
    const long = leave(1.05);
    const cut = (p: typeof planned) => {
      const shot = shotGeometry(p, eight, corner.pocket)!;
      return cross(shot.aim, shot.cueDir);
    };
    expect(cut(planned) * cut(long)).toBeLessThan(0);
    expect(zoneValue(long, side.zcPot, INTERMEDIATE)).toBeGreaterThan(zoneValue(long, corner.zcPot, INTERMEDIATE));
    expect(continuation(long, corner)).toBeGreaterThan(continuation(long, side));
    expect(value(long)).toBe(cornerOnly(long));
    expect(value(long)).toBeLessThan(value(planned));
  });

  it('can change pockets if the cue runs farther across the shot line', () => {
    const long = leave(1.1);
    expect(value(planned)).toBe(cornerOnly(planned));
    expect(value(planned)).toBeCloseTo(zoneValue(planned, corner.zcPot, INTERMEDIATE), 9);
    expect(continuation(long, side)).toBeGreaterThan(continuation(long, corner));
    expect(value(long)).toBeGreaterThan(0.8);
    expect(cornerOnly(long)).toBeLessThan(0.1);
    expect(value(eight)).toBe(0);
  });

  it('keeps the planned pot price even if a different pocket is easier', () => {
    const cue = vec(43.02556, 36.39503);
    const pot = zoneValue(cue, corner.zcPot, INTERMEDIATE);
    expect(zoneValue(cue, side.zcPot, INTERMEDIATE)).toBeGreaterThan(pot + 0.1);
    expect(recoveryValue(cue, corner.zc, zones, INTERMEDIATE)(cue)).toBeCloseTo(pot, 9);
  });

  it('chooses the same recovery regardless of the planned pocket', () => {
    const start = vec(44, 34), short = vec(41.38, 34.71);
    const best = (cue: typeof start) => Math.max(continuation(cue, corner), continuation(cue, side));
    expect(continuation(short, corner)).toBeGreaterThan(continuation(short, side));
    for (const target of [corner, side]) {
      const estimate = recoveryValue(start, target.zc, zones, INTERMEDIATE);
      const pot = zoneValue(start, target.zcPot, INTERMEDIATE);
      expect(estimate(short)).toBeCloseTo(pot * best(short) / best(start), 9);
    }
  });
});

it('keeps the stop inside the window when the 8 uses the edge of the side pocket', () => {
  const stop = vec(50, 40);
  const line = norm(sub(pocketById('TR').target, stop));
  const cue = sub(stop, scale(line, 12));
  const balls = [
    { num: 7, pos: add(stop, scale(line, 2.25)) },
    { num: 8, pos: vec(47.1, 4) },
    { num: 9, pos: vec(30, 35) },
  ];
  const [seven, eight] = solveFromCue({ seed: 0, balls }, INTERMEDIATE, 0, cue)!.shots;
  expect(seven.type).toBe('stop');
  expect(eight.pocket.id).toBe('BS');
  expect(eight.pocket.target.x).not.toBe(eight.pocket.center.x);
  const bar = zoneBar(seven.zone!, INTERMEDIATE, 0, seven.windowRef!);
  const value = zoneValue(eight.cuePos, seven.zone!, INTERMEDIATE);
  expect(seven.windowRef).toBeCloseTo(value, 8);
  expect(value).toBeGreaterThanOrEqual(bar);
});

describe('finishing from a sampled leave', () => {
  it('measures the last part of the path in the new window after a pocket change', () => {
    const cue = vec(12, 32), eight = vec(25, 25), nine = vec(44, 15);
    const balls = [{ num: 8, pos: eight }, { num: 9, pos: nine }];
    const corner = pocketById('BR');
    const g = shotGeometry(cue, eight, corner)!;
    const targets = zoneTargets(balls, 1, [], INTERMEDIATE);
    const candidates = routeCandidates(g, [nine], targets, INTERMEDIATE, false);
    // Isolate the follow that enters the bottom-left window only at the end.
    const route = candidates.find(c => c.nextPocket.id === 'TL' && c.type === 'follow' &&
      c.sidespin === -0.5 && Math.round(c.travel) === 51)!;
    const proposals = vi.spyOn(routes, 'routeCandidates').mockImplementation(
      shot => shot.pocket === corner ? [route] : [],
    );
    try {
      const [opening, finish] = solveFromCue({ seed: 0, balls }, INTERMEDIATE, 0, cue)!.shots;
      expect(finish.pocket.id).toBe('BL');
      const start = route.path.at(-2)!;
      const dir = norm(sub(route.landing, start));
      expect(opening.zoneLen).toBeCloseTo(dist(start, route.landing) % routes.WALK_STEP, 8);
      expect(opening.entryDeg).toBeCloseTo(routes.lineAngleDeg(dir, opening.zone!), 8);
    } finally { proposals.mockRestore(); }
  });

  it('prefers a Route that can recover to the side pocket', () => {
    const cue = vec(36, 33), eight = vec(60, 25), nine = vec(50, 25);
    const balls = [{ num: 8, pos: eight }, { num: 9, pos: nine }];
    const g = shotGeometry(cue, eight, pocketById('BR'))!;
    const targets = zoneTargets(balls, 1, [], INTERMEDIATE);
    const candidates = routeCandidates(g, [nine], targets, INTERMEDIATE, false);
    const corner = pocketById('BL');
    function score(type: 'runThrough' | 'lowTouch', travel: number, locked: boolean) {
      const route = candidates.find(c => c.type === type && c.travel === travel &&
        c.sidespin === 0 && c.nextPocket === corner)!;
      const outcome = evaluateRoute(g, route, [nine], INTERMEDIATE, true, leave =>
        finalSafetyRoute(leave, nine, INTERMEDIATE, false, locked ? corner : undefined)?.value ?? 0);
      return outcome.pot * outcome.position;
    }

    expect(score('lowTouch', 10, true)).toBeLessThan(score('runThrough', 8, true));
    const recovered = score('lowTouch', 10, false);
    expect(recovered).toBeGreaterThan(score('runThrough', 8, false) + 0.03);
    const pattern = solveFromCue({ seed: 0, balls }, INTERMEDIATE, 0, cue)!;
    const [opening, finish] = pattern.shots;
    expect(pattern.score).toBeGreaterThanOrEqual(0.98 * recovered);
    // Both shots are already priced. No separate multiplier for the planned 9.
    expect(pattern.score).toBeCloseTo(opening.potProb * opening.eNext!, 10);
    expect(opening.zone!.pocket).toBe(finish.pocket);
  });

  const nine = vec(47, 40);
  const layout = { seed: 0, balls: [{ num: 8, pos: vec(35, 18) }, { num: 9, pos: nine }] };
  const targets = zoneTargets(layout.balls, 1, [], INTERMEDIATE);
  const corner = targets.find(t => t.pocket.id === 'TL')!;
  const safe = vec(58, 29.5), risky = vec(54.5, 31);
  const value = recoveryValue(safe, corner.zc, targets, INTERMEDIATE);

  it('distinguishes similar pots by scratch risk on the 9', () => {
    const a = finalSafetyRoute(safe, nine, INTERMEDIATE)!;
    const b = finalSafetyRoute(risky, nine, INTERMEDIATE)!;
    expect(Math.abs(a.potProb - b.potProb)).toBeLessThan(0.03);
    expect(value(safe)).toBeGreaterThan(1.5 * value(risky));
    expect(value(risky)).toBeCloseTo(b.potProb * b.noScratch, 8);
    expect(value(nine)).toBe(0);
  });

  it('uses exact placement only for a player-selected Alternative Leave', () => {
    const selected = vec(62, 22);
    const placed = solveFromCue(layout, INTERMEDIATE, 1, selected)!;
    const exact = finalSafetyRoute(selected, nine, INTERMEDIATE, true)!;
    expect(placed.shots[0].cuePos).toEqual(selected);
    expect(placed.score).toBeCloseTo(exact.potProb * exact.noScratch, 8);
    expect(Math.abs(placed.score - value(selected))).toBeGreaterThan(0.01);
  });
});
