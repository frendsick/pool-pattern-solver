import { aimStroke, cueClearance } from './clearance';
import { decaySpin } from './cushion';
import { cross, dot, rotate, type Vec } from './geometry';
import {
  contactRoll, cuePathClear, hitDistance, minimumStrokeHit, minCueTravel, minStrokeTravel,
  shotAtNormal, traceShot, type ShotGeometry, type ShotType, type Sidespin,
} from './shots';
import { rollingSpeed, spinApproach, strokeForContact } from './stroke';

/**
 * Object-ball deflection from the line of centers, positive counterclockwise.
 * Speed and signed sidespin Rω are in m/s at impact. Roll is Rω/v.
 * Alciatore, TP A.14, equations 15-17 and the fit to Marlow's friction data.
 * https://drdavepoolinfo.com/technical_proofs/new/TP_A-14.pdf#page=5
 */
export function throwAngle(g: ShotGeometry, speed: number, roll: number, spin: number): number {
  const normal = speed * dot(g.normal, g.cueDir);
  // A right tip offset moves the front of the cue ball to the left.
  const across = speed * cross(g.normal, g.cueDir) + spin;
  if (!across) return 0;
  const slip = Math.sqrt(across ** 2 + (roll * normal) ** 2);
  const friction = 0.009951 + 0.108 * Math.exp(-1.088 * slip);
  // Friction cannot reverse slip. Two equal solid spheres gear after
  // transferring one seventh of the initial relative surface speed.
  return Math.atan(across * Math.min(friction / slip, 1 / (7 * normal)));
}

function plannedThrow(g: ShotGeometry, type: ShotType, sidespin: Sidespin, hit: number) {
  const roll = contactRoll(type);
  let side = 0;
  if (sidespin) {
    const { spin, loss } = spinApproach(g.dCueGhost, hit, roll, sidespin);
    side = decaySpin(spin, loss, 0);
  }
  return throwAngle(g, rollingSpeed(hit), roll, side);
}

function adjustAim(g: ShotGeometry, angle: number) {
  return shotAtNormal(g.cue, g.ball, g.pocket, g.aim, rotate(g.aim, -angle));
}

// A scan needs a common landing locus. Estimate throw once per action and
// spin at the softest playable pace. Re-solve at each chosen Route's power.
export function exitGeometry(g: ShotGeometry, type: ShotType, sidespin: Sidespin, obstacles: Vec[]) {
  // Sidespin moves the shaft. Check its compensated line at each power.
  const minHeight = sidespin ? undefined : cueClearance(g, obstacles)?.minHeight;
  const hit = minimumStrokeHit(g, type, sidespin, minHeight);
  if (!Number.isFinite(hit)) return null;
  const adjusted = adjustAim(g, plannedThrow(g, type, sidespin, hit));
  return adjusted && cuePathClear(g.cue, adjusted.ghost, obstacles) ? adjusted : null;
}

/**
 * The new ghost changes the cut, the required speed and sometimes the rails.
 * Solve for zero remaining pot error with a secant step. A discontinuity at
 * a cushion can leave no usable solution.
 */
function compensate<T extends { hit: number }>(
  base: ShotGeometry, type: ShotType, sidespin: Sidespin, strike: (g: ShotGeometry) => T | null,
) {
  let g = base;
  let angle = 0;
  let previousAngle = 0;
  let previousError = 0;
  for (let i = 0; i < 8; i++) {
    const result = strike(g);
    if (!result) return null;
    const error = plannedThrow(g, type, sidespin, result.hit) - angle;
    // At minimum pace even a small direction error can leave the ball
    // short of the shelf. Converge within its distance tolerance.
    if (Math.abs(error) < 1e-11) return { g, result };
    const delta = i && previousError !== error
      ? error * (angle - previousAngle) / (previousError - error) : error;
    previousAngle = angle;
    previousError = error;
    angle += delta;
    const adjusted = adjustAim(base, angle);
    if (!adjusted) return null;
    g = adjusted;
  }
  return null;
}

export interface PotStroke {
  type: ShotType;
  sidespin: Sidespin;
  /** Impact energy in equivalent rolling inches. */
  hit: number;
}

/** Keep the same action across the window. A longer approach can require
 * more pace to retain the selected spin, which also changes the throw. */
export function potGeometry(base: ShotGeometry, stroke: PotStroke, hitMax: number, obstacles: Vec[] = []) {
  const { type, sidespin } = stroke;
  const pot = compensate(base, type, sidespin, g => {
    const minHeight = sidespin ? undefined : cueClearance(g, obstacles)?.minHeight;
    const hit = Math.max(stroke.hit, minimumStrokeHit(g, type, sidespin, minHeight));
    return Number.isFinite(hit) ? { hit } : null;
  });
  if (!pot) return null;
  const { g, result: { hit } } = pot;
  const launch = strokeForContact(g.dCueGhost, hit, contactRoll(type), sidespin, hitMax);
  if (!launch) return null;
  const delivery = aimStroke(launch, g, obstacles, sidespin, hitMax);
  return delivery ? { g, hit, delivery } : null;
}

/** Trace each trial from the corrected contact, including cushion losses. */
export function tracePot(
  base: ShotGeometry, type: ShotType, sidespin: Sidespin, obstacles: Vec[],
  target: number, finish = false,
) {
  const pot = compensate(base, type, sidespin, g => {
    let travel = finish ? Math.max(target, minCueTravel(g, type)) : target;
    let trace = traceShot(g, type, travel, obstacles, { sidespin });
    if (finish) {
      // Rail losses can already supply the required impact speed. Otherwise
      // try the firmer stroke needed to retain this spin over the approach.
      const minimum = minStrokeTravel(g, type, cueClearance(g, obstacles)?.minHeight);
      if (!Number.isFinite(minimum)) return null;
      if (travel < minimum && trace.powerTravel < minimum) {
        travel = minimum;
        trace = traceShot(g, type, travel, obstacles, { sidespin });
      }
    }
    const powerTravel = trace.outcome === 'scratch' ? Math.max(trace.powerTravel, travel) : trace.powerTravel;
    // A stop can need more energy to clear the rail without changing
    // cue travel. Check the pocket at the speed the player can deliver.
    const hit = type === 'stop'
      ? minimumStrokeHit(g, type, sidespin, cueClearance(g, obstacles)?.minHeight)
      : hitDistance(g, type, powerTravel);
    if (!Number.isFinite(hit)) return null;
    return { trace, travel, powerTravel, hit };
  });
  if (!pot || !cuePathClear(base.cue, pot.g.ghost, obstacles)) return null;
  return { g: pot.g, ...pot.result };
}
