// Each Skill Profile supplies the same probabilities to Route search, Position
// Windows and stroke evaluation (ADR-0002). See docs/skill-profiles.md.

import { aimStroke, cueClearance, cueElevation, elevationLoad, launchLimit, needsAimCheck } from './clearance';
import { Vec, add, scale, dist, distPointSegment } from './geometry';
import { maximumContactHit, minimumContactHit, strokeForContact } from './stroke';
import { BALL_R, Pocket, MIN_X, MIN_Y, MAX_X, MAX_Y } from './table';
import { pocketAngles } from './pocket';
import {
  ShotGeometry,
  ShotType,
  Sidespin,
  MODERATE_SIDESPIN,
  MOVING_SHOTS,
  signedRollShare,
  contactRoll,
  shotPower,
  pocketPace,
  caromCurve,
  tracePathAtPower,
  tracePath,
  caromSpin,
  type CaromLocus,
} from './shots';

export interface SkillProfile {
  /** Std dev of the cue aim direction error, radians. */
  aimSigma: number;
  /**
   * Residual object-ball direction noise after throw compensation, in
   * radians. Unlike aim error it is not amplified by cue
   * travel — but the pocket's angular window shrinks with ball-to-pocket
   * distance while this noise stays, so long pots are punished even with the
   * cue ball parked close behind: closer pockets need much less accuracy.
   */
  throwSigma: number;
  /** Hard cap on makeable cut angle, radians. */
  maxCut: number;
  /** Cuts beyond this (~a quarter-ball hit) need the cue ball close. */
  comfortCut: number;
  /**
   * Cuts get gradually harder past this angle (~30°): the aim-error
   * amplification of the model alone is too forgiving for half-ball-plus
   * cuts. Below it pots are at full ease; above, the effective aim noise
   * grows by cutGrowth per radian of extra cut.
   */
  cutSweetMax: number;
  cutGrowth: number;
  /** Max cue-to-ball distance for cuts beyond comfortCut, inches. */
  thinCutMaxDist: number;
  /** Relative standard deviation of cue-ball launch speed. */
  launchSpeedSigma: Record<ShotType, number>;
  /** Standard deviations of vertical and horizontal tip placement, in ball radii. */
  tipHeightSigma: number;
  tipSideSigma: number;
  /** Relative speed (travel distance) error per shot type. */
  speedSigma: Record<ShotType, number>;
  /**
   * Floor on landing-distance error, inches. Even a short positional touch
   * is not surgical — landing in a small window is never guaranteed — which
   * is what makes a longer natural route into a BIG window the better play,
   * and the stop shot (which truly stays put) the easiest of all.
   */
  speedSigmaFloor: Record<ShotType, number>;
  /** Departure direction error per shot type, radians. */
  dirSigma: Record<ShotType, number>;
  /** Extra departure-direction error per cushion contact, radians. */
  railDirSigma: number;
  /**
   * Draw needs more power the longer the shot: extra error multiplier per
   * thinCutMaxDist (~1 m) of cue-to-ball distance beyond the first.
   */
  drawDistFactor: number;
  /**
   * A draw SHORTER than thinCutMaxDist is proportionally easier to execute
   * cleanly (keeping backspin over half a meter is routine), so its
   * reliability exponent shrinks with distance down to this floor. This is
   * the aggression headroom of an easy, quite-short shot: maximum draw to get
   * closer to the next ball is then barely costlier than a touch of low.
   * Only the clean-action reliability eases — the landing spread keeps its
   * draw-sized sigmas, so draw stays the toughest type to land precisely.
   */
  drawShortEase: number;
  /**
   * Killing the cue ball dead gets harder with distance: the backspin decays
   * on the way, so the speed/spin budget must zero out exactly at contact —
   * a small imperfection leaves the cue ball drifting off the spot. Extra
   * landing-sigma inches per inch of cue-to-ball distance for the stop shot
   * (a 10″ stop is still surgical; a 40″ one is not).
   */
  stopDrift: number;
  /**
   * Distance error damping per cushion. Cushions act as brakes (distance is
   * quadratic in speed, so the roll remaining after a cushion compresses any
   * speed error), which is WHY pros drive the cue ball into a rail behind
   * the position window: the rebound folds the landing spread back along the
   * shooting line — a shot wherever the ball stops, even accidentally
   * straight — instead of arriving in the window only at the end of travel.
   */
  railBrake: number;
  /** Extra distance noise per cushion, inches. */
  railNoise: number;
  /** Cut below which multi-rail follow off an inherited leave is rigid. */
  straightFollowMultiRailCut: number;
  /** Reliability for each extra rail on that near-straight follow route. */
  straightFollowMultiRailReliability: number;
  /**
   * Comfort scale for the cue-ball travel a shot FORCES (pocket pace at the
   * cut angle): a cut that makes the cue ball run t inches whether you like
   * it or not feels exp(-t/scale) as safe as a stoppable one. Travel you
   * CHOOSE along a natural line is not penalized — the window is long along
   * the shot line. Shapes Position Zones.
   */
  positionTravelScale: number;
  /**
   * Probability of executing the shot type's cue-ball action cleanly.
   * For draw, routeReliability also accounts for distance to contact.
   */
  typeReliability: Record<ShotType, number>;
  /** Chance of a clean bridge with a ball immediately behind the cue ball. */
  overBallReliability: number;
  /** Chance of clean delivery at the maximum cue elevation. */
  elevatedReliability: number;
  /** Clean execution reliability for moderate spin at the reference distance. */
  sidespinReliability: number;
  /** Cue travel before contact, in inches, where the full sidespin cost applies. */
  sidespinReferenceDistance: number;
  /** Extra rebound-direction error per cushion for moderate sidespin. */
  sidespinRailDirSigma: number;
  /**
   * Draw (and, half as much, a touch of low) needs the cue ball to have room
   * for the backspin to act before the first cushion: a tangent line that
   * runs into a rail within this many inches compromises the action — the
   * idealized instant-bend path stops being trustworthy.
   */
  drawRailRoom: number;
  /**
   * With ball in hand the player spots the cue ball for an exact, rehearsed
   * shot, so the INTENDED carom path is far more predictable than from an
   * arbitrary leave (no inherited angle to read off the table). Multiplier
   * (<1) on the non-cushion part of the departure-direction error for routes
   * played from hand; cushion rebound noise stays — that is the table's.
   */
  handDirEase: number;
  /**
   * Hit-power comfort and ceiling, in equivalent roll-out inches of the hit
   * (hitDistance in shots.ts). Up to hitComfort powerFactor stays at 1. A
   * route's value decays to zero at hitMax — past that the shot needs to be
   * hit so hard the pot stops being realistic. This is what forbids long
   * sideways stun/draw routes off a near-straight shot while allowing
   * straight-ish follow to be powered through top spin.
   */
  hitComfort: number;
  hitMax: number;
}

