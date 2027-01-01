import { describe, expect, it } from 'vitest';
import { pockets, shallowRailCuts } from '../scripts/physics-cases';
import { evaluateStroke } from '../src/execution';
import { packPuzzle, unpackPuzzle } from '../src/generation';
import { dist, distPointSegment, norm, rotate, scale, sub, vec } from '../src/geometry';
import { buildPlayback } from '../src/playback';
import { aimAt, pocketAngles, sampledPocketAngles } from '../src/pocket';
import { evaluateRoute, recoveryValue, routeCandidates, zoneTargets } from '../src/route';
import { sceneForStep } from '../src/scene';
import {
  minCueTravel, objectTravel, POCKET_PACE, shotGeometry, strokeForRoute, tracePathAtPower,
} from '../src/shots';
import { INTERMEDIATE, potProbability } from '../src/skill';
import { previewLegFromCue, solveFromCue } from '../src/solver';
import { rollingEnergy } from '../src/stroke';
import { pocketById } from '../src/table';

describe('shared pocket entry', () => {
  const exact = { ...INTERMEDIATE, aimSigma: 0, throwSigma: 0 };
  const side = pocketById('BS');

  it('matches both speeds in the original side-pocket reference controls', () => {
    for (const { offset, trace } of pockets()) {
      if (offset === 1.75) continue;
      expect(trace.outcome).toBe(offset ? 'ok' : 'scratch');
      if (offset) expect(trace.rails).toBeGreaterThan(0);
    }
  });

  it('admits a soft glance but rejects the same firm entry for either ball', () => {
    const glances = pockets().filter(c => c.offset === 1.75);
    expect(glances.map(c => c.trace.outcome)).toEqual(['scratch', 'ok']);
    for (const { offset, impact, trace } of glances) {
      const pocket = aimAt(side, offset);
      const g = shotGeometry(vec(impact.start.x, 24), impact.start, pocket)!;
      const rollout = rollingEnergy(impact.speed);
      const drops = trace.outcome === 'scratch';
      expect(potProbability(g, pocket, exact, rollout)).toBe(Number(drops));
    }
  });

  it('requires enough roll to cross the shelf on a shallow rail cut', () => {
    const pocket = pocketById('TL');
    const ball = vec(56, 43);
    const g = shotGeometry(vec(71, 40), ball, pocket)!;
    const short = g.dBallPocket + pocket.shelf;
    expect(potProbability(g, pocket, exact, short)).toBe(0);
    expect(tracePathAtPower(ball, g.aim, short, []).outcome).not.toBe('scratch');
    for (const { impact, trace } of shallowRailCuts()) {
      expect(impact.start).toEqual(ball);
      expect(dist(impact.direction, g.aim)).toBeLessThan(1e-10);
      expect(potProbability(g, pocket, exact, rollingEnergy(impact.speed))).toBe(1);
      expect(trace.outcome).toBe('scratch');
    }
  });

  it('can send a hanger across a shelf deeper than the usual carry', () => {
    const pocket = pocketById('BL');
    const ball = vec(3, 3);
    const g = shotGeometry(vec(10, 10), ball, pocket)!;
    expect(potProbability(g, pocket, exact, g.dBallPocket * POCKET_PACE)).toBe(0);
    const rollout = objectTravel(g, 'follow', minCueTravel(g, 'follow'));
    expect(rollout).toBeCloseTo(g.dBallPocket + pocket.shelf);
    expect(potProbability(g, pocket, exact, rollout)).toBe(1);
  });

  it('prices a steep side-pocket approach on each sampled line', () => {
    const ball = vec(42, 5);
    const cue = sub(ball, scale(norm(sub(side.center, ball)), 20));
    const g = shotGeometry(cue, ball, side)!;
    const skill = {
      ...INTERMEDIATE, tipHeightSigma: 0, tipSideSigma: 0,
      launchSpeedSigma: { ...INTERMEDIATE.launchSpeedSigma, follow: 0 },
    };
    const stroke = strokeForRoute(g, 'follow', 0, minCueTravel(g, 'follow'), skill.hitMax)!;
    const pot = (throwSigma: number) =>
      evaluateStroke(g, 'follow', 0, stroke, [], { ...skill, throwSigma }, false).pot;
    // Tracing the four aim samples as scratches rejects only the outer
    // left sample. The other three carry 88.35% of the probability.
    expect(pot(0)).toBeCloseTo(0.8835, 3);
    // With throw the other three samples carry 89.12%. The rest
    // comes from inward deflections of the outer left sample.
    expect(pot(0.01)).toBeGreaterThan(0.9);
  });

  it('uses the sampled distance to the mouth and keeps the sign of a miss', () => {
    const ball = vec(42, 5);
    const aim = norm(sub(side.center, ball));
    const distance = dist(ball, side.center);
    const short = distance + 0.5;
    const longer = rotate(aim, 0.02);
    expect(tracePathAtPower(ball, aim, short, []).outcome).toBe('scratch');
    expect(tracePathAtPower(ball, longer, short, []).outcome).toBe('ok');
    expect(sampledPocketAngles(side, ball, longer, short)).toBeNull();

    const miss = rotate(aim, 0.04);
    const rollout = distance * POCKET_PACE;
    expect(tracePathAtPower(ball, miss, rollout, []).outcome).toBe('ok');
    const gap = sampledPocketAngles(side, ball, miss, rollout)!;
    expect(gap.left).toBeLessThan(0);
    expect(gap.right).toBeGreaterThan(-gap.left);
  });

  it('narrows the far edge and mirrors the available angles', () => {
    const margins = (x: number) => {
      const aim = norm(vec(x, -10));
      return pocketAngles(side, aim, 20, 25)!;
    };
    const a = margins(5);
    const b = margins(-5);
    expect(a.left).toBeLessThan(a.right);
    expect(a.left).toBeCloseTo(b.right);
    expect(a.right).toBeCloseTo(b.left);
  });
});

