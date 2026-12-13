import {
  aimStroke, approachDeflection, cueClearance, cueElevation, launchLimit, needsAimCheck, USUAL_ELEVATION,
} from './clearance';
import { decaySpin } from './cushion';
import { cross, dot, len, rotate, sub, type Vec } from './geometry';
import { sampledPocketAngles } from './pocket';
import {
  pocketPace, shotWithAimError, SLIDING_DISTANCE_SHARE, traceContact,
  type ShotGeometry, type ShotType, type Sidespin,
} from './shots';
import { aimError, elevationReliability, pocketMargin, potWithThrow, type SkillProfile } from './skill';
import { contactAt, launchSpin, rollingEnergy, rollingSpeed, TIP_LIMIT, type Stroke } from './stroke';
import { BALL_R } from './table';
import { throwAngle } from './throw';

// Four-point Gauss-Hermite rule for a standard normal aim error.
const ROOT = Math.sqrt(6);
const OUTER = Math.sqrt(3 + ROOT);
const AIM = [-1, 1].flatMap(sign => [
  { sign, z: sign * Math.sqrt(3 - ROOT), weight: (3 + ROOT) / 12, fraction: (1 - 1 / Math.sqrt(3)) / 2 },
  { sign, z: sign * OUTER, weight: (3 - ROOT) / 12, fraction: (1 + 1 / Math.sqrt(3)) / 2 },
]);

// Angles either side of the intended approach or pot line until the
// moving ball clips an obstacle. A blocker can hide just one side.
function clearAngles(origin: Vec, direction: Vec, range: number, obstacles: Vec[]) {
  let left = Infinity;
  let right = Infinity;
  const radius = 2 * BALL_R;
  for (const obstacle of obstacles) {
    const to = sub(obstacle, origin);
    const distance = len(to);
    if (distance >= range + radius) continue;
    if (distance < radius) return null;
    const bearing = Math.atan2(cross(direction, to), dot(direction, to));
    // If the tangent point is beyond the end, use the angular extent there.
    const tangent2 = distance ** 2 - radius ** 2;
    const half = tangent2 <= range ** 2 ? Math.asin(radius / distance)
      : Math.acos((tangent2 + range ** 2) / (2 * distance * range));
    const edge = Math.abs(bearing) - half;
    if (edge < 0) return null;
    if (bearing > 0) left = Math.min(left, edge);
    else right = Math.min(right, edge);
  }
  return { left, right };
}

/**
 * Absolute probability of the pot, the pot with a clear cue path, and the
 * latter weighted by the value of that same stroke's leave. Failed strokes
 * keep their share of the denominator.
 */
