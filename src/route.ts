// Route exploration (see CONTEXT.md: Route, Position Zone). Given a shot
// geometry and zone targets, find and score landing candidates. The solver
// (beam search) calls routeCandidates for fast pruning, then evaluateRoute
// for joint pot, scratch and position probabilities on the top candidates.

import {
  Vec,
  add,
  sub,
  scale,
  norm,
  rotate,
  dist,
  distPointSegment,
  angleBetween,
} from './geometry';
import { evaluateStroke } from './execution';
import { opening } from './pocket';
import type { Stroke } from './stroke';
import { Ball, Pocket, POCKETS } from './table';
import {
  ShotGeometry,
  SLIDING_DISTANCE_SHARE,
  MOVING_SHOTS,
  ShotType,
  Sidespin,
  SIDESPINS,
  MODERATE_SIDESPIN,
  departureDir,
  strokeForRoute,
  isStraight,
  shotGeometry,
  shotPower,
  tracePath,
  traceShot,
  CaromCurve,
  caromLocus,
} from './shots';
import { exitGeometry, tracePot } from './throw';
import {
  ExitStep,
  SkillProfile,
  distanceSigma,
  directionSigma,
  perturbSamples,
  potProbability,
  powerFactor,
  routeReliability,
  sidespinReliability,
  routeEase,
  walkExit,
  exitLine,
} from './skill';
import {
  ZoneContext,
  type SearchMode,
  ZONE_FLOOR,
  ZONE_RELATIVE,
  RAIL_MARGIN,
  railExcluded,
  positionComfort,
  recoveryControl,
  zoneContext,
  zoneGhost,
  zonePeak,
  zoneValue,
} from './zone';
import { ValueSurface, zoneInputsForBall } from './value';

export const MAX_ROUTE = 220;
export const WALK_STEP = 2.0;
/** Screening ranks layouts. Returned puzzles always use the full search. */
export type { SearchMode } from './zone';
const SCREEN_WALK_STEP = 5;
const ZONE_VMIN = 0.15;
const SIMPLE_ROUTE_MAX_TRAVEL = 30;
// A long multi-rail path running along a narrow lobe still needs lateral
// control. Measure the local in-bar width across the route and require enough
// width for the route's direction spread before giving full window credit.
const WINDOW_WIDTH_STEP = 1;
const WINDOW_WIDTH_RANGE = 20;
const WINDOW_WIDTH_SIGMAS = 3;
/**
 * The strict pass keeps landings this far clear of the awkward rail band the
 * drawn window hard-excludes (buildPie, railExcluded — cueing away from a
 * near rail): a landing hugging the band's jagged edge would render on or
 * just outside the window boundary. Along-the-rail landings are fine.
 */
const LANDING_RAIL_INSET = RAIL_MARGIN + 1;

// Reference values for comparing nominal paths beside a pocket mouth.
const SCRATCH_MARGIN = 4;
const SCRATCH_FLOOR = 0.35;

/** Per-pocket zone target for one solver layer: shared by every node. */
export interface ZoneTarget {
  pocket: Pocket;
  /**
   * Onward-control-gated zone (the one the renderer draws, see scene.ts):
   * the route search measures intervals, bars and landings against it, so
   * the planned landing always sits inside the window the user sees.
   */
  zc: ZoneContext;
  /** Pot-only twin, for reporting the next shot's plain pot probability. */
  zcPot: ZoneContext;
}

export function zoneTargets(
  balls: Ball[],
  m: number,
  surfaces: (ValueSurface | null)[],
  skill: SkillProfile,
  mode: SearchMode = 'full',
): ZoneTarget[] {
  const nextBall = balls[m];
  const { obstacles, gate } = zoneInputsForBall(balls, m, surfaces);
  const found: ZoneTarget[] = [];
  for (const pocket of POCKETS) {
    const zc = zoneContext(nextBall.pos, pocket, obstacles, [], gate, mode);
    if (!zc.ballPathClear) continue;
    // Full search keeps its calibrated memo warm-up. Screening only needs proposals.
    if (mode === 'full' && zonePeak(zc, skill) <= 0) continue;
    found.push({ pocket, zc, zcPot: zoneContext(nextBall.pos, pocket, obstacles) });
  }
  return found;
}