const deg = (d: number) => (d * Math.PI) / 180;

export const INTERMEDIATE: SkillProfile = {
  aimSigma: 0.003,
  throwSigma: 0.02,
  maxCut: deg(60),
  comfortCut: deg(48),
  cutSweetMax: deg(30),
  cutGrowth: 1.6, // x1.5 effective aim noise at 48 deg, x1.84 at 60 deg
  thinCutMaxDist: 39.4, // 1 m
  // Initial estimates for the intermediate player, pending measured stroke data.
  launchSpeedSigma: { stop: 0.02, follow: 0.035, runThrough: 0.025, lowTouch: 0.028, stun: 0.025, draw: 0.035 },
  tipHeightSigma: 0.018,
  tipSideSigma: 0.025,
  speedSigma: { stop: 0.04, follow: 0.1, runThrough: 0.13, lowTouch: 0.11, stun: 0.13, draw: 0.18 },
  speedSigmaFloor: { stop: 1, follow: 3, runThrough: 3.5, lowTouch: 3.5, stun: 3.5, draw: 4 },
  dirSigma: {
    stop: deg(0.8),
    follow: deg(1.2),
    runThrough: deg(1.6),
    lowTouch: deg(1.4),
    stun: deg(1.6),
    draw: deg(2.2),
  },
  railDirSigma: deg(0.9),
  drawDistFactor: 0.9,
  drawShortEase: 0.5, // 0.85^0.5 ~ 0.92 reliability for a very short draw
  stopDrift: 0.06, // ~3.5" landing sigma on a 40" stop, ~1.6" at 10"
  railBrake: 0.65,
  railNoise: 0.6,
  straightFollowMultiRailCut: deg(8),
  straightFollowMultiRailReliability: 0.75,
  positionTravelScale: 45,
  typeReliability: { stop: 0.99, follow: 0.98, runThrough: 0.93, lowTouch: 0.96, stun: 0.93, draw: 0.85 },
  overBallReliability: 0.2,
  elevatedReliability: 0.55,
  sidespinReliability: 0.85,
  sidespinReferenceDistance: 40,
  sidespinRailDirSigma: deg(1.4),
  drawRailRoom: 10,
  handDirEase: 0.5,
  // Physical roll-out energy at µ_roll = 0.01: about 2 m/s comfort and
  // 3.2 m/s ceiling, where an intermediate player's power shot starts.
  // https://drdavepoolinfo.com/faq/speed/typical/
  hitComfort: 800,
  hitMax: 2000,
};

