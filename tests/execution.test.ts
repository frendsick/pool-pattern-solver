import { describe, expect, it } from 'vitest';
import { cueClearance, cueElevation } from '../src/clearance';
import { evaluateStroke } from '../src/execution';
import { dist, scale, sub, vec, type Vec } from '../src/geometry';
import { minCueTravel, minStrokeTravel, shotGeometry, strokeForRoute, traceShot } from '../src/shots';
import { elevationReliability, INTERMEDIATE, potProbability, type SkillProfile } from '../src/skill';
import { contactAt } from '../src/stroke';
import { pocketById } from '../src/table';
import { tracePot } from '../src/throw';

const exact: SkillProfile = {
  ...INTERMEDIATE, aimSigma: 0, throwSigma: 0, tipHeightSigma: 0, tipSideSigma: 0,
  elevatedReliability: 1,
  launchSpeedSigma: { stop: 0, stun: 0, draw: 0, lowTouch: 0, runThrough: 0, follow: 0 },
};
const speedOnly = {
  ...exact, launchSpeedSigma: { ...exact.launchSpeedSigma, stop: 0.08, draw: 0.08, follow: 0.08 },
};
const eight = vec(74, 15);
const g = shotGeometry(vec(53, 20), eight, pocketById('BR'))!;
const straight = shotGeometry(vec(50, 16), vec(50, 25), pocketById('TS'))!;

describe('joint execution outcomes', () => {
  it('counts only pots that leave position on the same stroke', () => {
    const stroke = strokeForRoute(straight, 'stop', 0, 0, exact.hitMax)!;
    // The soft hit leaves some forward roll but the object ball stops
    // short. The firm hit makes it and draws back from the ghost.
    const behind = (p: Vec) => Number(p.y < straight.ghost.y);
    const play = (leave: (p: Vec) => number) =>
      evaluateStroke(straight, 'stop', 0, stroke, [], speedOnly, false, leave);
    const result = play(behind);
    expect(result.pot).toBeCloseTo(0.5);
    expect(result.joint).toBeCloseTo(result.pot);
    expect(play(p => 1 - behind(p)).joint).toBe(0);
    expect(play(behind)).toEqual(result);
  });

  it('counts a follow-in scratch as a pot without a usable leave', () => {
    const stroke = strokeForRoute(straight, 'follow', 0, 26, exact.hitMax)!;
    const result = evaluateStroke(straight, 'follow', 0, stroke, [], speedOnly, false,
      p => Number(p.y < 45));
    expect(result.pot).toBeCloseTo(1);
    expect(result.safe).toBeCloseTo(0.5);
    expect(result.joint).toBe(result.safe);
    const scratch = strokeForRoute(straight, 'follow', 0, 30, exact.hitMax)!;
    expect(evaluateStroke(straight, 'follow', 0, scratch, [], exact, false).safe).toBe(0);
  });

  it('checks both the approach and the visible part of the mouth for each aim error', () => {
    const shot = shotGeometry(vec(50, 35), vec(50, 25), pocketById('BS'))!;
    const stroke = strokeForRoute(shot, 'stop', 0, 0, exact.hitMax)!;
    const skill = { ...exact, aimSigma: INTERMEDIATE.aimSigma };
    const pot = (obstacles: Vec[]) =>
      evaluateStroke(shot, 'stop', 0, stroke, obstacles, skill, false).pot;
    expect(pot([])).toBeCloseTo(1);
    // On either side, a hundredth of an inch clears the intended path.
    expect(pot([vec(52.26, 12)])).toBeCloseTo(0.5);
    expect(pot([vec(47.74, 12)])).toBeCloseTo(0.5);
    // On the approach the same gap admits another 0.67 standard
    // deviations on the blocked side, in addition to the open half.
    expect(pot([vec(52.26, 30)])).toBeCloseTo(0.75);
    expect(pot([vec(47.74, 30)])).toBeCloseTo(0.75);
    expect(pot([vec(52.24, 12)])).toBe(0);
    // Both blockers admit about 0.075 standard deviations on either
    // side of center. Roughly 6% of the aim distribution still fits.
    const gap = pot([vec(52.26, 12), vec(47.74, 12)]);
    expect(gap).toBeGreaterThan(0.045);
    expect(gap).toBeLessThan(0.075);
  });

  it('keeps the aim errors that fit between two balls on the approach', () => {
    const shot = shotGeometry(vec(50, 45), vec(50, 25), pocketById('BS'))!;
    const stroke = strokeForRoute(shot, 'stop', 0, 0, exact.hitMax)!;
    const blockers = [vec(52.267, 36), vec(47.725, 31)];
    const skill = { ...exact, aimSigma: INTERMEDIATE.aimSigma };
    // The clear angles are about -0.60 and +0.63 standard deviations.
    // The central 46% of aims fit through the gap and make the stop.
    const result = evaluateStroke(shot, 'stop', 0, stroke, blockers, skill, false);
    expect(result.pot).toBeCloseTo(0.46, 2);
    expect(result.safe).toBe(result.pot);
  });

  it('distinguishes cut-dependent throw from residual noise on an open, long pot', () => {
    const shot = shotGeometry(vec(88, 42), vec(50, 24), pocketById('BL'))!;
    const stroke = strokeForRoute(shot, 'follow', 0, minCueTravel(shot, 'follow'), exact.hitMax)!;
    const skill = { ...exact, aimSigma: INTERMEDIATE.aimSigma, throwSigma: INTERMEDIATE.throwSigma };
    const pot = evaluateStroke(shot, 'follow', 0, stroke, [], skill, false).pot;
    expect(pot).toBeGreaterThan(0.3);
    expect(pot).toBeLessThan(0.7);
    // On a nearly full hit, throw partly cancels the effect of small aim errors.
    const estimate = potProbability(shot, shot.pocket, skill);
    expect(pot).toBeGreaterThan(estimate);
    expect(pot - estimate).toBeLessThan(0.03);
    expect(evaluateStroke(shot, 'follow', 0, stroke, [], skill, true).pot).toBe(pot);
  });
});