export function evaluateStroke(
  g: ShotGeometry, type: ShotType, sidespin: Sidespin, stroke: Stroke, obstacles: Vec[],
  skill: SkillProfile, fromHand: boolean, leaveValue?: (position: Vec) => number,
) {
  const { cue, ball } = g;
  const soft = pocketMargin(g, g.pocket, skill)?.(pocketPace(g));
  const clear = clearAngles(ball, g.aim, g.dBallPocket, obstacles);
  // Use the nominal contact distance to place the nodes. An obstacle
  // beside the ghost can move this bound as the contact shifts, so
  // shotWithAimError still checks the actual approach for every node.
  const approach = clearAngles(cue, g.cueDir, g.dCueGhost, obstacles);
  const side = sidespin * TIP_LIMIT;
  const delivery = aimStroke(stroke, g, obstacles, sidespin, skill.hitMax);
  if (!soft || !clear || !approach || !delivery || Math.hypot(stroke.height, side) > TIP_LIMIT + 1e-12) {
    return { pot: 0, safe: 0, joint: 0 };
  }
  const maxSpeed = rollingSpeed(delivery.limit);
  // Ordinary center-axis delivery already contributes to the profile's aim noise.
  const deflects = sidespin !== 0 || delivery.elevation > USUAL_ELEVATION;

  const ease = fromHand ? skill.handDirEase : 1;
  const aimSigma = aimError(g, skill);
  const speedSigma = skill.launchSpeedSigma[type];
  const maxSide = Math.abs(sidespin) + skill.tipSideSigma * ease / TIP_LIMIT;
  const restricted = delivery.elevation > USUAL_ELEVATION ||
    needsAimCheck(g, obstacles, maxSide, OUTER * aimSigma);
  // Concentrate the aim nodes where a pot is plausible. Approximate the
  // mouth by a uniform angular window convolved with throw, then correct
  // the weights by the ratio of true to sampled normal densities.
  const amplification = g.dCueGhost / (2 * BALL_R * Math.cos(g.cut));
  // When both edges are obscured, center the samples in the narrow gap.
  // Keep the full open side for an asymmetric obstruction.
  const halfWidth = Math.min((soft.left + soft.right) / 2, Math.max(clear.left, clear.right));
  const windowVariance = halfWidth ** 2 / 3 + skill.throwSigma ** 2;
  if (!windowVariance && aimSigma) return { pot: 0, safe: 0, joint: 0 };
  const spread = aimSigma ? Math.sqrt(windowVariance / (windowVariance + (amplification * aimSigma) ** 2)) : 1;
  let pot = 0;
  let safe = 0;
  let joint = 0;
  for (const { sign, z, weight, fraction } of AIM) {
    // When a blocker cuts off either pair of nodes, integrate that side
    // over the clear interval with two-point Gauss-Legendre quadrature.
    // The normal density keeps the missing probability on blocked aims.
    const edge = sign > 0 ? approach.left : approach.right;
    const bounded = edge < OUTER * spread * aimSigma;
    const angle = bounded ? sign * edge * fraction : z * spread * aimSigma;
    const straight = deflects ? null : shotWithAimError(g, cue, ball, angle, obstacles);
    if (!deflects && !straight) continue;
    const aimMass = bounded
      ? edge / (2 * aimSigma * Math.sqrt(2 * Math.PI)) * Math.exp(-0.5 * (angle / aimSigma) ** 2)
      : weight * spread * Math.exp((1 - spread ** 2) * z ** 2 / 2);
    // Alternate the side error with the other three signs. Each pair of
    // axes is balanced and uncorrelated in just 16 strokes.
    for (const pace of [-1, 1]) {
      for (const vertical of [-1, 1]) {
        let speed = Math.min(maxSpeed, stroke.speed * (1 + pace * speedSigma));
        const height = stroke.height + vertical * skill.tipHeightSigma * ease;
        const offset = side + sign * pace * vertical * skill.tipSideSigma * ease;
        // The practical tip limit bounds both coordinates. Cap the offset
        // radially so a legal stroke right at the limit can still be played.
        const limit = Math.max(1, Math.hypot(height, offset) / TIP_LIMIT);
        const sampledSide = offset / (limit * TIP_LIMIT);
        const sampledHeight = height / limit;
        let elevation = delivery.elevation;
        if (restricted) {
          // A player can raise the shaft to clear a lower tip contact,
          // but still aims for the intended amount of swerve.
          const clearance = cueClearance(g, obstacles, sampledSide, delivery.adjustment + angle);
          elevation = Math.max(elevation, cueElevation(clearance, sampledHeight));
          if (!Number.isFinite(elevation)) continue;
          speed = Math.min(speed, rollingSpeed(launchLimit(clearance, skill.hitMax)));
        }
        const reliability = elevationReliability(elevation, skill);
        // Hold the intended compensation fixed while speed and tip errors
        // change the squirt and swerve of each delivered stroke.
        const actual = straight && elevation === USUAL_ELEVATION ? straight :
          shotWithAimError(g, cue, ball, angle + delivery.adjustment +
            approachDeflection(g.dCueGhost, speed, sampledHeight, sampledSide, elevation), obstacles);
        if (!actual) continue;
        const offsetAngle = Math.atan2(cross(g.aim, actual.normal), dot(g.aim, actual.normal));
        const share = SLIDING_DISTANCE_SHARE * Math.cos(actual.cut) ** 2;
        const impact = contactAt({ speed, height: sampledHeight }, actual.dCueGhost);
        if (!impact) continue;
        const rollout = rollingEnergy(impact.speed) * share;
        const spin = launchSpin(0, sampledSide).spin * speed;
        const deflection = throwAngle(actual, impact.speed, impact.roll, decaySpin(spin, impact.loss, 0));
        const error = offsetAngle + deflection;
        const gap = sampledPocketAngles(g.pocket, ball, rotate(actual.normal, deflection), rollout);
        if (!gap) continue;
        // Express obstacle limits relative to the sampled line too.
        const left = Math.min(clear.left - error, gap.left);
        const right = Math.min(clear.right + error, gap.right);
        const made = reliability * aimMass / 4 * potWithThrow(left, right, 0, skill.throwSigma);
        if (made <= 0) continue;
        pot += made;
        const trace = traceContact(actual, impact, spin, obstacles);
        if (trace.outcome !== 'ok') continue;
        safe += made;
        joint += made * (leaveValue ? leaveValue(trace.end) : 1);
      }
    }
  }
  return { pot, safe, joint };
}
