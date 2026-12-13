// Analytic cue-ball model (ADR-0001/0003/0007). Shot Type sets the target
// roll at contact. Check the required stroke after tracing the Route.

import {
  Vec,
  add,
  sub,
  scale,
  dot,
  norm,
  len,
  dist,
  rotate,
  rayCircleHit,
  segmentClearsCircle,
} from './geometry';
import { aimStroke, cueClearance, USUAL_ELEVATION } from './clearance';
import { scratches } from './pocket';
import { decaySpin, rebound } from './cushion';
import { minimumContactHit, rollingEnergy, rollingSpeed, SLIDE_ROLL_RATIO, spinApproach, strokeForContact } from './stroke';
import { BALL_R, MIN_X, MAX_X, MIN_Y, MAX_Y, POCKETS, Pocket, onTable } from './table';

export { SLIDE_ROLL_RATIO };

export const MOVING_SHOTS = ['follow', 'stun', 'runThrough', 'lowTouch', 'draw'] as const;
export type ShotType = 'stop' | (typeof MOVING_SHOTS)[number];

export const MODERATE_SIDESPIN = 0.5;
export const SIDESPINS = [0, -0.25, 0.25, -0.5, 0.5, -0.625, 0.625] as const;
export type Sidespin = (typeof SIDESPINS)[number];

/** "Touch of low": fraction of full draw — a slight pull off the tangent. */
const LOW_TOUCH = 0.4;

export interface ShotGeometry {
  cue: Vec;
  ball: Vec;
  pocket: Pocket;
  /** Unit aim line: object ball -> pocket target. */
  aim: Vec;
  /** Line of centers at contact. Throw turns the object ball away from this line. */
  normal: Vec;
  /** Ghost-ball position: where the cue ball center sits at contact. */
  ghost: Vec;
  /** Unit cue ball travel direction: cue -> ghost. */
  cueDir: Vec;
  /** Cut angle in radians, [0, pi/2). */
  cut: number;
  /** Unit tangent: the perpendicular component of cueDir w.r.t. normal. */
  tangent: Vec;
  dCueGhost: number;
  dBallPocket: number;
  // A corrected contact usually serves only one action. Reuse its slide
  // curve across powers without allocating a map for each trial ghost.
  unit?: CaromUnit;
}

/** Supply the selected ghost to replay a shot after throw correction. */
export function shotGeometry(cue: Vec, ball: Vec, pocket: Pocket, ghost?: Vec): ShotGeometry | null {
  const aim = norm(sub(pocket.target, ball));
  const normal = ghost ? norm(sub(ball, ghost)) : aim;
  return shotAtNormal(cue, ball, pocket, aim, normal, ghost);
}

/** Re-aim the cue without moving the object ball or its target. */
export function shotAtNormal(
  cue: Vec, ball: Vec, pocket: Pocket, aim: Vec, normal: Vec, ghost = sub(ball, scale(normal, 2 * BALL_R)),
): ShotGeometry | null {
  const toGhost = sub(ghost, cue);
  const dCueGhost = Math.max(dist(cue, ghost), 1e-6);
  const cueDir = norm(toGhost);
  return impactGeometry(cue, ball, pocket, aim, normal, ghost, cueDir, dCueGhost);
}

/** Recompute the cut at the first contact along an imperfect aim line. */
export function shotWithAimError(
  g: ShotGeometry, cue: Vec, ball: Vec, error: number, obstacles: Vec[],
): ShotGeometry | null {
  if (error === 0) return cuePathClear(cue, g.ghost, obstacles) ? g : null;
  const cueDir = rotate(g.cueDir, error);
  const distance = rayCircleHit(cue, cueDir, ball, 2 * BALL_R, Infinity);
  if (distance === null) return null;
  const ghost = add(cue, scale(cueDir, distance));
  if (!cuePathClear(cue, ghost, obstacles)) return null;
  const normal = norm(sub(ball, ghost));
  return impactGeometry(cue, ball, g.pocket, g.aim, normal, ghost, cueDir, distance);
}