// Relative errors from the 9-ball drills in Pan et al., Tables 2 and 3.
// These ratios estimate player variation. Keep the table response and the
// residual uncertainty in that response the same for every player.
function calibratedProfile(alignment: number, speed: number, angle: number, draw: number): SkillProfile {
  const base = INTERMEDIATE;
  function scaleErrors(errors: Record<ShotType, number>, factor: number) {
    const scaled = { ...errors, stop: errors.stop * factor };
    for (const type of MOVING_SHOTS) scaled[type] *= factor;
    return scaled;
  }
  return {
    ...base,
    aimSigma: base.aimSigma * alignment,
    throwSigma: base.throwSigma * alignment,
    launchSpeedSigma: scaleErrors(base.launchSpeedSigma, speed),
    tipHeightSigma: base.tipHeightSigma * speed,
    tipSideSigma: base.tipSideSigma * angle,
    speedSigma: scaleErrors(base.speedSigma, speed),
    speedSigmaFloor: scaleErrors(base.speedSigmaFloor, speed),
    stopDrift: base.stopDrift * speed,
    dirSigma: scaleErrors(base.dirSigma, alignment),
    // Scale the chance of failing to deliver the intended action.
    typeReliability: { ...base.typeReliability, draw: 1 - (1 - base.typeReliability.draw) * draw },
    sidespinReliability: 1 - (1 - base.sidespinReliability) * angle,
  };
}

export const ADVANCED = calibratedProfile(4.7 / 6.6, 37.6 / 52, 6.9 / 10.5, 26.5 / 64.9);
export const PROFESSIONAL = calibratedProfile(3.1 / 6.6, 33.5 / 52, 4.2 / 10.5, 26.4 / 64.9);

export const SKILL_PROFILES = {
  intermediate: INTERMEDIATE,
  advanced: ADVANCED,
  professional: PROFESSIONAL,
};
export type SkillLevel = keyof typeof SKILL_PROFILES;

/**
 * Multiplier on a route's probability from the hit power it demands
 * (hitDist = equivalent roll-out of the hit, see hitDistance in shots.ts):
 * 1 inside the comfortable range, decaying to 0 at hitMax. The decay is
 * quadratic — slow at first, steep near the ceiling — so a routine power
 * follow around the table keeps most of its value (going longer for a bigger
 * window is often the BETTER play), while monster sideways routes from
 * near-straight hits still die.
 */
