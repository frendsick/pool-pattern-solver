import { rebound } from '../src/cushion';
import { dist, norm, sub, vec, type Vec } from '../src/geometry';
import { INTERMEDIATE } from '../src/skill';
import { contactRoll, hitDistance, shotGeometry, strokeForRoute, tracePathAtPower, traceShot, traceShotAtPower,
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

interface Velocity extends Vec {
  speed: number;
  spin: number; // Signed Rω in m/s.
}

export interface Reference {
  contact?: { speed: number; roll: number };
  departure: Velocity | null;
  contacts: (Vec & { incoming: Velocity; outgoing: Velocity })[];
  end: Vec;
  pots: { cue?: PocketId; eight?: PocketId };
  disturbed: boolean;
}

function shot(name: string, cue: Vec, eight: Vec, pocket: PocketId, type: ShotType,
              spin: Sidespin, input: number | PlannedShot, nine?: Vec) {
  const obstacles = nine ? [nine] : [];
  const plan = typeof input === 'number' ? undefined : input;
  const g = shotGeometry(cue, eight, plan?.pocket ?? pocketById(pocket), plan?.ghost)!;
  const trace = typeof input === 'number'
    ? traceShotAtPower(g, type, input, obstacles, { sidespin: spin })
    : traceShot(g, type, input.travel, obstacles, { sidespin: spin });
  if (trace.outcome !== 'ok' || (plan?.landing && dist(trace.end, plan.landing) > 0.01)) {
    throw new Error(`Cannot reproduce ${name}`);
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
  // Freeze the free-cloth energies (inches) from ac17d41 so that changing
  // cushion losses cannot change the strokes we send to pooltool.
  const layouts = [
    ['one rail', cue, vec(42, 17), 0.625, 122.14625445884619],
    ['short', vec(62.2333134901, 18.099436792), vec(67, 40), 0.625, 97.8457771274694],
    ['long', vec(32.8493425645, 24.147763225), vec(67, 40), 0.25, 104.62730568509566],
  ] as const;
  for (const [name, start, nine, spin, power] of layouts) {
    cases.push(shot(name, start, eight, 'BR', 'follow', spin, power, nine));
  }
  const mirroredPower = 136.55700264372874;
  cases.push(shot('right', cue, eight, 'BR', 'follow', 0.5, mirroredPower),
    shot('left', vec(53, 30), vec(74, 35), 'TR', 'follow', -0.5, mirroredPower));

  for (const [name, start, nine] of layouts) {
    const balls = [{ num: 8, pos: eight }, { num: 9, pos: nine }];
    const plan = solveFromCue({ balls, seed: 0 }, INTERMEDIATE, 0, start)?.shots[0];
    if (!plan?.type || !plan.landing || !plan.zone) throw new Error('No Route for ' + name);
    cases.push(shot(name, start, eight, plan.pocket.id, plan.type, plan.sidespin, plan, nine));
  }
  return cases;
}

// The original rolling controls specify Rω/v directly, independent of tip offset.
function rollingPath(kind: 'path' | 'pocket', start: Vec, direction: Vec, power: number, spin: number) {
  const speed = rollingSpeed(power);
  const trace = tracePathAtPower(start, direction, power, [], { spin: spin * speed });
  const impact: Impact = { kind, start, direction, speed, roll: 1, spin };
  return { impact, trace };
}

export function banks() {
  const controls = [[-0.5, 178.41168999771972], [0, 174.4229372390984], [0.5, 171.41010480724586]];
  return controls.map(([spin, power]) =>
    rollingPath('path', vec(74, 26), norm(vec(1, 0.45)), power, spin));
}

export function pockets() {
  // At three inches off center the original paths included cushion losses.
  const controls = [[0, 16, 120], [1.75, 16, 120], [2, 16, 120], [3, 18.496951219512194, 232.32051540484815]];
  return controls.flatMap(([offset, ...powers]) => powers.map(power => ({
    offset, ...rollingPath('pocket', vec(50 + offset, 12), vec(0, -1), power, 0),
  })));
}

export function shallowRailCuts() {
  // Hold the original TL approach from #33 fixed if the table model changes.
  const start = vec(56, 43);
  const inset = 4.5 / (2 * Math.SQRT2);
  const target = vec(inset, 50 - inset);
  const direction = norm(sub(target, start));
  return [4, 100].map(carry =>
    rollingPath('pocket', start, direction, dist(start, target) + carry, 0));
}

// Approximate points read from Mathavan et al. (2010), Fig. 7a, in m/s.
export const measured = [
  [0.26, 0.24], [0.36, 0.32], [1.30, 1.24], [1.52, 1.46],
  [1.75, 1.65], [1.99, 1.83], [2.27, 2.04],
].map(([speed, observed]) => {
  const impact: Impact = {
    kind: 'cushion', start: vec(MAX_X, 25), direction: vec(1, 0), speed, roll: 1, spin: 0,
  };
  const predicted = rebound(impact.direction, 'x', speed, 0).immediateSpeed;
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

// Isolate each cushion impulse from upstream errors by using pooltool's
// incoming state. Ignore jaw contacts, which have different normals.
export function cushionDeltas(ref: Reference) {
  return ref.contacts.flatMap(contact => {
    const side = rail(contact);
    if (!side) return [];
    const { incoming, outgoing } = contact;
    const wall = side === 'L' || side === 'R' ? 'x' : 'y';
    const result = rebound(norm(incoming), wall, incoming.speed, incoming.spin);
    return [{ side, speed: result.immediateSpeed - outgoing.speed, spin: result.immediateSpin - outgoing.spin }];
  });
}

export function rebounds(trace: TraceResult, ref: Reference) {
  const predicted = trace.points.slice(1, -1).flatMap((point, i) => {
    const side = rail(point);
    return side ? [{ side, direction: norm(sub(trace.points[i + 2], point)) }] : [];
  });
  const sequence = predicted.map(p => p.side).join('');
  const actual = ref.contacts.map(p => rail(p) || 'J').join('');
  const angles = [];
  const chords = [];
  for (let i = 0; i < predicted.length && predicted[i].side === actual[i]; i++) {
    const contact = ref.contacts[i];
    angles.push(angleDelta(predicted[i].direction, contact.outgoing));
    // The solver draws the short slide and the ensuing roll as a single ray.
    if (!ref.pots.cue && !ref.disturbed) {
      const next = ref.contacts[i + 1] ?? ref.end;
      chords.push(angleDelta(predicted[i].direction, sub(next, contact)));
    }
  }
  return { sequence, actual, angles, chords };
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