function impactGeometry(
  cue: Vec, ball: Vec, pocket: Pocket, aim: Vec, normal: Vec, ghost: Vec, cueDir: Vec, dCueGhost: number,
): ShotGeometry | null {
  if (!onTable(ghost)) return null;
  const cosCut = dot(cueDir, normal);
  if (cosCut <= 0.02) return null; // >~89 degrees: not a real shot
  const cut = Math.acos(Math.min(1, cosCut));
  const perp = sub(cueDir, scale(normal, cosCut));
  const tangent = norm(perp); // zero vector when dead straight
  return {
    cue,
    ball,
    pocket,
    aim,
    normal,
    ghost,
    cueDir,
    cut,
    tangent,
    dCueGhost,
    dBallPocket: dist(ball, pocket.target),
    unit: undefined,
  };
}

/** Only a square hit can transfer all translational motion to the object ball. */
export const isStraight = (g: ShotGeometry): boolean => g.cut < 1e-6;

/**
 * Cue-ball departure direction off the object ball, per shot type.
 * Derived from the rolling/sliding ball model with full follow/draw:
 *   stun:     v ~ sin(cut) * tangent
 *   follow:   v ~ sin(cut) * tangent + (2/7) cos(cut) * normal
 *   draw:     v ~ sin(cut) * tangent - (2/7) cos(cut) * normal
 *   lowTouch: a fraction of full draw, just off the tangent
 *   runThrough: a quarter of natural roll, just forward of the tangent
 * Returns null for a stun on a dead-straight shot (the cue ball stops:
 * that is the stop shot, handled as type 'stop').
 */
export function departureDir(g: ShotGeometry, type: ShotType): Vec | null {
  const s = Math.sin(g.cut);
  const c = Math.cos(g.cut);
  switch (type) {
    case 'stop':
      return null; // no travel by definition
    case 'stun': {
      if (isStraight(g)) return null;
      return norm(scale(g.tangent, s));
    }
    default:
      return norm(add(scale(g.tangent, s), scale(g.normal, signedRollShare(type) * c)));
  }
}

/**
 * Minimum cue-ball travel after contact for a position route: the object
 * ball must still reach the pocket with margin (POCKET_PACE), and speed maps
 * to distance quadratically under constant friction, so the cue ball keeps
 * at least the matching share — you cannot "hit it really slowly" and pot.
 */
export const POCKET_PACE = 1.25;

/**
 * SIGNED roll share: positive along the contact normal (follow), negative against
 * it (draw, touch of low), zero for stun. The sign matters for the carom
 * direction's sensitivity to contact error (caromDirSigma in skill.ts).
 */
export function signedRollShare(type: ShotType): number {
  switch (type) {
    case 'stop':
    case 'stun':
      return 0;
    case 'follow':
      return 2 / 7;
    case 'runThrough':
      return 1 / 11; // A quarter of natural roll at impact.
    case 'lowTouch':
      return -(2 / 7) * LOW_TOUCH;
    case 'draw':
      return -2 / 7;
  }
}

/** Target Rω/v at impact, shared with the slide parabola. */
export function contactRoll(type: ShotType): number {
  const r = signedRollShare(type);
  return type === 'follow' ? 1 : (5 * r) / (2 - 2 * r);
}

const CURVE_SEGS = 6;
/** Roll-out share of a ball launched without spin, including its initial slide.
 * https://drdavepoolinfo.com/technical_proofs/TP_4-1.pdf
 */
export const SLIDING_DISTANCE_SHARE = (25 + 24 * SLIDE_ROLL_RATIO) / 49;

export interface CaromCurve {
  /** Slide-phase polyline, offsets from the contact point (origin excluded). */
  offsets: Vec[];
  /** Arc length of the slide phase; the carom line follows for the rest. */
  arc: number;
}