export function powerFactor(hitDist: number, skill: SkillProfile): number {
  if (hitDist <= skill.hitComfort) return 1;
  if (hitDist >= skill.hitMax) return 0;
  const t = (hitDist - skill.hitComfort) / (skill.hitMax - skill.hitComfort);
  return 1 - t * t;
}

function erf(x: number): number {
  // Abramowitz & Stegun 7.1.26, max error ~1.5e-7.
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const y =
    1 -
    (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t +
      0.254829592) *
      t *
      Math.exp(-ax * ax);
  return sign * y;
}

/**
 * Probability of potting the shot described by `g` into `pocket`.
 *
 * Model: the shooter's aim direction error is N(0, aimSigma^2). The error is
 * amplified by cue-ball travel (dCueGhost) and by cut thinness (1/cos cut)
 * into an object-ball direction error. The two sides of the available
 * opening can have different angular margins as seen from the ball.
 */
export function potProbability(
  g: ShotGeometry, pocket: Pocket, skill: SkillProfile,
  objectRollout = pocketPace(g),
): number {
  return potAtPace(g, pocket, skill)(objectRollout);
}

/** Aim noise before the contact geometry amplifies the error. */
export function aimError(g: ShotGeometry, skill: SkillProfile) {
  const cutEase = 1 + skill.cutGrowth * Math.max(0, g.cut - skill.cutSweetMax);
  return skill.aimSigma * cutEase;
}

/** Angular margin of the intended pocket at a given object-ball roll-out. */
export function pocketMargin(g: ShotGeometry, pocket: Pocket, skill: SkillProfile) {
  if (g.cut >= skill.maxCut) return null;
  if (g.cut >= skill.comfortCut && g.dCueGhost > skill.thinCutMaxDist) return null;
  return (rollout: number) => pocketAngles(pocket, g.aim, g.dBallPocket, rollout);
}

/** Probability of reaching the mouth after independent object-ball direction noise. */
export function potWithThrow(left: number, right: number, error: number, throwSigma: number) {
  if (!throwSigma) return error <= left && error >= -right ? 1 : 0;
  const scale = throwSigma * Math.SQRT2;
  return (erf((left - error) / scale) + erf((right + error) / scale)) / 2;
}

// Reuse the aim distribution and pocket geometry across the speeds of one shot.
function potAtPace(g: ShotGeometry, pocket: Pocket, skill: SkillProfile) {
  const margin = pocketMargin(g, pocket, skill);
  if (!margin) return () => 0;
  const amplification = Math.max(g.dCueGhost, 2 * BALL_R) / (2 * BALL_R * Math.cos(g.cut));
  const obSigma = Math.hypot(aimError(g, skill) * amplification, skill.throwSigma);
  return (rollout: number) => {
    const gap = margin(rollout);
    return gap ? potWithThrow(gap.left, gap.right, 0, obSigma) : 0;
  };
}

/**
 * Std dev of the cue ball's TABLE-FRAME departure direction induced by the
 * contact error, radians. With aim error e the impact line rotates by
 * eta = A*e (A = the cue-travel amplification), the cut changes by e - eta,
 * and the departure angle off the impact line changes by a'(cut) per unit of
 * cut, where a(c) = atan(tan c / k) and k is the signed roll share. Total:
 *
 *   d(psi) = a'(c) * e + (1 - a'(c)) * eta
 *
 * For a rolling follow a'(c) = 1 exactly at c = atan(sqrt(2/7)) ~ 28 deg —
 * the NATURAL ANGLE: the amplified term vanishes and the carom direction
 * error collapses to the bare aim error. That is the 30-degree-rule plateau,
 * and why the 15-30 deg window is the sweet spot for moving the cue ball.
 * Stun (a' = 0) carries the full amplified error; draw (a' < 0) more than
 * that; a near-straight follow (a' = 3.5) is twitchy in the other direction.
 *
 * Errors large enough to miss the pot don't count (those branches score 0
 * through the pot anyway), so the underlying error is capped at what the
 * pocket window admits.
 */