describe('the stroke sets the carom', () => {
  it('loses more backspin on a soft draw from 40 inches than from 6 inches', () => {
    // Keep the intended contact, speed at impact and leave identical.
    function draw(distance: number) {
      const cue = sub(g.ghost, scale(g.cueDir, distance));
      const base = shotGeometry(cue, eight, g.pocket)!;
      const { g: shot, powerTravel } = tracePot(base, 'draw', 0, [], 35)!;
      const stroke = strokeForRoute(shot, 'draw', 0, powerTravel, exact.hitMax)!;
      const soft = { ...stroke, speed: stroke.speed * (1 - speedOnly.launchSpeedSigma.draw) };
      const roll = contactAt(soft, shot.dCueGhost)!.roll;
      const result = evaluateStroke(shot, 'draw', 0, stroke, [], speedOnly, false,
        p => Number(dist(p, vec(65, 48.5)) < 8));
      return { roll, ...result };
    }
    const near = draw(6);
    const far = draw(40);
    expect(near.roll).toBeLessThan(-0.5);
    expect(far.roll).toBeGreaterThan(-0.3);
    expect(near.pot).toBeCloseTo(1);
    expect(far.pot).toBeCloseTo(1);
    expect(near.joint).toBeCloseTo(1);
    expect(far.joint).toBe(0);
  });

  it('changes the draw angle with tip height and gives a spotted cue finer control', () => {
    const stroke = strokeForRoute(g, 'draw', 0, 20, exact.hitMax)!;
    const skill = { ...exact, tipHeightSigma: 0.035 };
    const play = (fromHand: boolean) => evaluateStroke(g, 'draw', 0, stroke, [], skill, fromHand,
      p => Number(dist(p, vec(68, 35.5)) < 3));
    expect(play(false).joint).toBe(0);
    expect(play(true).joint).toBeCloseTo(1);
  });

  it('bounds both offsets at the practical tip limit', () => {
    const power = minStrokeTravel(g, 'draw');
    const stroke = strokeForRoute(g, 'draw', 0, power, exact.hitMax)!;
    expect(stroke.height).toBeCloseTo(-0.5);
    const skill = { ...exact, tipHeightSigma: 0.02, tipSideSigma: 0.02 };
    expect(evaluateStroke(g, 'draw', 0, stroke, [], skill, false).pot).toBeCloseTo(1);
    expect(evaluateStroke(g, 'draw', 0.5, stroke, [], skill, false).pot).toBe(0);
  });

  it.each([
    [0.5, 1, vec(55.4, 37.2)],
    [-0.5, 2, vec(65.0, 40.4)],
  ] as const)('carries tip error through %s sidespin and %i rail contacts', (sidespin, rails, target) => {
    const trace = traceShot(g, 'follow', 75, [], { sidespin });
    expect(trace.rails).toBe(rails);
    expect(dist(trace.end, target)).toBeLessThan(0.1);
    const stroke = strokeForRoute(g, 'follow', sidespin, trace.powerTravel, exact.hitMax)!;
    const play = (tipSideSigma: number, position: Vec, radius: number) =>
      evaluateStroke(g, 'follow', sidespin, stroke, [], { ...exact, tipSideSigma }, false,
        p => Number(dist(p, position) < radius));
    expect(play(0, trace.end, 1e-7).joint).toBeCloseTo(1);
    // The change in contact can offset part of the change in rebound.
    // Both signs of tip error miss by more than an inch.
    const uncertain = play(0.035, target, 1);
    expect(uncertain.pot).toBeCloseTo(1);
    expect(uncertain.safe).toBeCloseTo(1);
    expect(uncertain.joint).toBe(0);
    expect(play(0.035, target, 3).joint).toBeCloseTo(1);
  });
});

it('prices the extra elevation needed when a sampled tip lands lower over a ball', () => {
  const cue = vec(50, 14), ball = vec(50, 25), obstacles = [vec(50, 11.6)];
  const shot = shotGeometry(cue, ball, pocketById('TS'))!;
  const stroke = strokeForRoute(shot, 'follow', 0, 10, exact.hitMax, obstacles)!;
  const skill = { ...exact, elevatedReliability: 0.6, tipHeightSigma: 0.01 };
  const lower = cueElevation(cueClearance(shot, obstacles), stroke.height - skill.tipHeightSigma);
  expect(lower).toBeGreaterThan(stroke.elevation!);
  const result = evaluateStroke(shot, 'follow', 0, stroke, obstacles, skill, false);
  const normal = elevationReliability(stroke.elevation!, skill);
  expect(result.pot).toBeCloseTo((normal + elevationReliability(lower, skill)) / 2, 8);
});
