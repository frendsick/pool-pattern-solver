import { NOSE_RISE } from './cushion';
import { cross, dot, rotate, scale, sub, type Vec } from './geometry';
import type { ShotGeometry } from './shots';
import { BALL_R, TABLE_H, TABLE_W } from './table';
import { rollingEnergy, SLIDE_ROLL_RATIO, SPIN_GAIN, TIP_LIMIT, type Stroke } from './stroke';

// Estimates for an ordinary playing cue and bridge. Beyond this gap the
// player can bridge between the balls. Ignore the taper behind the hand.
const BRIDGE_GAP = 8;
const SHAFT_RADIUS = 0.25;
const BRIDGE_REACH = 2 * BALL_R + BRIDGE_GAP;
const BALL_CLEARANCE = BALL_R + SHAFT_RADIUS;
export const USUAL_ELEVATION = 3 * Math.PI / 180;
const MAX_ELEVATION = 28 * Math.PI / 180;
const MAX_RISE = Math.sin(MAX_ELEVATION);
// Limit the launch energy over a nearly touching ball to discourage hops.
const OVER_BALL_POWER = 0.18;
const SQUIRT = 2.5 * Math.PI / 180; // estimated radians at full side offset

interface Barrier {
  back: number;
  rise: number;
}

export interface CueClearance {
  barriers: Barrier[];
  minHeight: number;
  /** Fraction of the bridge obstructed by a ball, zero for a clear bridge. */
  bridge: number;
}

/** Skip per-speed checks if neither the shaft nor its first correction can meet a barrier. */
export function needsAimCheck(g: ShotGeometry, obstacles: Vec[], sidespin: number, aimError = 0) {
  // At usual elevation, swerve only reduces squirt. Allow for both the
  // tip offset and the largest turn at the far end of the bridge.
  const margin = Math.abs(sidespin) * (TIP_LIMIT * BALL_R + SQUIRT * BRIDGE_REACH) + aimError * BRIDGE_REACH;
  const end = sub(g.cue, scale(g.cueDir, BRIDGE_REACH));
  if (Math.min(end.x, TABLE_W - end.x, end.y, TABLE_H - end.y) < margin) return true;
  return nearBridgeBall(g, obstacles, margin);
}

// Check the extent of the swept shaft before pricing individual strokes.
function nearBridgeBall(g: ShotGeometry, obstacles: Vec[], margin: number) {
  for (const ball of obstacles) {
    const delta = sub(g.cue, ball);
    const back = dot(g.cueDir, delta);
    if (back < -margin || back > BRIDGE_REACH + margin) continue;
    if (Math.abs(cross(g.cueDir, delta)) < BALL_CLEARANCE + margin) return true;
  }
  return false;
}

/** A clear center axis can still put a sidespin stroke over a ball. */
export function mayBridgeOverBall(g: ShotGeometry, obstacles: Vec[], spin: number) {
  return nearBridgeBall(g, obstacles, spin * (TIP_LIMIT * BALL_R + SQUIRT * BRIDGE_REACH));
}

/** Measure the shaft behind the cue ball along the intended shot line. */
export function cueClearance(
  g: ShotGeometry, obstacles: Vec[], sidespin = 0, adjustment = 0,
): CueClearance | null {
  const { cueDir } = g;
  const dir = adjustment ? rotate(cueDir, adjustment) : cueDir;
  // Right spin moves the shaft to the player's right.
  const side = sidespin * TIP_LIMIT * BALL_R;
  const cue = side ? { x: g.cue.x + dir.y * side, y: g.cue.y - dir.x * side } : g.cue;
  const x = dir.x > 0 ? cue.x / dir.x : dir.x < 0 ? (cue.x - TABLE_W) / dir.x : Infinity;
  const y = dir.y > 0 ? cue.y / dir.y : dir.y < 0 ? (cue.y - TABLE_H) / dir.y : Infinity;
  const rail = Math.min(x, y);
  let barriers: Barrier[] | undefined;
  let minHeight = -TIP_LIMIT;
  let bridge = 0;
  if (rail < BRIDGE_REACH) {
    // Conservatively use the full nose rise at every angle.
    const rise = NOSE_RISE * BALL_R + SHAFT_RADIUS;
    barriers = [{ back: rail, rise }];
    minHeight = Math.max(minHeight, (rise - rail * MAX_RISE) / BALL_R);
  }

  for (const ball of obstacles) {
    const delta = sub(cue, ball);
    const back = dot(dir, delta);
    if (back <= 0 || back >= BRIDGE_REACH) continue;
    const lateral = cross(dir, delta);
    if (Math.abs(lateral) >= BALL_CLEARANCE) continue;
    // In the vertical plane through the shaft, its perpendicular distance
    // above the ball center is h*R + back*sin(elevation).
    const rise = Math.sqrt(BALL_CLEARANCE ** 2 - lateral ** 2);
    (barriers ??= []).push({ back, rise });
    minHeight = Math.max(minHeight, (rise - back * MAX_RISE) / BALL_R);
    const crowding = Math.min(1, (BRIDGE_REACH - back) / BRIDGE_GAP);
    bridge = Math.max(bridge, crowding * rise / BALL_CLEARANCE);
  }
  return barriers ? { barriers, minHeight, bridge } : null;
}