interface CaromUnit {
  type: ShotType;
  slip: number;
  /** Unit-scale slide parabola (offsets from the ghost). */
  pts: Vec[];
  arc: number;
  /** Unit-scale rolling distance after the slide: p² / (2·SLIDE_ROLL_RATIO). */
  roll: number;
  /** Direction ghost -> landing — the same for every travel (see caromLocus). */
  locusDir: Vec;
  /** Straight-line landing distance per unit of path travel (≲ 1). */
  eta: number;
}

/**
 * The 30-degree-rule trajectory (pooltool 30_degree_rule example): off the
 * object ball the cue ball departs ALONG THE TANGENT LINE, then sliding
 * friction bends it on a parabola into the type's carom line (departureDir).
 * With impact spin k (fraction of natural roll: follow 1, stun 0, recovered
 * from signedRollShare for draw/lowTouch so the carom lines stay exactly the
 * calibrated ones), the slide phase in (tangent, normal) components is
 *   r(τ) = (2q/7)·[ s·(τ − τ²(1−k)/7)·t̂ + (τ²·k·c/7)·â ],  τ ∈ [0,1],
 *   q = |(1−k)·s, k·c|  (slip speed share),  s = sin cut, c = cos cut,
 * after which the ball rolls p·v straight along departureDir, p² the speed
 * share it kept. Before cushions, every term scales with v², so the shape
 * scales linearly with the free-cloth travel equivalent of the impact energy.
 */
function slideAtRoll(g: ShotGeometry, k: number) {
  const s = Math.sin(g.cut);
  const c = Math.cos(g.cut);
  const q = Math.hypot((1 - k) * s, k * c);
  const pts: Vec[] = [];
  let arc = 0;
  let prev: Vec = { x: 0, y: 0 };
  for (let i = 1; i <= CURVE_SEGS; i++) {
    const tau = i / CURVE_SEGS;
    const ct = ((2 * q) / 7) * s * (tau - (tau * tau * (1 - k)) / 7);
    const ca = ((2 * q) / 7) * ((tau * tau * k * c) / 7);
    const p = add(scale(g.tangent, ct), scale(g.normal, ca));
    arc += dist(prev, p);
    pts.push(p);
    prev = p;
  }
  const p2 = ((s * (5 + 2 * k)) / 7) ** 2 + ((2 * k * c) / 7) ** 2;
  const roll = p2 / (2 * SLIDE_ROLL_RATIO);
  return { pts, arc, roll, slip: q };
}

function caromUnit(g: ShotGeometry, type: ShotType): CaromUnit | null {
  // Stun slides straight down the tangent.
  if (type === 'stop' || type === 'stun') return null;
  if (g.unit?.type === type) return g.unit;
  const { pts, arc, roll, slip } = slideAtRoll(g, contactRoll(type));
  const dir = departureDir(g, type)!;
  const locus = add(pts[pts.length - 1], scale(dir, roll));
  const len = Math.hypot(locus.x, locus.y);
  const unit = { type, pts, arc, roll, slip, locusDir: scale(locus, 1 / len), eta: len / (arc + roll) };
  g.unit = unit;
  return unit;
}

/**
 * Slide curve at a given free-cloth travel equivalent, ready for tracePath.
 * traceShot includes cushion losses in this input. Null for straight paths.
 */
export function caromCurve(g: ShotGeometry, type: ShotType, powerTravel: number): CaromCurve | null {
  if (Math.sin(g.cut) < 0.03) return null;
  const u = caromUnit(g, type);
  if (!u || powerTravel <= 1e-6) return null;
  const L = powerTravel / (u.arc + u.roll);
  return { offsets: u.pts.map((p) => scale(p, L)), arc: u.arc * L };
}

export interface CaromLocus {
  dir: Vec;
  /** Straight-line distance covered per unit of path travel (≲ 1). */
  eta: number;
  /** Slide end and length per inch of free travel. */
  slide: Vec;
  arc: number;
  rollingDir: Vec;
}

/**
 * Before cushions, landings at all energies lie on one ray from the ghost.
 * After a cushion the slide length and rebound depend on power, so each
 * landing needs its own trace.
 */