/** A scored landing candidate returned by routeCandidates. */
export interface RouteLanding {
  g: ShotGeometry;
  path: Vec[];
  powerTravel: number;
  stroke: Stroke;
  zc: ZoneContext;
  zcPot: ZoneContext;
  nextPocket: Pocket;
  type: ShotType;
  sidespin: Sidespin;
  dir: Vec;
  travel: number;
  rails: number;
  landing: Vec;
  windowRef: number;
  zoneLen: number | null;
  entryDeg: number | null;
  /**
   * The route's own merit: effective zone value (zone value x ease) times
   * stay factor. The solver multiplies this by the beam node's score to get
   * the proxy used for cross-node sorting.
   */
  merit: number;
  /** Used to shortlist candidates before sampling. */
  ease: number;
  /** Reliability of the table rebound, independent of stroke noise. */
  windowFactor: number;
}

interface PathSample {
  breakBefore: boolean;
  s: number;
  p: Vec;
  rails: number;
  dirAt: Vec;
  v: number;
  /**
   * EFFECTIVE landing value: zone value priced by everything the route to
   * this point costs — the type's reliability, the hit power the travel
   * demands at this cut, draw rail-room. 0 before the pot-pace minimum
   * travel. This is the scale candidates and the landing bar live on, so an
   * easy natural follow into a decent spot outranks a hard draw into the
   * zone's richest one.
   */
  eff: number;
  /** In the rail band AND cueing away from it: excluded by the strict pass. */
  inBand: boolean;
}

interface Interval {
  s0: number;
  s1: number;
  peakS: number;
  peakV: number;
  entryDir: Vec;
}

function scoreSamples(
  samples: ExitStep[],
  zc: ZoneContext,
  skill: SkillProfile,
  lenient: boolean,
): PathSample[] {
  const ghost = zoneGhost(zc);
  return samples.map((st, i) => {
    const inBand = !st.blocked && railExcluded(st.point, norm(sub(ghost, st.point)), LANDING_RAIL_INSET);
    // A blocked delivery, excluded rail or sub-floor peak breaks the
    // interval without a full onward search from that position.
    const v = st.blocked || (!lenient && inBand) || st.ease < ZONE_FLOOR
      ? 0 : zoneValue(st.point, zc, skill, 'discount', false, ZONE_FLOOR / st.ease);
    return {
      // A harder hit can take a shorter route. Only increasing travel
      // can define a positive width for the distance-error samples.
      breakBefore: i > 0 && st.travel <= samples[i - 1].travel,
      s: st.travel, p: st.point, rails: st.rails, dirAt: st.dirAt,
      v,
      eff: v * st.ease,
      inBand,
    };
  });
}

function findIntervals(
  samples: PathSample[],
  effMin = ZONE_VMIN,
  excludeRailBand = false,
): Interval[] {
  const intervals: Interval[] = [];
  let cur: PathSample[] = [];
  const flush = () => {
    if (cur.length >= 2) {
      let peak = cur[0];
      for (const q of cur) if (q.eff > peak.eff) peak = q;
      intervals.push({
        s0: cur[0].s,
        s1: cur[cur.length - 1].s,
        peakS: peak.s,
        peakV: peak.v,
        entryDir: cur[0].dirAt,
      });
    }
    cur = [];
  };
  for (const q of samples) {
    if (q.breakBefore) flush();
    if (q.eff >= effMin && !(excludeRailBand && q.inBand)) cur.push(q);
    else flush();
  }
  flush();
  intervals.sort(
    (a, b) => (b.s1 - b.s0) * b.peakV - (a.s1 - a.s0) * a.peakV,
  );
  return intervals.slice(0, 2);
}