export function caromDirSigma(
  g: ShotGeometry,
  type: ShotType,
  pocket: Pocket,
  skill: SkillProfile,
): number {
  const k = signedRollShare(type);
  if (type === 'stop') return 0;
  const u = Math.tan(g.cut);
  // a'(c) = d/dc atan(tan c / k) = k (1+u^2) / (k^2 + u^2); stun: a' = 0.
  const aPrime = k === 0 ? 0 : (k * (1 + u * u)) / (k * k + u * u);
  const A = Math.max(g.dCueGhost, 2 * BALL_R) / (2 * BALL_R * Math.cos(g.cut));
  // Pot-conditional cap: an impact-line error beyond the pocket's angular
  // window is a miss, not a position error. Truncated-normal std ~ w/sqrt(3).
  const gap = pocketAngles(pocket, g.aim, g.dBallPocket, pocketPace(g));
  const allowed = gap ? (gap.left + gap.right) / 2 : 0;
  const etaRaw = A * skill.aimSigma;
  const eps = skill.aimSigma * Math.min(1, allowed / Math.sqrt(3) / Math.max(etaRaw, 1e-9));
  return Math.abs(aPrime + (1 - aPrime) * A) * eps;
}

/**
 * Reliability of the backspin action when the departure line meets a cushion
 * early: draw needs room for the spin to take before the rail, where the
 * model approximates the cushion's effect on spin. 1 for other types
 * and for routes that never reach a rail.
 */
export function drawRailFactor(
  type: ShotType,
  firstRailDist: number | null,
  skill: SkillProfile,
): number {
  if (firstRailDist === null) return 1;
  if (type !== 'draw' && type !== 'lowTouch') return 1;
  const t = Math.min(1, firstRailDist / skill.drawRailRoom);
  return type === 'draw' ? 0.65 + 0.35 * t : 0.85 + 0.15 * t;
}

/**
 * Execution reliability of a position route: the shot type's clean-action
 * probability, compounded by distance for draw (a long draw needs a much
 * harder stroke to keep its backspin) — and EASED below ~1 m, where keeping
 * the backspin is routine (drawShortEase): on an easy short shot, maximum
 * draw for a closer landing is a realistic, aggressive play.
 */
export function routeReliability(
  type: ShotType,
  shotDist: number,
  skill: SkillProfile,
): number {
  let f = shotDistFactor(type, shotDist, skill);
  if (type === 'draw' && shotDist < skill.thinCutMaxDist) {
    f = Math.max(skill.drawShortEase, shotDist / skill.thinCutMaxDist);
  }
  return Math.pow(skill.typeReliability[type], f);
}

export function elevationReliability(elevation: number, skill: SkillProfile) {
  if (!Number.isFinite(elevation)) return 0;
  return 1 - (1 - skill.elevatedReliability) * elevationLoad(elevation);
}

function sidespinScale(sidespin: Sidespin): number {
  return Math.abs(sidespin) / MODERATE_SIDESPIN;
}

export function sidespinReliability(sidespin: Sidespin, shotDist: number, skill: SkillProfile): number {
  if (sidespin === 0) return 1;
  // Ease the stroke on short approaches. Keep the existing long-shot cost
  // until measured execution data supports extrapolating beyond it.
  const distance = Math.min(1, shotDist / skill.sidespinReferenceDistance);
  return Math.pow(skill.sidespinReliability, sidespinScale(sidespin) * distance);
}