export function caromLocus(g: ShotGeometry, type: ShotType): CaromLocus | null {
  const dir = departureDir(g, type);
  if (!dir) return null;
  const u = Math.sin(g.cut) < 0.03 ? null : caromUnit(g, type);
  if (!u) return { dir, eta: 1, slide: { x: 0, y: 0 }, arc: 0, rollingDir: dir };
  const total = u.arc + u.roll;
  return { dir: u.locusDir, eta: u.eta, slide: scale(u.pts[u.pts.length - 1], 1 / total),
    arc: u.arc / total, rollingDir: dir };
}

/** Post-contact path distance per inch of impact roll-out energy, without rails. */
function cueDistanceShare(g: ShotGeometry, type: ShotType): number {
  if (type === 'stop') return 0;
  const u = caromUnit(g, type);
  return u ? 2 * SLIDE_ROLL_RATIO * (u.arc + u.roll)
    : SLIDING_DISTANCE_SHARE * Math.sin(g.cut) ** 2;
}

export function minCueTravel(g: ShotGeometry, type: ShotType): number {
  return cueDistanceShare(g, type) * minimumHit(g);
}

/** Free-cloth travel at the softest achievable pot without sidespin. */
export function minStrokeTravel(g: ShotGeometry, type: ShotType, minHeight?: number): number {
  if (type === 'stop') return 0;
  return cueDistanceShare(g, type) * minimumStrokeHit(g, type, 0, minHeight);
}

export function minimumStrokeHit(g: ShotGeometry, type: ShotType, sidespin: Sidespin = 0, minHeight?: number): number {
  return Math.max(minimumHit(g), minimumContactHit(g.dCueGhost, contactRoll(type), sidespin, minHeight));
}

export function pocketPace(g: ShotGeometry): number {
  const approach = dot(g.aim, g.pocket.facing);
  return Math.max(g.dBallPocket * POCKET_PACE, g.dBallPocket + g.pocket.shelf / approach);
}

export function minimumHit(g: ShotGeometry): number {
  return pocketPace(g) / (SLIDING_DISTANCE_SHARE * Math.cos(g.cut) ** 2);
}

/** Convert cushion-adjusted cue travel to impact energy and object-ball roll-out. */
export function shotPower(g: ShotGeometry, type: ShotType, minHeight?: number) {
  // A stop can carry more energy without changing its landing.
  const minimum = type === 'stop' ? minimumStrokeHit(g, type, 0, minHeight) : minimumHit(g);
  const share = cueDistanceShare(g, type);
  const cos2 = Math.cos(g.cut) ** 2;
  return {
    share,
    minTravel: share ? share * minimum : 0,
    hitDistance: (travel: number) => type === 'stop' ? minimum
      : Math.max(minimum, travel / Math.max(share, 1e-12)),
    objectRollout: (hit: number) => hit * SLIDING_DISTANCE_SHARE * cos2,
  };
}

/** Verify the exact cushion-adjusted hit before a Route enters the Pattern. */
export function strokeForRoute(
  g: ShotGeometry, type: ShotType, sidespin: Sidespin, powerTravel: number, hitMax: number,
  obstacles: Vec[] = [],
) {
  if ((type === 'stop' && !isStraight(g)) || (type === 'stun' && isStraight(g))) return null;
  const minHeight = type === 'stop' ? cueClearance(g, obstacles)?.minHeight : undefined;
  const power = shotPower(g, type, minHeight);
  if (!Number.isFinite(powerTravel) || powerTravel + 1e-9 < power.minTravel) return null;
  const hit = power.hitDistance(powerTravel);
  const stroke = strokeForContact(g.dCueGhost, hit, contactRoll(type), sidespin, hitMax);
  if (!stroke) return null;
  const delivery = aimStroke(stroke, g, obstacles, sidespin, hitMax);
  if (!delivery) return null;
  if (delivery.elevation > USUAL_ELEVATION) stroke.elevation = delivery.elevation;
  if (sidespin) stroke.aimAdjustment = delivery.adjustment;
  return stroke;
}