function sampleNear(samples: PathSample[], s: number): PathSample {
  let best = samples[0];
  let bestD = Infinity;
  for (const q of samples) {
    const d = Math.abs(q.s - s);
    if (d < bestD) {
      bestD = d;
      best = q;
    }
  }
  return best;
}

// findIntervals needs two adjacent samples. Use the best value sustained
// over one step, so an isolated speed cannot exclude playable Routes.
// An excluded sample breaks the pair. A stationary stop is scored separately.
function intervalBar(samples: PathSample[], excludeRailBand: boolean): number {
  let previous = 0;
  let bar = ZONE_FLOOR;
  for (const q of samples) {
    if (q.breakBefore) previous = 0;
    const current = excludeRailBand && q.inBand ? 0 : q.eff;
    bar = Math.max(bar, ZONE_RELATIVE * Math.min(previous, current));
    previous = current;
  }
  return bar;
}

function intervalTargets(
  iv: Interval,
  samples: PathSample[],
  type: ShotType,
  skill: SkillProfile,
  shotDist: number,
): number[] {
  const ivLen = iv.s1 - iv.s0;
  const endSmp = sampleNear(samples, iv.s1);
  const sigEnd = distanceSigma(type, iv.s1, endSmp.rails, skill, shotDist);
  const sDeep = Math.max(iv.s0, Math.max(iv.peakS, iv.s1 - 2 * sigEnd));
  return ivLen < 6
    ? [iv.peakS]
    : [iv.s0 + ivLen * 0.4, iv.s0 + ivLen * 0.65, iv.peakS, sDeep].filter(
        (s, i, all) => all.findIndex((o) => Math.abs(o - s) < 2) === i,
      );
}

function bestShortSimpleMerit(
  samples: PathSample[],
  type: ShotType,
  lenient: boolean,
  skill: SkillProfile,
  shotDist: number,
): number {
  let best = 0;
  for (const iv of findIntervals(samples, intervalBar(samples, !lenient), !lenient)) {
    const ivLen = iv.s1 - iv.s0;
    for (const sTarget of intervalTargets(iv, samples, type, skill, shotDist)) {
      const smp = sampleNear(samples, sTarget);
      if (smp.rails !== 0 || sTarget > SIMPLE_ROUTE_MAX_TRAVEL) continue;
      const sigS = distanceSigma(type, sTarget, smp.rails, skill, shotDist);
      const stayFactor = Math.min(1, ivLen / (3 * sigS));
      best = Math.max(best, smp.eff * stayFactor);
    }
  }
  return best;
}

function sideWidth(
  p: Vec,
  dir: Vec,
  zc: ZoneContext,
  skill: SkillProfile,
  minValue: number,
): number {
  let width = 0;
  for (let d = WINDOW_WIDTH_STEP; d <= WINDOW_WIDTH_RANGE; d += WINDOW_WIDTH_STEP) {
    if (zoneValue(add(p, scale(dir, d)), zc, skill) < minValue) break;
    width += WINDOW_WIDTH_STEP;
  }
  return width;
}

function localWindowWidth(
  p: Vec,
  pathDir: Vec,
  zc: ZoneContext,
  skill: SkillProfile,
  minValue: number,
): number {
  if (zoneValue(p, zc, skill) < minValue) return 0;
  const perp = rotate(pathDir, Math.PI / 2);
  return (
    WINDOW_WIDTH_STEP +
    sideWidth(p, perp, zc, skill, minValue) +
    sideWidth(p, scale(perp, -1), zc, skill, minValue)
  );
}