it('gives up pot margin to draw off line and replays the chosen aim after worker transfer', () => {
  const cue = vec(50, 27);
  const eight = vec(50, 10);
  const nine = vec(30, 35);
  const layout = { seed: 0, balls: [{ num: 8, pos: eight }, { num: 9, pos: nine }] };
  const pattern = solveFromCue(layout, INTERMEDIATE, 0, cue)!;
  const message = structuredClone(packPuzzle({ layout, pattern }, INTERMEDIATE));
  const restored = unpackPuzzle(message, INTERMEDIATE);
  const shot = restored.pattern.shots[0];
  const center = pocketById('BS');
  expect(shot.pocket.id).toBe(center.id);
  expect(shot.pocket.center).toEqual(center.target);
  expect(shot.pocket.target.x).toBeGreaterThan(center.target.x);
  expect(shot.pocket.target.y).toBe(center.target.y);
  expect(shot.type).toBe('draw');
  expect(shot.landing!.x).toBeLessThan(cue.x - 4);
  expect(shot.zoneLen).toBeGreaterThan(0);
  expect(shot.zoneLen!).toBeLessThanOrEqual(shot.travel + 1e-8);

  const straight = shotGeometry(cue, eight, center)!;
  const chosen = shotGeometry(cue, eight, shot.pocket, shot.ghost)!;
  expect(shot.ghost).toEqual(chosen.ghost);
  expect(potProbability(chosen, shot.pocket, INTERMEDIATE))
    .toBeLessThan(potProbability(straight, center, INTERMEDIATE));
  const targets = zoneTargets(layout.balls, 1, [], INTERMEDIATE);
  const centered = routeCandidates(straight, [nine], targets, INTERMEDIATE, false);
  expect(centered.length).toBeGreaterThan(0);
  for (const route of centered) {
    const leaveValue = recoveryValue(route.landing, route.zc, targets, INTERMEDIATE);
    const result = evaluateRoute(straight, route, [nine], INTERMEDIATE, true, leaveValue);
    expect(pattern.score).toBeGreaterThan(result.pot * result.position);
  }

  const preview = previewLegFromCue(layout, INTERMEDIATE, 0, cue, shot.zone!)!;
  expect(preview.pocket.target).toEqual(shot.pocket.target);
  const scene = sceneForStep(restored.layout, restored.pattern, 2, INTERMEDIATE);
  expect(scene.shot!.pocketTarget).toEqual(shot.pocket.target);
  expect(scene.shot!.path).toEqual(shot.path);
  const replay = buildPlayback(shot);
  let closest = Infinity;
  for (let i = 0; i < 2000; i++) {
    const { object } = replay.at(replay.duration * i / 2000);
    if (!object) continue;
    expect(distPointSegment(object, eight, scene.shot!.pocketTarget)).toBeLessThan(1e-8);
    closest = Math.min(closest, dist(object, shot.pocket.target));
  }
  expect(closest).toBeLessThan(0.25);
  expect(replay.at(replay.duration).cue).toEqual(shot.landing);
});