/** Impact energy in equivalent rolling inches. cueTravel includes cushion losses. */
export function hitDistance(g: ShotGeometry, type: ShotType, cueTravel: number): number {
  return shotPower(g, type).hitDistance(cueTravel);
}

/** Unobstructed object-ball roll-out from the same impact energy as the cue route. */
export function objectTravel(g: ShotGeometry, type: ShotType, cueTravel: number): number {
  const power = shotPower(g, type);
  return power.objectRollout(power.hitDistance(cueTravel));
}

export interface TraceResult {
  /** Polyline of the cue ball center, starting at the origin point. */
  points: Vec[];
  end: Vec;
  rails: number;
  outcome: 'ok' | 'ball' | 'scratch' | 'rail-limit' | 'invalid';
  /** Total distance actually travelled. */
  travelled: number;
}

export interface TraceOptions {
  maxRails?: number;
  curve?: CaromCurve;
  /** Initial Rω/v for a rolling ball. Shot traces derive Rω from the stroke. */
  sidespin?: Sidespin;
}

interface PowerTrace extends TraceResult {
  powerTravel: number;
  curve?: CaromCurve;
  /** Product of cushion energy ratios, used to estimate the next power step. */
  retention: number;
  firstRail: number | null;
  dirAt: Vec;
}

/** Roll to rest from a known free-cloth energy. Spin is signed Rω in m/s. */
export function tracePathAtPower(
  start: Vec,
  dir0: Vec,
  powerTravel: number,
  obstacles: Vec[],
  options: { maxRails?: number; curve?: CaromCurve; spin?: number; rollingStart?: number; sample?: boolean; closedPockets?: boolean } = {},
): PowerTrace {
  const { maxRails = 4, curve } = options;
  let pos = start;
  let dir = options.sample ? dir0 : norm(dir0);
  let remaining = powerTravel;
  let travelled = 0;
  let rails = 0;
  let spin = options.spin ?? 0;
  let retention = 1;
  let firstRail: number | null = null;
  let rollingStart = options.rollingStart ?? powerTravel - (curve?.arc ?? 0);
  let vertex = 0;
  const points = options.sample ? [] : [start];
  const finish = (outcome: TraceResult['outcome']): PowerTrace => ({
    points, end: pos, rails, outcome, travelled, powerTravel, curve, retention, firstRail, dirAt: dir,
  });
  if (!onTable(start) || !Number.isFinite(powerTravel) || powerTravel < 0 ||
    !Number.isFinite(dir.x + dir.y + spin) || (powerTravel > 0 && dot(dir, dir) < 0.5)) {
    return finish('invalid');
  }

  while (remaining > 1e-6) {
    let segDir = dir;
    let segLen = Infinity;
    if (curve && rails === 0 && vertex < curve.offsets.length) {
      const to = sub(add(start, curve.offsets[vertex++]), pos);
      segLen = len(to);
      if (segLen < 1e-9) continue;
      segDir = scale(to, 1 / segLen);
    }

    // Distance to each cushion along segDir.
    let tWall = Infinity;
    let wall: 'x' | 'y' | null = null;
    if (segDir.x > 1e-9) {
      const t = (MAX_X - pos.x) / segDir.x;
      if (t < tWall) { tWall = t; wall = 'x'; }
    } else if (segDir.x < -1e-9) {
      const t = (MIN_X - pos.x) / segDir.x;
      if (t < tWall) { tWall = t; wall = 'x'; }
    }
    if (segDir.y > 1e-9) {
      const t = (MAX_Y - pos.y) / segDir.y;
      if (t < tWall) { tWall = t; wall = 'y'; }
    } else if (segDir.y < -1e-9) {
      const t = (MIN_Y - pos.y) / segDir.y;
      if (t < tWall) { tWall = t; wall = 'y'; }
    }

    const horizon = Math.min(remaining, tWall, segLen);

    // Obstacle balls: stop at first contact (center distance 2R).
    let tBall = Infinity;
    for (const ob of obstacles) {
      const t = rayCircleHit(pos, segDir, ob, 2 * BALL_R, horizon);
      if (t !== null && t < tBall) tBall = t;
    }

    // Keep the cushion as the trace endpoint. Project that contact through
    // the jaws to test whether the remaining energy carries the ball in.
    let tPocket = Infinity;
    if (tWall <= horizon && !options.closedPockets) {
      const contact = add(pos, scale(segDir, tWall));
      for (const p of POCKETS) {
        if (Math.abs(contact.x - p.center.x) > p.mouth ||
            Math.abs(contact.y - p.center.y) > p.mouth) continue;
        if (scratches(p, contact, segDir, remaining - tWall)) {
          tPocket = tWall;
          break;
        }
      }
    }

    const tStop = Math.min(horizon, tBall, tPocket);
    pos = add(pos, scale(segDir, tStop));
    if (!options.sample) points.push(pos);
    remaining -= tStop;
    travelled += tStop;
    if (tPocket <= tStop + 1e-9 && tPocket <= tBall) return finish('scratch');
    if (tBall <= tStop + 1e-9) return finish('ball');
    if (remaining <= 1e-6) break;

    if (tWall <= tStop + 1e-9 && wall !== null) {
      if (rails >= maxRails) return finish('rail-limit');
      if (rails === 0) firstRail = travelled;
      // At an early cushion use the local slide direction and the remaining
      // roll-out energy. A full sliding impact would need both horizontal
      // spin components if short approaches to a rail prove inaccurate.
      const speed = rollingSpeed(remaining);
      spin = decaySpin(spin, rollingSpeed(Math.max(remaining, rollingStart)), speed);
      const bounce = rebound(segDir, wall, speed, spin);
      const next = rollingEnergy(bounce.speed);
      retention *= next / remaining;
      remaining = next;
      rollingStart = rollingEnergy(bounce.rollingSpeed);
      dir = bounce.dir;
      spin = bounce.spin;
      rails++;
    }
  }
  return finish('ok');
}