/**
 * Execution cost for rigid multi-rail follow routes from near-straight cuts:
 * with little cut angle, the cue ball mostly owns one narrow aim-line path,
 * so asking it to run multiple cushions is much more sensitive than a normal
 * one-rail follow or a fuller natural-angle route.
 */
export function railRouteFactor(
  type: ShotType,
  cut: number,
  rails: number,
  skill: SkillProfile,
): number {
  if (type !== 'follow' || rails <= 1 || cut >= skill.straightFollowMultiRailCut) {
    return 1;
  }
  return skill.straightFollowMultiRailReliability ** (rails - 1);
}

/**
 * Route ease at a chosen travel: the type's execution reliability, the
 * hit-power price the travel demands at this cut, and draw rail-room (see
 * CONTEXT.md: Route). This is the factor that prices a position route's
 * P(reach the next zone) on the effective scale (zone value x ease), and it is
 * 0 below the pocket-pace energy minimum. Cushion losses can shorten the
 * geometric travel at that energy. Use the rail count and distance to
 * first contact from the same trace that supplied the input energy.
 */
export function routeEase(
  g: ShotGeometry,
  type: ShotType,
  sidespin: Sidespin,
  travel: number,
  rails: number,
  firstRailDist: number | null,
  skill: SkillProfile,
  powerTravel = travel,
  obstacles: Vec[] = [],
): number {
  const exit = exitEase(g, type, sidespin, skill, obstacles);
  const price = exit.price(powerTravel);
  return price ? price * exit.delivery(powerTravel) * railPrice(g, type, rails, firstRailDist, skill) : 0;
}

function railPrice(
  g: ShotGeometry, type: ShotType, rails: number, firstRail: number | null, skill: SkillProfile,
) {
  return rails === 0 ? 1 : drawRailFactor(type, firstRail, skill) * railRouteFactor(type, g.cut, rails, skill);
}

// Share the stroke limits and pot geometry across the speeds of one exit.
function exitEase(
  g: ShotGeometry, type: ShotType, sidespin: Sidespin, skill: SkillProfile, obstacles: Vec[],
) {
  // With spin, the corrected shaft can move into or away from a barrier.
  // Keep the scan bounds optimistic and test delivery at each candidate speed.
  const checkAim = sidespin !== 0 && needsAimCheck(g, obstacles, sidespin);
  const clearance = sidespin ? null : cueClearance(g, obstacles);
  const hitMax = launchLimit(clearance, skill.hitMax);
  const power = shotPower(g, type, clearance?.minHeight);
  const roll = contactRoll(type);
  const minHit = minimumContactHit(g.dCueGhost, roll, sidespin, clearance?.minHeight);
  const maxHit = maximumContactHit(g.dCueGhost, roll, sidespin, hitMax);
  const reliability = routeReliability(type, g.dCueGhost, skill) *
    sidespinReliability(sidespin, g.dCueGhost, skill);
  const pot = potAtPace(g, g.pocket, skill);
  const soft = pot(pocketPace(g));
  const price = (powerTravel: number) => {
    if (powerTravel + 1e-9 < power.minTravel || soft <= 0) return 0;
    const hit = power.hitDistance(powerTravel);
    if (hit + 1e-9 < minHit || hit > maxHit + 1e-9) return 0;
    // The limit for reaching roll is inclusive. Launch power is exclusive.
    if (hit >= maxHit - 1e-9 && !strokeForContact(g.dCueGhost, hit, roll, sidespin, hitMax)) return 0;
    return reliability * powerFactor(hit, skill) * (pot(power.objectRollout(hit)) / soft);
  };
  // A firmer stroke can use a higher tip and need less elevation. Keep
  // this term out of the decreasing upper bound used to stop the scan.
  const delivery = (powerTravel: number) => {
    if (!checkAim && !clearance) return 1;
    const stroke = strokeForContact(g.dCueGhost, power.hitDistance(powerTravel), roll, sidespin, hitMax);
    if (!stroke) return 0;
    if (!checkAim) return elevationReliability(cueElevation(clearance, stroke.height), skill);
    const aim = aimStroke(stroke, g, obstacles, sidespin, hitMax);
    return aim ? elevationReliability(aim.elevation, skill) : 0;
  };
  return { price, delivery, min: Math.max(power.minTravel, power.share * minHit), max: power.share * maxHit, power };
}

