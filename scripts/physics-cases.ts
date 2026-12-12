import { dist, norm, sub, vec, type Vec } from '../src/geometry';
import { INTERMEDIATE } from '../src/skill';
import { cushionRetention, hitDistance, pathPowerTravel, shotGeometry, contactRoll, strokeForRoute, tracePath, traceShot,
  type ShotType, type Sidespin, type TraceResult } from '../src/shots';
import { launchSpin, rollingSpeed } from '../src/stroke';
import { solveFromCue, type PlannedShot } from '../src/solver';
import { MAX_X, MAX_Y, MIN_X, MIN_Y, pocketById, type PocketId } from '../src/table';
import { zoneBar, zoneValue } from '../src/zone';

interface Impact {
  kind: 'shot' | 'path' | 'pocket' | 'cushion';
  start: Vec;
  direction: Vec;
  speed: number;
  roll: number;
  spin: number;
  eight?: Vec;
  nine?: Vec;
}

export interface Reference {
  contact?: { speed: number; roll: number };
  departure: (Vec & { speed: number }) | null;
  contacts: (Vec & { outgoing: Vec & { speed: number } })[];
  end: Vec;
  pots: { cue?: PocketId; eight?: PocketId };
  disturbed: boolean;
}

function shot(name: string, cue: Vec, eight: Vec, pocket: PocketId, type: ShotType,
              spin: Sidespin, travel: number, nine?: Vec, plan?: PlannedShot) {
  const g = shotGeometry(cue, eight, pocketById(pocket))!;
  const trace = traceShot(g, type, travel, nine ? [nine] : [], { sidespin: spin });
  if (trace.outcome !== 'ok' || (plan?.landing && dist(trace.end, plan.landing) > 0.01)) {
    throw new Error(`Cannot reproduce ${name} with traceShot`);
  }
  const speed = rollingSpeed(hitDistance(g, type, trace.powerTravel));
  const stroke = plan?.stroke ?? strokeForRoute(g, type, spin, trace.powerTravel, INTERMEDIATE.hitMax);
  if (!stroke) throw new Error('No achievable stroke for ' + name);
  const impact: Impact = {
    kind: 'shot', start: g.ghost, direction: g.cueDir, eight, nine, speed, spin,
    roll: contactRoll(type),
  };
  // Start the reference at the cue position, before the cloth changes spin.
  const launch = { ...impact, start: cue, speed: stroke.speed, ...launchSpin(stroke.height, spin) };
  return { name, impact, launch, stroke, trace, pocket, plan, tangent: g.tangent, separation: speed * Math.sin(g.cut) };
}

export function shots() {
  const eight = vec(74, 15);
  const cue = vec(53, 20);
  const cases = (['draw', 'stun', 'follow'] as const).map(type =>
    shot(type, cue, eight, 'BR', type, 0, 20));
  cases.push(shot('drag draw', cue, eight, 'BR', 'lowTouch', 0, 20),
    shot('stun-run-through', cue, eight, 'BR', 'runThrough', 0, 20));
  for (const [name, start, nine] of [
    ['one rail', cue, vec(42, 17)],
    ['short', vec(62.2333134901, 18.099436792), vec(67, 40)],
    ['long', vec(32.8493425645, 24.147763225), vec(67, 40)],
  ] as const) {
    const balls = [{ num: 8, pos: eight }, { num: 9, pos: nine }];
    const plan = solveFromCue({ balls, seed: 0 }, INTERMEDIATE, 0, start)?.shots[0];
    if (!plan?.type || !plan.landing || !plan.zone) throw new Error('No Route for ' + name);
    cases.push(shot(name, start, eight, plan.pocket.id, plan.type, plan.sidespin, plan.travel, nine, plan));
  }
  cases.push(shot('right', cue, eight, 'BR', 'follow', 0.5, 105),
    shot('left', vec(53, 30), vec(74, 35), 'TR', 'follow', -0.5, 105));
  return cases;
}

// tracePath takes geometric length. Only completed paths determine the full
// energy budget. A scratch truncates the path, so keep its specified pace.
function rollingPath(kind: 'path' | 'pocket', start: Vec, direction: Vec, travel: number, spin: Sidespin) {
  const trace = tracePath(start, direction, travel, [], { sidespin: spin });
  const power = trace.outcome === 'ok' ? pathPowerTravel(trace.points, direction) : travel;
  const impact: Impact = { kind, start, direction, speed: rollingSpeed(power), roll: 1, spin };
  return { impact, trace };
}

export function banks() {
  return ([-0.5, 0, 0.5] as const).map(spin =>
    rollingPath('path', vec(74, 26), norm(vec(1, 0.45)), 130, spin));
}

export function pockets() {
  return [0, 2, 3].flatMap(offset => [16, 120].map(travel => ({
    offset, ...rollingPath('pocket', vec(50 + offset, 12), vec(0, -1), travel, 0),
  })));
}

// Approximate points read from Mathavan et al. (2010), Fig. 7a, in m/s.
export const measured = [
  [0.26, 0.24], [0.36, 0.32], [1.30, 1.24], [1.52, 1.46],
  [1.75, 1.65], [1.99, 1.83], [2.27, 2.04],
].map(([speed, observed]) => {
  const impact: Impact = {
    kind: 'cushion', start: vec(MAX_X, 25), direction: vec(1, 0), speed, roll: 1, spin: 0,
  };
  const predicted = speed * Math.sqrt(cushionRetention(impact.direction, impact.start));
  return { impact, observed, predicted };
});

export function angleDelta(predicted: Vec, reference: Vec) {
  const cross = reference.x * predicted.y - reference.y * predicted.x;
  const dot = reference.x * predicted.x + reference.y * predicted.y;
  return Math.atan2(cross, dot) * 180 / Math.PI;
}

function rail(p: Vec) {
  const distances = [p.x - MIN_X, MAX_X - p.x, p.y - MIN_Y, MAX_Y - p.y].map(Math.abs);
  const d = Math.min(...distances);
  return d < 0.01 ? 'LRBT'[distances.indexOf(d)] : '';
}

export function rebounds(trace: TraceResult, ref: Reference) {
  const predicted = trace.points.slice(1, -1).flatMap((point, i) => {
    const side = rail(point);
    return side ? [{ side, direction: norm(sub(trace.points[i + 2], point)) }] : [];
  });
  const sequence = predicted.map(p => p.side).join('');
  const actual = ref.contacts.map(p => rail(p) || 'J').join('');
  const angles = [];
  for (let i = 0; i < predicted.length && predicted[i].side === actual[i]; i++) {
    angles.push(angleDelta(predicted[i].direction, ref.contacts[i].outgoing));
  }
  return { sequence, actual, angles };
}

export function consequence(c: ReturnType<typeof shot>, ref: Reference) {
  if (ref.pots.cue) return 'scratch';
  if (ref.pots.eight !== c.pocket) return 'pot changed';
  if (ref.disturbed) return '9 moved';
  if (!c.plan?.zone) return 'control';
  const bar = zoneBar(c.plan.zone, INTERMEDIATE, 0, c.plan.windowRef ?? Infinity);
  if (zoneValue(ref.end, c.plan.zone, INTERMEDIATE) >= bar) return 'in window';
  const balls = [{ num: 8, pos: c.impact.eight! }, { num: 9, pos: c.impact.nine! }];
  const next = solveFromCue({ balls, seed: 0 }, INTERMEDIATE, 1, ref.end);
  return 'outside window, 9 ' + c.plan.zone.pocket.id + ' -> ' + (next?.shots[0].pocket.id ?? 'none');
}