interface ShotOptions {
  maxRails?: number;
  sidespin?: Sidespin;
  directionError?: number;
  closedPockets?: boolean;
}

// The object-ball impulse removes normal speed without consuming sidespin.
// The carom slide lasts 2/7 of the initial slip speed divided by slide friction.
function spinAfterSlide(spin: number, loss: number, slip: number, impact: number) {
  return decaySpin(spin, loss + 2 / 7 * slip * impact * SLIDE_ROLL_RATIO, 0);
}

/** Use the actual launch offset and time on the cloth before the first cushion. */
export function caromSpin(g: ShotGeometry, type: ShotType, sidespin: Sidespin, hit: number) {
  if (!sidespin || type === 'stop') return undefined;
  const roll = contactRoll(type);
  const { spin, loss } = spinApproach(g.dCueGhost, hit, roll, sidespin);
  // Stun and near-straight shots omit the slide polyline. Count the
  // slide time once, then start rolling decay at the actual transition.
  const unit = caromUnit(g, type);
  const slip = unit?.slip ?? Math.sin(g.cut);
  const rollingStart = hit * (unit ? 2 * SLIDE_ROLL_RATIO * unit.roll : (5 / 7 * Math.sin(g.cut)) ** 2);
  return { spin: spinAfterSlide(spin, loss, slip, rollingSpeed(hit)),
    rollingStart };
}

/** Trace a single observed impact. Its roll can fall between any two Shot Types. */
export function traceContact(
  g: ShotGeometry, contact: { speed: number; roll: number; loss: number }, spin: number, obstacles: Vec[],
) {
  const { speed, roll: k, loss } = contact;
  const { pts, arc, roll, slip } = slideAtRoll(g, k);
  const scaleBy = 2 * SLIDE_ROLL_RATIO * rollingEnergy(speed);
  const travel = (arc + roll) * scaleBy;
  const s = Math.sin(g.cut);
  const dir = travel <= 1e-6 ? g.normal :
    norm(add(scale(g.tangent, s * (5 + 2 * k)), scale(g.normal, 2 * k * Math.cos(g.cut))));
  const curve = s < 0.03 || !k || travel <= 1e-6 ? undefined :
    { offsets: pts.map(p => scale(p, scaleBy)), arc: arc * scaleBy };
  return tracePathAtPower(g.ghost, dir, travel, obstacles, {
    curve, spin: spinAfterSlide(spin, loss, slip, speed), rollingStart: roll * scaleBy, sample: true,
  });
}