export interface ExitStep {
  travel: number;
  point: Vec;
  rails: number;
  dirAt: Vec;
  ease: number;
  blocked?: boolean;
}

// Every point on the slide lies within its arc length of the ghost.
// Beyond that radius a straight rolling trace can safely skip the slide.
export function exitLine(g: ShotGeometry, locus: CaromLocus, obstacles: Vec[], range: number) {
  const start = g.ghost;
  const line = tracePath(start, locus.dir, range * locus.eta, [], { maxRails: 0 });
  let clear = line.travelled / locus.eta;
  const railRoom = Math.min(start.x - MIN_X, MAX_X - start.x, start.y - MIN_Y, MAX_Y - start.y);
  let room = railRoom;
  for (const ball of obstacles) {
    const gap = dist(start, ball) - 2 * BALL_R;
    room = Math.min(room, gap);
    // The rolling leg joins the locus at the landing. Its maximum offset
    // from that ray is bounded by the slide length.
    if (distPointSegment(ball, start, line.end) <= 2 * BALL_R + clear * locus.arc) {
      clear = Math.min(clear, gap);
    }
  }
  const rail = line.travelled / locus.eta;
  return { clear, room, rail: locus.arc ? Math.min(rail, railRoom / locus.arc) : rail };
}

/**
 * Sample input energies. Until the first rail the landing locus is a ray.
 * Beyond it, each speed can take a different path, even with no initial spin.
 * A blocked speed splits the interval but does not end the scan.
 */
export function* walkExit(
  g: ShotGeometry, type: ShotType, sidespin: Sidespin, obstacles: Vec[], skill: SkillProfile,
  step: number, range: number, locus: CaromLocus, line: ReturnType<typeof exitLine>,
  controlFloor?: () => number,
): Generator<ExitStep> {
  const exit = exitEase(g, type, sidespin, skill, obstacles);
  const { price, max } = exit;
  const minimum = sidespin ? Math.max(exit.min, line.rail) : exit.min;
  let power = Math.max(1, Math.ceil(minimum / step)) * step;
  if (power > max) return;
  const dir = locus.rollingDir;
  while (power <= max) {
    // At higher speeds the rail-free price is an upper bound even if the
    // path avoids a collision or uses fewer cushions.
    const upper = price(power);
    if (upper <= (controlFloor ? controlFloor() : 0)) break;
    const arc = power * locus.arc;
    const fast = arc < line.room || arc === 0;
    if (power < line.clear && fast) {
      if (power > range) break;
      if (!sidespin) yield {
        travel: power, point: add(g.ghost, scale(locus.dir, power * locus.eta)), rails: 0,
        dirAt: locus.dir, ease: upper * exit.delivery(power),
      };
      power += step;
      continue;
    }
    const state = sidespin ? caromSpin(g, type, sidespin, exit.power.hitDistance(power)) : undefined;
    const start = fast ? add(g.ghost, scale(locus.slide, power)) : g.ghost;
    const extra = fast ? arc : 0;
    const tr = tracePathAtPower(start, dir, power - extra, obstacles, {
      spin: state?.spin, rollingStart: state?.rollingStart, sample: true,
      curve: fast ? undefined : caromCurve(g, type, power) ?? undefined,
    });
    if (tr.travelled + extra > range) break;
    if (tr.outcome !== 'ok' && tr.rails === 0 && !locus.arc) break;
    const blocked = tr.outcome !== 'ok' || (sidespin !== 0 && tr.rails === 0);
    // Route intervals need a break at each blocked power. Onward control
    // only needs playable exits. Neither case needs a delivery calculation
    // after a collision has already ruled out the shot.
    if (!blocked || !controlFloor) {
      const firstRail = tr.firstRail === null ? null : tr.firstRail + extra;
      yield {
        travel: tr.travelled + extra, point: tr.end, rails: tr.rails, dirAt: tr.dirAt,
        ease: blocked ? 0 : upper * exit.delivery(power) * railPrice(g, type, tr.rails, firstRail, skill), blocked,
      };
    }
    // Aim for one step of additional travel on the last leg.
    power += step / tr.retention;
  }
}