export function launchLimit(clearance: CueClearance | null, hitMax: number) {
  return clearance ? hitMax * (1 - (1 - OVER_BALL_POWER) * clearance.bridge) : hitMax;
}

export function cueElevation(clearance: CueClearance | null, height: number): number {
  if (!clearance) return USUAL_ELEVATION;
  if (height + 1e-12 < clearance.minHeight) return Infinity;
  let slope = 0;
  for (const { back, rise } of clearance.barriers) {
    slope = Math.max(slope, (rise - height * BALL_R) / back);
  }
  return Math.max(USUAL_ELEVATION, Math.asin(slope));
}

/** Relative difficulty above a comfortable elevation. */
export function elevationLoad(angle: number) {
  return ((angle - USUAL_ELEVATION) / (MAX_ELEVATION - USUAL_ELEVATION)) ** 2;
}

/**
 * First-order angular drift of the chord to contact. Positive is left.
 * Squirt acts at launch. Elevation tilts the sidespin axis, so cloth
 * friction bends the path back during the slide. Approximate forward speed
 * as constant during this short turn and use its mean angle to contact.
 */
export function approachDeflection(
  distance: number, speed: number, height: number, sidespin: number, elevation = USUAL_ELEVATION,
) {
  if (!sidespin) return 0;
  const lateral = SPIN_GAIN * TIP_LIMIT * sidespin * Math.sin(elevation);
  const slip = Math.sqrt((1 - SPIN_GAIN * height) ** 2 + lateral ** 2);
  const slide = 2 * SLIDE_ROLL_RATIO * rollingEnergy(speed) * slip / (1 + SPIN_GAIN);
  const fraction = distance < slide ? distance / (2 * slide) : 1 - slide / (2 * distance);
  return SQUIRT * sidespin - fraction * lateral / (1 + SPIN_GAIN);
}

/** Compensate for the intended stroke. Execution errors still move the contact. */
export function aimStroke(
  stroke: Stroke, g: ShotGeometry, obstacles: Vec[], sidespin: number, hitMax: number,
) {
  // Compensation rotates the shaft around the cue ball. Check that the
  // corrected line still clears the obstacles at the required elevation.
  // Test the compensated shaft first. A nearby ball can obstruct only
  // the uncorrected line, which the player will never use.
  let adjustment = -approachDeflection(g.dCueGhost, stroke.speed, stroke.height, sidespin);
  // A glancing obstruction can change the elevation for several iterations.
  for (let i = 0; i < 12; i++) {
    const clearance = cueClearance(g, obstacles, sidespin, adjustment);
    const elevation = cueElevation(clearance, stroke.height);
    if (!Number.isFinite(elevation)) return null;
    const aim = -approachDeflection(g.dCueGhost, stroke.speed, stroke.height, sidespin, elevation);
    if (Math.abs(aim - adjustment) < 1e-6) {
      const limit = launchLimit(clearance, hitMax);
      if (!(stroke.speed > 0 && rollingEnergy(stroke.speed) < limit)) return null;
      return { elevation, adjustment: aim, limit };
    }
    adjustment = aim;
  }
  // Reject unstable aim near the edge of a blocker.
  return null;
}