export function traceShotAtPower(
  g: ShotGeometry, type: ShotType, powerTravel: number, obstacles: Vec[], options: ShotOptions = {},
): PowerTrace {
  const error = options.directionError ?? 0;
  const dir = departureDir(g, type) ?? g.normal;
  const base = caromCurve(g, type, powerTravel);
  const curve = base && error ? {
    offsets: base.offsets.map(p => rotate(p, error)), arc: base.arc,
  } : base ?? undefined;
  const state = options.sidespin ? caromSpin(g, type, options.sidespin, hitDistance(g, type, powerTravel)) : undefined;
  return tracePathAtPower(g.ghost, error ? rotate(dir, error) : dir, powerTravel, obstacles,
    { maxRails: options.maxRails, curve, spin: state?.spin, rollingStart: state?.rollingStart,
      closedPockets: options.closedPockets });
}

// Distance is the player's target. Each cushion changes the fraction of an
// extra inch of input energy that reaches the final leg. Retrace after each
// correction because the rebound angle and slide length can change as well.
function atTravel(travel: number, trace: (power: number) => PowerTrace): PowerTrace {
  let tr = trace(travel);
  let previous: PowerTrace | undefined;
  for (let i = 0; tr.outcome === 'ok'; i++) {
    const delta = travel - tr.travelled;
    if (Math.abs(delta) < 0.001) break;
    if (i === 10) return { ...tr, outcome: 'invalid' };
    // Spin can make travel more sensitive to power than the cushion
    // energy ratio suggests. Use the measured slope even when a step crosses a rail.
    let slope = tr.retention;
    if (previous) {
      const rate = (tr.travelled - previous.travelled) / (tr.powerTravel - previous.powerTravel);
      if (rate > 0) slope = rate;
    }
    previous = tr;
    tr = trace(tr.powerTravel + delta / slope);
  }
  return tr;
}

export function tracePath(
  start: Vec, dir: Vec, travel: number, obstacles: Vec[], options: TraceOptions = {},
): PowerTrace {
  return atTravel(travel, power => tracePathAtPower(start, dir, power, obstacles, {
    maxRails: options.maxRails, curve: options.curve, spin: (options.sidespin ?? 0) * rollingSpeed(power),
  }));
}

export function traceShot(
  g: ShotGeometry, type: ShotType, travel: number, obstacles: Vec[], options: ShotOptions = {},
): PowerTrace {
  const tr = atTravel(travel, power => traceShotAtPower(g, type, power, obstacles, options));
  if (tr.outcome !== 'ball' && tr.outcome !== 'scratch') return tr;
  // A trial can hit a ball or pocket which a different slide length clears.
  // Solve the distance with uninterrupted rails, then validate the real stroke.
  const open = atTravel(travel, power => traceShotAtPower(g, type, power, [],
    { ...options, closedPockets: true }));
  return open.outcome === 'ok' ? traceShotAtPower(g, type, open.powerTravel, obstacles, options) : tr;
}

/** True if the object ball has an unobstructed straight path to the pocket. */
export function ballPathToPocketClear(ball: Vec, pocket: Pocket, others: Vec[]): boolean {
  for (const o of others) {
    if (!segmentClearsCircle(ball, pocket.target, o, 2 * BALL_R)) return false;
  }
  return true;
}

/** True if the cue ball can reach the ghost position without hitting others. */
export function cuePathClear(cue: Vec, ghost: Vec, others: Vec[]): boolean {
  for (const o of others) {
    if (!segmentClearsCircle(cue, ghost, o, 2 * BALL_R)) return false;
  }
  return true;
}
