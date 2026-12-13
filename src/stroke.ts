// Planar, level cue. Distances and equivalent rolling energies are in inches.
// The impulse of a level tip at height h/R gives Rω/v = 5h/(2R).
// https://drdavepoolinfo.com/technical_proofs/new/TP_A-12.pdf
const SLIDING_FRICTION = 0.2;
export const ROLLING_FRICTION = 0.01;
export const SLIDE_ROLL_RATIO = ROLLING_FRICTION / SLIDING_FRICTION;
const SPEED_SQUARED_PER_INCH = 2 * ROLLING_FRICTION * 9.81 * 0.0254;
export const TIP_LIMIT = 0.5; // radius fraction, shared between both tip axes
export const SPIN_GAIN = 2.5;

export interface Stroke {
  /** Cue-ball launch speed in m/s. */
  speed: number;
  /** Vertical tip offset in ball radii. Positive is above center. */
  height: number;
  /** Required cue elevation above horizontal in radians, if above the usual angle. */
  elevation?: number;
  /** Aim correction from the line to the ghost in radians. Positive is left. */
  aimAdjustment?: number;
}

export const rollingSpeed = (energy: number) => Math.sqrt(energy * SPEED_SQUARED_PER_INCH);
export const rollingEnergy = (speed: number) => speed ** 2 / SPEED_SQUARED_PER_INCH;

/** Spin relative to launch speed. Sidespin is normalized by the practical tip limit. */
export function launchSpin(height: number, sidespin: number) {
  return { roll: SPIN_GAIN * height, spin: SPIN_GAIN * TIP_LIMIT * sidespin };
}

const heightLimit = (sidespin: number) => TIP_LIMIT * Math.sqrt(1 - sidespin ** 2);

// Sliding friction changes Rω by 2.5 times the speed lost. At natural roll
// Rω equals the current speed. This gives the fraction of launch energy left.
const rollingShare = (height: number) => (SPIN_GAIN * (1 + height) / (SPIN_GAIN + 1)) ** 2;

// Express cloth time as rolling speed loss. Overspin accelerates the ball
// while it slides, but sidespin still decays during that time.
function approachLoss(speed: number, transition: number, impact: number) {
  return Math.abs(speed - transition) * SLIDE_ROLL_RATIO + (transition - impact);
}

/** Speed in m/s, vertical spin Rω/v and cloth time, or null if the cue cannot reach contact. */
export function contactAt({ speed, height }: Stroke, distance: number) {
  const launch = rollingEnergy(speed);
  if (!(speed > 0) || Math.abs(height) > TIP_LIMIT || distance < 0 ||
      !Number.isFinite(launch + height + distance)) return null;

  const rolling = launch * rollingShare(height);
  const slide = Math.abs(launch - rolling) * SLIDE_ROLL_RATIO;
  if (distance < slide) {
    // Overspin accelerates the ball until it rolls.
    const loss = Math.sign(launch - rolling) * distance / SLIDE_ROLL_RATIO;
    const v = rollingSpeed(launch - loss);
    const initial = launchSpin(height, 0).roll;
    return { speed: v, roll: (initial * speed + SPIN_GAIN * (speed - v)) / v,
      loss: approachLoss(speed, v, v) };
  }
  const remaining = rolling + slide - distance;
  // Ignore roundoff when the ball comes to rest exactly at contact.
  if (remaining <= 4 * Number.EPSILON * launch) return null;
  const impact = rollingSpeed(remaining);
  return { speed: impact, roll: 1, loss: approachLoss(speed, rollingSpeed(rolling), impact) };
}

/** Lowest impact energy that can retain the requested spin within the tip limit. */
export function minimumContactHit(
  distance: number, roll: number, sidespin: number, minHeight = -TIP_LIMIT,
): number {
  const limit = heightLimit(sidespin);
  if (roll === 1) return minHeight <= Math.min(1 / SPIN_GAIN, limit) ? 0 : Infinity;
  // At the lowest available tip position, v/u is the smallest impact to
  // launch speed ratio that can deliver this roll while still sliding.
  const ratio = (1 + Math.max(-limit, minHeight)) / (1 + roll / SPIN_GAIN);
  if (ratio >= 1) return Infinity;
  return distance / SLIDE_ROLL_RATIO * ratio ** 2 / (1 - ratio ** 2);
}

// Firm sidespin can force a lower tip. The ball must complete its initial
// slide by contact. Both distances scale with the launch energy.
function rollingApproach(sidespin: number) {
  // Prefer a rolling launch. Revisit overspin if the search needs to
  // reach higher impact speeds with a limited launch speed.
  const height = Math.min(1 / SPIN_GAIN, heightLimit(sidespin));
  const retained = rollingShare(height);
  const slide = (1 - retained) * SLIDE_ROLL_RATIO;
  return { height, slide, total: retained + slide };
}

/** Launch sidespin in m/s and the approach time expressed as rolling speed loss. */
export function spinApproach(distance: number, hit: number, roll: number, sidespin: number) {
  const approach = roll === 1 ? rollingApproach(sidespin) : null;
  const launch = approach ? (hit + distance) / approach.total : hit + distance / SLIDE_ROLL_RATIO;
  const speed = rollingSpeed(launch);
  const impact = rollingSpeed(hit);
  const transition = approach ? rollingSpeed(launch * rollingShare(approach.height)) : impact;
  const loss = approachLoss(speed, transition, impact);
  return { spin: launchSpin(0, sidespin).spin * speed, loss };
}

/** Impact ceiling from launch power and the distance needed to reach natural roll. */
export function maximumContactHit(
  distance: number, roll: number, sidespin: number, hitMax: number,
): number {
  if (roll !== 1) return hitMax - distance / SLIDE_ROLL_RATIO;
  const { slide, total } = rollingApproach(sidespin);
  const launch = slide > 0 ? Math.min(hitMax, distance / slide) : hitMax;
  return launch * total - distance;
}

/** Solve one proposed impact, then check the stroke through both friction phases. */
export function strokeForContact(
  distance: number, hit: number, roll: number, sidespin: number, hitMax: number,
): Stroke | null {
  if (!(hit > 0)) return null;
  let launch: number;
  let height: number;
  if (roll === 1) {
    const approach = rollingApproach(sidespin);
    height = approach.height;
    launch = (hit + distance) / approach.total;
  } else {
    const limit = heightLimit(sidespin);
    launch = hit + distance / SLIDE_ROLL_RATIO;
    height = (1 + roll / SPIN_GAIN) * Math.sqrt(hit / launch) - 1;
    // Summing traced segments can move a minimum hit just outside the tip limit.
    if (Math.abs(height) > limit + 1e-12) return null;
    height = Math.max(-limit, Math.min(height, limit));
  }
  if (!(launch < hitMax)) return null;
  const stroke = { speed: rollingSpeed(launch), height };
  const contact = contactAt(stroke, distance);
  if (!contact || Math.abs(contact.speed - rollingSpeed(hit)) > 1e-7 ||
      Math.abs(contact.roll - roll) > 1e-7) return null;
  return stroke;
}