function widthControlFactor(
  width: () => number,
  travel: number,
  sidespin: Sidespin,
  rails: number,
  skill: SkillProfile,
): number {
  if (rails < 2) return 1;
  // Only the uncertainty in how the table plays remains after tracing
  // launch errors. A narrow lobe can be sensitive to the second cushion.
  const railSigma = skill.railDirSigma + skill.sidespinRailDirSigma * Math.abs(sidespin) / MODERATE_SIDESPIN;
  if (!railSigma) return 1;
  const lateralSigma = travel * Math.sin(rails * railSigma);
  const required = WINDOW_WIDTH_SIGMAS * Math.max(1, lateralSigma);
  return Math.min(1, Math.sqrt(width() / required));
}

function redundantLongFollowFactor(
  type: ShotType,
  rails: number,
  travel: number,
  simpleEff: number,
  routeEff: number,
): number {
  // If a short no-rail stop/stun/low/draw route already reaches about the
  // same window, do not let a long rail-follow win on zone size alone. The
  // short route also stays INSIDE the window the whole way, while the rail
  // follow loops far outside it (seed 775832494 shot 7: a 47" follow grazing
  // ~45% of its path outside the 8's window, beaten by an in-window touch).
  // This penalty is gated on `closeness` (a comparable in-window route must
  // exist), so a long follow that is the ONLY way to a far window — the
  // handball/along-window routes the player explicitly wants — keeps its full
  // value (closeness < 0.55 returns 1 long before the ramp).
  if (type !== 'follow' || rails === 0 || travel < 35 || simpleEff <= 0 || routeEff <= 0) {
    return 1;
  }
  const closeness = simpleEff / routeEff;
  if (closeness < 0.55) return 1;
  const closeT = Math.min(1, (closeness - 0.55) / 0.15);
  // Ramp fast in travel: by the mid-40s the in-window route should clearly
  // win when it is comparable. A rail loop at that speed is no longer a
  // harmless tie-break against a stop/touch that is already in the window.
  const travelT = Math.min(1, (travel - 30) / 15);
  const allowedVsSimple = 1 - 0.4 * travelT;
  const capFactor = Math.min(1, (simpleEff * allowedVsSimple) / routeEff);
  return 1 - (1 - capFactor) * closeT * travelT;
}

/** Angle (deg) between a path direction and the line of a shot, mod 180. */
export function lineAngleDeg(pathDir: Vec, zc: ZoneContext): number {
  const aim = norm(sub(zc.pocket.target, zc.ball));
  const a = angleBetween(pathDir, aim);
  return (Math.min(a, Math.PI - a) * 180) / Math.PI;
}

/**
 * Worst-case penalty for a hazard the clean trace cannot see: full strength
 * (down to `floor`) at dead contact, ramping linearly back to 1 (no effect)
 * once the edge gap reaches `margin`. Used by the nominal path diagnostic.
 */
function rampPenalty(clear: number, margin: number, floor: number): number {
  if (clear >= margin) return 1;
  return floor + ((1 - floor) * Math.max(0, clear)) / margin;
}

/**
 * Closest approach (center-to-`target` distance) of any path segment,
 * optionally restricted to segments whose direction `accept`s. Degenerate
 * (zero-length) segments are skipped.
 */
function nearestApproach(
  path: Vec[],
  target: Vec,
  accept?: (seg: Vec) => boolean,
): number {
  let d = Infinity;
  for (let i = 0; i + 1 < path.length; i++) {
    const seg = sub(path[i + 1], path[i]);
    if (Math.hypot(seg.x, seg.y) < 1e-9) continue;
    if (accept && !accept(seg)) continue;
    d = Math.min(d, distPointSegment(target, path[i], path[i + 1]));
  }
  return d;
}

/** Nominal path diagnostic. Sampled scratches already count in the score. */
export function pocketRisk(path: Vec[]): number {
  let worst = 1;
  for (const p of POCKETS) {
    const clear =
      nearestApproach(path, p.center, (seg) => opening(p, norm(seg)) !== null) - p.mouth / 2;
    worst = Math.min(worst, rampPenalty(clear, SCRATCH_MARGIN, SCRATCH_FLOOR));
  }
  return worst;
}

