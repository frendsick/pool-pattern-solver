import { add, cross, dot, scale, sub, vec, type Vec } from './geometry';
import { rollingEnergy } from './stroke';
import { BALL_R, type Pocket } from './table';

/** Signed displacement along the mouth. Positive is left looking into the pocket. */
export function aimAt(pocket: Pocket, offset: number): Pocket {
  const tangent = vec(-pocket.facing.y, pocket.facing.x);
  return { ...pocket, target: add(pocket.center, scale(tangent, offset)) };
}

// A slow ball can glance off a facing and still fall. Approximate that
// tolerance as a fraction of a radius, fading with arrival energy. Resolving
// multiple jaw contacts requires measured facing response and liner geometry.
const GLANCE_ENERGY = rollingEnergy(1.25);
const CORNER_GLANCE = 0.90;
const SIDE_GLANCE = 0.45;

/**
 * Intersect the gap between the jaw noses with the narrower gap at the
 * drop. Project both back onto the mouth along the incoming line. The near
 * nose casts a wider shadow at an angle and the far facing closes off the
 * opposite edge as the ball travels across the shelf. With no known pace
 * the path diagnostic uses the softest entry that can reach the drop.
 */
function signedOpening(p: Pocket, direction: Vec, offset: number, arrivalEnergy?: number) {
  const cosine = dot(direction, p.facing);
  if (cosine <= 0) return null;
  const acrossShelf = p.shelf / cosine;
  const energy = arrivalEnergy ?? acrossShelf;
  if (energy + 1e-9 < acrossShelf) return null;
  const sine = cross(p.facing, direction);
  const glance = p.facing.x === 0 ? SIDE_GLANCE : CORNER_GLANCE;
  const clearance = BALL_R * (1 - glance / (1 + energy / GLANCE_ENERGY));
  // A steep approach strikes the near nose broadside. That collision
  // cannot guide the ball in like a grazing contact along the facing.
  const nose = clearance + (BALL_R - clearance) * sine ** 4;
  const mouth = p.mouth / 2 - nose / cosine;
  const throat = p.throat / 2 - clearance;
  const shift = p.shelf * sine / cosine;
  const left = Math.min(mouth, throat - shift) - offset;
  const right = Math.min(mouth, throat + shift) + offset;
  if (left + right < 0) return null;
  return { left, right, cosine, sine };
}

/** The selected line itself must fit for a planned pot or a scratch. */
export function opening(p: Pocket, direction: Vec, offset = 0, arrivalEnergy?: number) {
  const gap = signedOpening(p, direction, offset, arrivalEnergy);
  return gap && gap.left >= 0 && gap.right >= 0 ? gap : null;
}

/** Signed angular errors either side of the selected line that still drop. */
export function pocketAngles(p: Pocket, direction: Vec, distance: number, rollout: number) {
  const offset = cross(p.facing, sub(p.target, p.center));
  return angularMargins(opening(p, direction, offset, rollout - distance), distance);
}

function angularMargins(gap: ReturnType<typeof signedOpening>, distance: number) {
  if (!gap) return null;
  const { left, right, cosine, sine } = gap;
  return {
    left: Math.atan2(left * cosine, distance + left * sine),
    right: Math.atan2(right * cosine, distance - right * sine),
  };
}

function projectToMouth(p: Pocket, origin: Vec, direction: Vec) {
  const cosine = dot(direction, p.facing);
  if (cosine <= 0) return null;
  const delta = sub(origin, p.center);
  const distance = -dot(delta, p.facing) / cosine;
  const offset = cross(p.facing, delta) + distance * cross(p.facing, direction);
  return { distance, offset };
}

/** A sampled miss can still enter if throw turns it back toward the opening. */
export function sampledPocketAngles(p: Pocket, ball: Vec, direction: Vec, rollout: number) {
  const entry = projectToMouth(p, ball, direction);
  if (!entry) return null;
  const gap = signedOpening(p, direction, entry.offset, rollout - entry.distance);
  return angularMargins(gap, entry.distance);
}

/** Project a cue-ball center at the cushion limit onto the physical mouth. */
export function scratches(p: Pocket, contact: Vec, direction: Vec, remaining: number): boolean {
  const entry = projectToMouth(p, contact, direction);
  if (!entry) return false;
  return opening(p, direction, entry.offset, remaining - entry.distance) !== null;
}
