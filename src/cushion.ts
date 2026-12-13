import { vec, type Vec } from './geometry';
import { ROLLING_FRICTION, SLIDE_ROLL_RATIO, SPIN_GAIN } from './stroke';
import { BALL_R } from './table';

// Stock pooltool parameters for the comparison in docs/physics-benchmark.md.
// The cushion nose touches above the equator. These are the vertical and
// horizontal components of the unit radius to the contact point.
export const NOSE_RISE = 0.28;
const NOSE_REACH = Math.sqrt(1 - NOSE_RISE ** 2);
const RESTITUTION = 0.85;
const CUSHION_FRICTION = 0.2;
const SPIN_FRICTION = (4 / 9) * BALL_R * 0.0254;
const SPIN_LOSS = SPIN_GAIN * SPIN_FRICTION / ROLLING_FRICTION;

/** Signed Rω in m/s after cloth travel. Use the absolute speed change for overspin. */
export function decaySpin(spin: number, startSpeed: number, endSpeed: number, frictionRatio = 1): number {
  const loss = SPIN_LOSS * frictionRatio * Math.abs(startSpeed - endSpeed);
  return spin > 0 ? Math.max(0, spin - loss) : Math.min(0, spin + loss);
}

/**
 * Rolling arrival with unit direction, speed and signed Rω in m/s. Positive spin
 * is right. Return the rolling direction and equivalent speed for the whole
 * run-out. Use rollingSpeed and spin to continue after the slide. The
 * immediate values are for comparison with measured rebounds.
 */
export function rebound(dir: Vec, wall: 'x' | 'y', speed: number, spin: number) {
  const side = Math.sign(dir[wall]);
  if (!side || !speed) {
    return { dir, speed, spin, rollingSpeed: speed, immediateSpeed: speed, immediateSpin: spin };
  }

  // Local axes point into the rail and 90 degrees counterclockwise from it.
  const normal = side * dir[wall] * speed;
  const tangent = side * (wall === 'x' ? dir.y : -dir.x) * speed;
  const impulse = (1 + RESTITUTION) * NOSE_REACH * normal;

  // Resolve slip down the cushion face and along the rail. One friction
  // impulse opposes both, limited by Coulomb friction and by zero slip.
  const down = (1 + NOSE_RISE) * normal;
  const along = (1 + NOSE_RISE) * tangent + NOSE_REACH * spin;
  const friction = Math.min(1 / (1 + SPIN_GAIN),
    CUSHION_FRICTION * impulse / Math.sqrt(down ** 2 + along ** 2));
  const lift = friction * down;
  const push = -friction * along;
  const outN = normal - NOSE_REACH * impulse - NOSE_RISE * lift;
  const outT = tangent + push;
  const immediateSpin = spin + SPIN_GAIN * NOSE_REACH * push;

  // The nose changes topspin too. At the cloth, each unit of friction
  // changes translation by 1 and surface speed from rotation by 5/2.
  const changeN = (normal - SPIN_GAIN * lift - outN) / (1 + SPIN_GAIN);
  const changeT = (SPIN_GAIN * NOSE_RISE - 1) * push / (1 + SPIN_GAIN);
  const rollN = outN + changeN;
  const rollT = outT + changeT;
  const rolling = Math.sqrt(rollN ** 2 + rollT ** 2);
  const scale = side / rolling;

  // Collapse the short slide onto the rolling ray. Its chord is mean
  // velocity times slide duration. Revisit for contacts within this slide.
  const change = Math.sqrt(changeN ** 2 + changeT ** 2);
  const slide = SLIDE_ROLL_RATIO * change * Math.sqrt((outN + rollN) ** 2 + (outT + rollT) ** 2);
  return {
    dir: wall === 'x' ? vec(rollN * scale, rollT * scale) : vec(-rollT * scale, rollN * scale),
    speed: Math.sqrt(rolling ** 2 + slide),
    rollingSpeed: rolling,
    spin: decaySpin(immediateSpin, change, 0, SLIDE_ROLL_RATIO),
    immediateSpeed: Math.sqrt(outN ** 2 + outT ** 2),
    immediateSpin,
  };
}