/** The final ball's safety Route: a pocket, shot type, and traced cue path. */
export interface FinalRoute {
  stroke: Stroke;
  pocket: Pocket;
  g: ShotGeometry;
  type: ShotType;
  sidespin: Sidespin;
  potProb: number;
  /** P(no scratch | pot) from the strokes that made the ball. */
  noScratch: number;
  /** Joint pot and scratch avoidance including the cost of the cue position. */
  value: number;
  path: Vec[];
  landing: Vec;
  travel: number;
  rails: number;
  /** Free-cloth cue travel equivalent of the required impact energy. */
  powerTravel: number;
}

/**
 * Shot types tried for the final ball, easiest first — so a tie in
 * P(pot) x P(no scratch | pot) resolves toward the simpler stroke. The stop shot is
 * only offered on a straight cut. Other cuts retain tangent motion.
 */
const FINAL_TYPE_ORDER: ShotType[] = ['stop', ...MOVING_SHOTS];

/**
 * Choose the final ball's Route. The 9 has no next Position Window to reach, so
 * its Route is chosen for SAFETY: from the fixed arrival cue position, enumerate
 * every open pocket x shot type at minimal natural travel (a soft, position-free
 * stroke — pot it and don't sell out), trace the cue path, and pick the route
 * maximizing P(pot) x P(no scratch | pot), tie-breaking toward the easiest shot type.
 *
 * Evaluate the finish from the same stroke samples as a position Route.
 * An intended scratch can still have successful deviations.
 *
 * No object balls remain when the 9 is shot, so the trace sees only cushions
 * and pocket mouths (obstacles = []). Returns null only if no pocket is
 * pottable with a complete trace from the arrival position.
 */
export function finalSafetyRoute(
  cue: Vec,
  ballPos: Vec,
  skill: SkillProfile,
  fromHand = false,
  intended?: Pocket,
): FinalRoute | null {
  let best: FinalRoute | null = null;
  let bestScore = -1;
  let bestRank = Infinity;
  for (const pocket of POCKETS) {
    if (intended && pocket.id !== intended.id) continue;
    const base = shotGeometry(cue, ballPos, pocket);
    if (!base) continue;
    const potProb = potProbability(base, pocket, skill);
    if (potProb <= 0) continue;
    const stoppable = isStraight(base);
    for (let rank = 0; rank < FINAL_TYPE_ORDER.length; rank++) {
      const type = FINAL_TYPE_ORDER[rank];
      if (type === 'stop' ? !stoppable : !departureDir(base, type)) continue;
      // Draw a short stub on a stop. The sampled strokes determine follow-in risk.
      const finish = tracePot(base, type, 0, [], type === 'stop' ? 0.5 : WALK_STEP, true);
      if (!finish) continue;
      const { g, trace: tr, travel, powerTravel } = finish;
      // A firmer stroke can send the object ball into the far jaw even
      // when the soft preview fits. Require the intended finish to drop.
      const rollout = finish.hit * SLIDING_DISTANCE_SHARE * Math.cos(g.cut) ** 2;
      if (!potProbability(g, pocket, skill, rollout)) continue;
      if (tr.outcome !== 'ok' && tr.outcome !== 'scratch') continue;
      const comfort = fromHand ? 1 : positionComfort(cue, g.cueDir, dist(cue, ballPos));
      if (!comfort) continue;
      const stroke = strokeForRoute(g, type, 0, powerTravel, skill.hitMax);
      if (!stroke) continue;
      const { pot, safe } = evaluateStroke(g, type, 0, stroke, [], skill, fromHand);
      if (pot <= 0) continue;
      const noScratch = safe / pot;
      const score = comfort * safe;
      // Ignore differences below a tenth of a percentage point in the sampled finish.
      if (score > bestScore + 0.001 || (score > bestScore - 0.001 && rank < bestRank)) {
        best = {
          pocket, g, type, stroke, sidespin: 0, potProb: pot, noScratch, value: score,
          path: tr.points, landing: type === 'stop' ? g.ghost : tr.end, travel, rails: tr.rails,
          powerTravel,
        };
        bestScore = score;
        bestRank = rank;
      }
    }
  }
  return best;
}