/**
 * Difficulty multiplier from cue-to-ball distance at the moment of the shot:
 * a full draw past ~1 m needs a much harder stroke to keep its backspin, so
 * both its speed and direction errors grow. Other types are unaffected.
 */
export function shotDistFactor(
  type: ShotType,
  shotDist: number,
  skill: SkillProfile,
): number {
  if (type !== 'draw' || shotDist <= skill.thinCutMaxDist) return 1;
  return 1 + skill.drawDistFactor * ((shotDist - skill.thinCutMaxDist) / skill.thinCutMaxDist);
}

/**
 * Effective distance-error sigma for a position route: relative error on the
 * intended travel, damped by each cushion (brake), plus per-cushion noise.
 * `shotDist` is the cue-to-object-ball distance of the shot itself.
 */
export function distanceSigma(
  type: ShotType,
  travel: number,
  rails: number,
  skill: SkillProfile,
  shotDist = 0,
): number {
  const base =
    (skill.speedSigma[type] * travel + skill.speedSigmaFloor[type]) *
      shotDistFactor(type, shotDist, skill) +
    (type === 'stop' ? skill.stopDrift * shotDist : 0);
  return base * Math.pow(skill.railBrake, rails) + rails * skill.railNoise;
}

export function directionSigma(
  type: ShotType,
  rails: number,
  skill: SkillProfile,
  shotDist = 0,
  /** Shot geometry + pocket: adds the carom-direction term (caromDirSigma). */
  carom?: { g: ShotGeometry; pocket: Pocket },
  /** Played from ball in hand: the spotted, rehearsed carom (handDirEase). */
  fromHand = false,
  sidespin: Sidespin = 0,
): number {
  const stroke = skill.dirSigma[type] * shotDistFactor(type, shotDist, skill);
  const base = carom
    ? Math.hypot(stroke, caromDirSigma(carom.g, type, carom.pocket, skill))
    : stroke;
  return (
    base * (fromHand ? skill.handDirEase : 1) +
    rails * (skill.railDirSigma + skill.sidespinRailDirSigma * sidespinScale(sidespin))
  );
}

/**
 * Deterministic Gauss-Hermite quadrature for E[f(X)] with X ~ N(0, 1):
 * sample at offset*sigma with the paired weight.
 */
export const DIST_NODES = [-2.857, -1.356, 0, 1.356, 2.857];
export const DIST_WEIGHTS = [0.0113, 0.2221, 0.5333, 0.2221, 0.0113];
export const DIR_NODES = [-1.732, 0, 1.732];
export const DIR_WEIGHTS = [0.1667, 0.6667, 0.1667];

export interface PerturbSample {
  dDist: number; // in sigmas (already scaled by node)
  dDir: number;
  weight: number;
}

export function perturbSamples(distSigma: number, dirSigma: number): PerturbSample[] {
  const out: PerturbSample[] = [];
  for (let i = 0; i < DIST_NODES.length; i++) {
    for (let j = 0; j < DIR_NODES.length; j++) {
      out.push({
        dDist: DIST_NODES[i] * distSigma,
        dDir: DIR_NODES[j] * dirSigma,
        weight: DIST_WEIGHTS[i] * DIR_WEIGHTS[j],
      });
    }
  }
  return out;
}

export type { Vec };