/**
 * An arrival can change both the pocket and the Route to the following ball.
 * Choose the best pot and onward control together before comparing leaves.
 * The next expansion still plays the planned pocket, so anchor the estimate
 * there to its pot price. The beam then prices the actual onward stroke once.
 */
export function recoveryValue(
  landing: Vec, intended: ZoneContext, targets: ZoneTarget[], skill: SkillProfile,
): (leave: Vec) => number {
  if (!intended.obstacles.length) {
    return leave => finalSafetyRoute(leave, intended.ball, skill)?.value ?? 0;
  }
  function bestContinuation(leave: Vec) {
    let best = 0;
    for (const { zc, zcPot } of targets) {
      const pot = zoneValue(leave, zcPot, skill);
      if (pot <= best) continue;
      best = Math.max(best, pot * recoveryControl(leave, zc, skill));
    }
    return best;
  }
  const reference = bestContinuation(landing);
  const plannedPot = zoneValue(landing, intended, skill, 'require');
  const scale = reference > 0 ? plannedPot / reference : 0;
  return leave => Math.min(1, scale * bestContinuation(leave));
}

/**
 * The pending ball already has a soft-pot estimate from the seed or the
 * previous leave distribution. Replace that estimate on an exact placement.
 * For an arrived ball, apply only the additional loss from this stroke.
 * In either case the same sample must make the ball and leave position.
 */
export function evaluateRoute(
  base: ShotGeometry, route: RouteLanding, obstacles: Vec[], skill: SkillProfile,
  fromHand: boolean, leaveValue: (leave: Vec) => number,
) {
  const { g } = route;
  const { pot, joint } = evaluateStroke(g, route.type, route.sidespin, route.stroke,
    obstacles, skill, fromHand, leaveValue);
  const soft = potProbability(base, base.pocket, skill);
  const prior = fromHand ? soft : Math.max(soft, pot);
  // The bounded tip samples assume clean delivery. Keep the chance of
  // failing to deliver the action or power, and independent table variation.
  // A restricted stop can require more power than an open stop at the
  // same distance. Its landing alone cannot tell us which hit was used.
  const power = shotPower(g, route.type, route.stroke.height);
  const delivery = routeReliability(route.type, g.dCueGhost, skill) *
    sidespinReliability(route.sidespin, g.dCueGhost, skill) *
    powerFactor(power.hitDistance(route.powerTravel), skill);
  const value = joint * delivery * route.windowFactor;
  return { pot, position: pot ? value / pot : 0, factor: prior ? value / prior : 0 };
}

/** Geometric comparison for hypothetical paths without a known stroke. */
export function expectedNextPot(
  start: Vec,
  baseDir: Vec,
  travel: number,
  type: ShotType,
  railsIntended: number,
  obstacles: Vec[],
  zc: ZoneContext,
  skill: SkillProfile,
  shotDist = 0,
  carom?: { g: ShotGeometry; pocket: Pocket },
  curve?: CaromCurve,
  fromHand = false,
  sidespin: Sidespin = 0,
): number {
  const sigS = distanceSigma(type, travel, railsIntended, skill, shotDist);
  const sigD = directionSigma(type, railsIntended, skill, shotDist, carom, fromHand, sidespin);
  let e = 0;
  for (const smp of perturbSamples(sigS, sigD)) {
    const tRaw = travel + smp.dDist;
    const flip = type === 'stop' && tRaw < 0;
    const dir = rotate(flip ? scale(baseDir, -1) : baseDir, smp.dDir);
    const t = Math.max(0.1, type === 'stop' ? Math.abs(tRaw) : tRaw);
    const ratio = travel > 0 ? t / travel : 1;
    const cv = !carom && curve ? {
      offsets: curve.offsets.map((o) => rotate(scale(o, ratio), smp.dDir)),
      arc: curve.arc * ratio,
    } : undefined;
    const tr = carom
      ? traceShot(carom.g, type, t, obstacles, { maxRails: 4, sidespin,
        directionError: smp.dDir + (flip ? Math.PI : 0) })
      : tracePath(start, dir, t, obstacles, { maxRails: 4, curve: cv, sidespin });
    if (tr.outcome !== 'ok') continue;
    e += smp.weight * zoneValue(tr.end, zc, skill);
  }
  return e;
}

/**
 * Find scored landing candidates for a shot geometry against zone targets.
 * Returns route-level merit (effective value x stay factor) — the solver
 * multiplies by the beam node's score to get the cross-node proxy.
 */
export function routeCandidates(
  g: ShotGeometry,
  obstacles: Vec[],
  targets: ZoneTarget[],
  skill: SkillProfile,
  lenient: boolean,
  mode: SearchMode = 'full',
): RouteLanding[] {
  if (!targets.length) return [];
  const out: RouteLanding[] = [];
  // A route's geometry is shared by every pocket. Keep scoring in target order
  // because each zone memoizes onward control from its first sampled position.
  const paths: { type: ShotType; sidespin: Sidespin; steps: ExitStep[] }[] = [];
  const step = mode === 'full' ? WALK_STEP : SCREEN_WALK_STEP;
  for (const type of MOVING_SHOTS) {
    if (mode !== 'full' && type === 'runThrough') continue;
    for (const sidespin of SIDESPINS) {
      if (mode === 'screen' && sidespin !== 0) continue;
      if (mode === 'screenSpin' && sidespin !== 0 && Math.abs(sidespin) !== MODERATE_SIDESPIN) continue;
      const exit = exitGeometry(g, type, sidespin, obstacles);
      if (!exit) continue;
      const locus = caromLocus(exit, type);
      if (!locus) continue;
      const line = exitLine(exit, locus, obstacles, MAX_ROUTE);
      const steps = Array.from(walkExit(exit, type, sidespin, obstacles, skill, step, MAX_ROUTE, locus, line));
      paths.push({ type, sidespin, steps });
    }
  }

  interface Sampled {
    t: ZoneTarget;
    type: ShotType;
    sidespin: Sidespin;
    samples: PathSample[];
  }
  const sampled: Sampled[] = [];
  const stop = isStraight(g) && strokeForRoute(g, 'stop', 0, 0, skill.hitMax, obstacles);
  const stopEase = stop ? routeEase(g, 'stop', 0, 0, 0, null, skill, 0, obstacles) : 0;
  const stopEff = (t: ZoneTarget): number => zoneValue(g.ghost, t.zc, skill) * stopEase;
  // Spin can improve the peak without improving the landing spread.
  // Keep the natural candidates eligible for full evaluation in that case.
  let naturalBar = ZONE_FLOOR;
  let spinBar = ZONE_FLOOR;
  for (const t of targets) {
    if (stop) {
      const landingDir = norm(sub(zoneGhost(t.zc), g.ghost));
      if (lenient || !railExcluded(g.ghost, landingDir, LANDING_RAIL_INSET)) {
        naturalBar = Math.max(naturalBar, ZONE_RELATIVE * stopEff(t));
      }
    }
    for (const { type, sidespin, steps } of paths) {
      const samples = scoreSamples(steps, t.zc, skill, lenient);
      const bar = intervalBar(samples, !lenient);
      if (sidespin === 0) naturalBar = Math.max(naturalBar, bar);
      else spinBar = Math.max(spinBar, bar);
      sampled.push({ t, type, sidespin, samples });
    }
  }
  spinBar = Math.max(naturalBar, spinBar);
  const simpleEffByTarget = new Map<ZoneTarget, number>();
  const rememberSimple = (t: ZoneTarget, eff: number) => {
    if (eff > (simpleEffByTarget.get(t) ?? 0)) simpleEffByTarget.set(t, eff);
  };

  for (const t of targets) {
    if (stop) rememberSimple(t, stopEff(t));
  }
  for (const { t, type, sidespin, samples } of sampled) {
    if (type === 'follow' || sidespin !== 0) continue;
    const simple = bestShortSimpleMerit(samples, type, lenient, skill, g.dCueGhost);
    rememberSimple(t, simple);
  }

  for (const t of targets) {
    const { pocket, zc, zcPot } = t;
    if (stop) {
      const landing = g.ghost;
      const v = zoneValue(landing, zc, skill);
      const landingDir = norm(sub(zoneGhost(zc), landing));
      const eff = v * stopEase;
      const bar = lenient ? Math.max(ZONE_FLOOR, ZONE_RELATIVE * eff) : naturalBar;
      if (eff >= bar && (lenient || !railExcluded(landing, landingDir, LANDING_RAIL_INSET))) {
        out.push({
          g, zc, zcPot, nextPocket: pocket,
          type: 'stop', stroke: stop, sidespin: 0, dir: g.aim, travel: 0.5, rails: 0,
          path: [landing], powerTravel: 0, landing, windowRef: v, zoneLen: null, entryDeg: null,
          merit: eff,
          ease: stopEase,
          windowFactor: 1,
        });
      }
    }
  }

  for (const { t, type, sidespin, samples } of sampled) {
    const { pocket, zc, zcPot } = t;
    const simpleHere = simpleEffByTarget.get(t) ?? 0;
    const bar = lenient ? intervalBar(samples, false) : sidespin === 0 ? naturalBar : spinBar;
    const intervals = findIntervals(samples, bar, !lenient);
    for (const iv of intervals) {
      const ivLen = iv.s1 - iv.s0;
      for (const sTarget of intervalTargets(iv, samples, type, skill, g.dCueGhost)) {
        const pot = tracePot(g, type, sidespin, obstacles, sTarget);
        if (!pot) continue;
        const { g: contact, trace: tr } = pot;
        if (tr.outcome !== 'ok' || (sidespin !== 0 && tr.rails === 0)) continue;
        const stroke = strokeForRoute(contact, type, sidespin, tr.powerTravel, skill.hitMax, obstacles);
        if (!stroke) continue;
        const rails = tr.rails;
        const baseEase = routeEase(contact, type, sidespin, sTarget, rails,
          tr.firstRail, skill, tr.powerTravel, obstacles);
        if (baseEase <= 0.02) continue;
        const v = zoneValue(tr.end, zc, skill);
        const eff = v * baseEase;
        if (eff < bar || (!lenient && railExcluded(tr.end,
          norm(sub(zoneGhost(zc), tr.end)), LANDING_RAIL_INSET))) continue;
        const sigS = distanceSigma(type, sTarget, rails, skill, contact.dCueGhost);
        const stayFactor = Math.min(1, ivLen / (3 * sigS));
        const rawWidthBar = Math.min(1, bar / baseEase);
        const windowFactor = widthControlFactor(
          () => localWindowWidth(tr.end, tr.dirAt, zc, skill, rawWidthBar),
          sTarget, sidespin, rails, skill,
        );
        const simpleFactor = redundantLongFollowFactor(
          type,
          rails,
          sTarget,
          simpleHere,
          eff * stayFactor,
        );
        const ease = baseEase * simpleFactor;
        if (ease <= 0.02) continue;
        out.push({
          g: contact, zc, zcPot, nextPocket: pocket,
          type, stroke, sidespin, dir: departureDir(contact, type)!, travel: sTarget, rails,
          path: tr.points, powerTravel: tr.powerTravel, landing: tr.end,
          windowRef: Math.min(iv.peakV, v / ZONE_RELATIVE),
          zoneLen: ivLen,
          entryDeg: lineAngleDeg(iv.entryDir, zc),
          merit: eff * simpleFactor * stayFactor,
          ease,
          windowFactor,
        });
      }
    }
  }
  return out;
}
