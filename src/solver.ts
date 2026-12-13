// Pattern solver: beam search over Patterns (see CONTEXT.md). The forward
// search starts from ball-in-hand seeds (seed.ts), expands one ball at a time
// using route exploration (route.ts), and annotates the winning pattern with
// human-readable explanations (explain.ts).

import {
  Vec,
  add,
  dot,
  scale,
  norm,
  sub,
  dist,
} from './geometry';
import { contactAt, rollingEnergy, type Stroke } from './stroke';
import { aimAt } from './pocket';
import { BALL_R, Ball, Layout, Pocket, POCKETS } from './table';
import {
  ShotGeometry,
  ShotType,
  Sidespin,
  shotGeometry,
} from './shots';
import { SkillProfile, potProbability } from './skill';
import {
  ZoneContext,
  ZONE_RELATIVE,
  zoneBar,
  zoneContext,
  zoneValue,
} from './zone';
import { ValueSurface, buildSurfaces, surfacesForLayout, zoneInputsForBall } from './value';
import type { RouteLanding, SearchMode, ZoneTarget } from './route';
import {
  evaluateRoute,
  finalSafetyRoute,
  lineAngleDeg,
  recoveryValue,
  routeCandidates,
  zoneTargets,
  WALK_STEP,
} from './route';
import { initialNodes } from './seed';
import { explainShot } from './explain';

export { expectedNextPot, zoneTargets } from './route';
export type { ZoneTarget } from './route';
export { initialNodes } from './seed';

export interface PlannedShot {
  ball: Ball;
  pocket: Pocket;
  cuePos: Vec;
  ghost: Vec;
  cutDeg: number;
  potProb: number;
  /** Cue-ball action, if a route is available. */
  type: ShotType | null;
  stroke: Stroke;
  sidespin: Sidespin;
  path: Vec[] | null;
  landing: Vec | null;
  rails: number;
  travel: number;
  /** Expected safe position value conditional on potting this ball. */
  eNext: number | null;
  /**
   * What the chosen route can reach in the next zone (the best zone value
   * along its landing stretch): caps the drawn window's quality bar so the
   * window shows the stretch this route is actually playing for, and the
   * planned landing always sits inside it.
   */
  windowRef: number | null;
  /** Length of the intended path that lies inside the next zone, inches. */
  zoneLen: number | null;
  /** Angle between path at zone entry and the line of the next shot, deg. */
  entryDeg: number | null;
  /**
   * The Position Zone this shot is playing for: the chosen-pocket zone of the
   * following ball, gated for the rest of the rack. Resolved once in finalize
   * and shared by the renderer and explanation. Null for the final ball.
   */
  zone: ZoneContext | null;
  explanation: string;
}

export interface Pattern {
  shots: PlannedShot[];
  score: number;
}

const BEAM = 40;
const EVAL_CAP = 130;
const CHEAT_NODES = 4;
const CHEAT_OFFSET = BALL_R / 2;
const SCREEN_BEAM = 8;
const SCREEN_EVAL_CAP = 32;
const SCREEN_GRID_STEP = 5;

interface PendingShot {
  ball: Ball;
  pocket: Pocket;
  cuePos: Vec;
  g: ShotGeometry;
  potProb: number;
  /** The shot from this cue was placed exactly by hand/drag, not arrived at. */
  fromHand: boolean;
}

/** Exported (with initialNodes/expandNodes) for the beam-step diagnostics. */
export interface Node {
  score: number;
  /**
   * Keep-it-simple tie-break (Dr. Dave #1): score discounted by a tiny
   * complexity term (shot type, rails, travel) so that near-equal patterns
   * resolve toward the simpler route. Never reported to the user.
   */
  sortKey: number;
  done: PlannedShot[];
  pending: PendingShot;
}

const TYPE_RANK: Record<ShotType, number> = {
  stop: 0,
  follow: 0.5,
  runThrough: 1,
  lowTouch: 0.8,
  stun: 1,
  draw: 2,
};

function complexityDiscount(type: ShotType, rails: number, travel: number): number {
  // Travel only breaks TRUE ties: going longer on a natural angle for a
  // bigger window (or to come in along the line) is often the easier play,
  // and the score's window math decides that — this must not override it.
  return 1 - (TYPE_RANK[type] * 0.01 + rails * 0.004 + travel * 0.0002);
}

/**
 * The along-the-line counterpart of complexityDiscount, same sortKey-only
 * contract: on a near-tie prefer the route that ENTERS the window along the
 * next shot's line (the pattern-play ideal the user keeps picking — wherever
 * the cue ball stops on that line, there is a shot) over one that cuts
 * across it. Small enough that the score's window math still decides any
 * real difference; never reported to the user.
 */
function alignBoost(entryDeg: number | null): number {
  if (entryDeg === null) return 1;
  return 1 + 0.04 * Math.max(0, 1 - entryDeg / 35);
}

/**
 * Order beam children: real probability wins, but when two are within 2% of
 * each other the keep-it-simple/along-the-line tie-break (sortKey) decides.
 * This 2% indifference band is a deliberate near-tie zone — it is not a strict
 * weak ordering (three children can chain a~b~c with a and c outside the
 * band), so the resulting order is approximate at band edges. That is fine
 * here: the band only ever swaps near-equal patterns, and V8's sort is
 * deterministic, so the winner stays stable across runs. Bucketing against a
 * single reference would be transitive but shifts calibrated goldens, so the
 * pairwise band stays.
 */
function compareScores(a: Pick<Node, 'score' | 'sortKey'>, b: Pick<Node, 'score' | 'sortKey'>) {
  const scale = Math.max(a.score, b.score, 1e-9);
  if (Math.abs(a.score - b.score) > 0.02 * scale) return b.score - a.score;
  return b.sortKey - a.sortKey;
}

function sortChildren(children: Node[]): void {
  children.sort(compareScores);
}

interface RouteCandidate extends RouteLanding {
  node: Node;
  proxy: number;
}

// Keep backward surfaces and screening centered. Reprice the pot before
// proposing Routes so that a better leave must pay for a smaller margin.
function pocketAlternatives(node: Node, obstacles: Vec[], skill: SkillProfile): Node[] {
  const { pending: p } = node;
  // Skip small shifts the player cannot resolve through the ordinary
  // object-ball direction error, especially on long or shallow pots.
  const lateral = CHEAT_OFFSET * dot(p.g.aim, p.pocket.facing);
  if (lateral < p.g.dBallPocket * skill.throwSigma) return [];
  const alternatives: Node[] = [];
  for (const offset of [-CHEAT_OFFSET, CHEAT_OFFSET]) {
    const pocket = aimAt(p.pocket, offset);
    const zc = zoneContext(p.ball.pos, pocket, obstacles);
    const potProb = zoneValue(p.cuePos, zc, skill);
    if (!potProb) continue;
    const g = shotGeometry(p.cuePos, p.ball.pos, pocket);
    if (!g) continue;
    const ratio = potProb / p.potProb;
    const factor = p.fromHand ? ratio : Math.min(1, ratio);
    alternatives.push({
      ...node, score: node.score * factor, sortKey: node.sortKey * factor,
      pending: { ...p, g, pocket, potProb },
    });
  }
  return alternatives;
}

export function expandNodes(
  nodes: Node[],
  balls: Ball[],
  m: number,
  surfaces: (ValueSurface | null)[],
  skill: SkillProfile,
  mode: SearchMode = 'full',
  targets = zoneTargets(balls, m, surfaces, skill, mode),
): Node[] {
  const { obstacles: laterPos } = zoneInputsForBall(balls, m, surfaces);
  return expandToTargets(nodes, balls[m], laterPos, targets, skill, mode);
}

function expandPass(
  nodes: Node[],
  nextBall: Ball,
  laterPos: Vec[],
  targets: ZoneTarget[],
  skill: SkillProfile,
  lenient: boolean,
  mode: SearchMode,
): Node[] {
  const obstacles = [nextBall.pos, ...laterPos];
  const candidates: RouteCandidate[] = [];
  function propose(node: Node) {
    let best = 0;
    for (const l of routeCandidates(node.pending.g, obstacles, targets, skill, lenient, mode)) {
      const proxy = node.score * l.merit;
      candidates.push({ ...l, node, proxy });
      best = Math.max(best, proxy);
    }
    return best;
  }
  const parents = nodes.map(node => ({ node, best: propose(node) }));
  if (mode === 'full') {
    // Sample both sides of the mouth for the leading distinct parent
    // shots. A fixed cue has few parents, including straight shots with
    // no useful exit through center.
    if (parents.length > CHEAT_NODES) parents.sort((a, b) => b.best - a.best);
    for (const { node } of parents.slice(0, CHEAT_NODES)) {
      for (const alternative of pocketAlternatives(node, obstacles, skill)) propose(alternative);
    }
  }
  candidates.sort((a, b) => b.proxy - a.proxy);

  const children: Node[] = [];
  for (const c of candidates.slice(0, mode !== 'full' ? SCREEN_EVAL_CAP : EVAL_CAP)) {
    const p = c.node.pending;
    const leaveValue = mode === 'full'
      ? recoveryValue(c.landing, c.zc, targets, skill)
      : (leave: Vec) => zoneValue(leave, c.zc, skill, 'require');
    const result = evaluateRoute(p.g, c, obstacles, skill, p.fromHand, leaveValue);
    if (result.factor <= 0.01) continue;
    const gNext = shotGeometry(c.landing, nextBall.pos, c.nextPocket);
    if (!gNext) continue;
    // Pot-only: the next shot's reported pot % must not carry the onward gate.
    const potNext = zoneValue(c.landing, c.zcPot, skill);
    if (potNext <= 0) continue;

    const shot: PlannedShot = {
      ball: p.ball,
      pocket: p.pocket,
      cuePos: p.cuePos,
      ghost: c.g.ghost,
      cutDeg: (c.g.cut * 180) / Math.PI,
      potProb: result.pot,
      type: c.type,
      stroke: c.stroke,
      sidespin: c.sidespin,
      path: c.path,
      landing: c.landing,
      rails: c.rails,
      travel: c.travel,
      eNext: result.position,
      windowRef: c.windowRef,
      zoneLen: c.zoneLen,
      entryDeg: c.entryDeg,
      zone: null,
      explanation: '',
    };
    children.push({
      score: c.node.score * result.factor,
      sortKey:
        c.node.sortKey * result.factor *
        complexityDiscount(c.type, c.rails, c.travel) * alignBoost(c.entryDeg),
      done: [...c.node.done, shot],
      pending: {
        ball: nextBall,
        pocket: c.nextPocket,
        cuePos: c.landing,
        g: gNext,
        potProb: potNext,
        fromHand: false,
      },
    });
  }
  sortChildren(children);
  if (mode !== 'full') return children.slice(0, SCREEN_BEAM);
  if (children.length <= BEAM) return children;

  // Several spin amounts can reach almost the same leave. Give distinct
  // next shots space first, then fill spare places with nearby alternatives.
  const beam: Node[] = [];
  const nearby: Node[] = [];
  for (const child of children) {
    const { pocket, cuePos } = child.pending;
    if (beam.some(({ pending }) =>
      pending.pocket === pocket && dist(pending.cuePos, cuePos) < BALL_R
    )) {
      nearby.push(child);
    } else {
      beam.push(child);
      if (beam.length === BEAM) break;
    }
  }
  return beam.concat(nearby.slice(0, BEAM - beam.length));
}


/**
 * Show the window for the planned continuation. Sampled recoveries may
 * use other pockets. Measure the path against the pocket shown, including
 * cases where the safest finish differs from the original proposal.
 */
function resolveShotZones(
  shots: PlannedShot[],
  balls: Ball[],
  firstBallIndex: number,
  skill: SkillProfile,
  surfaces: (ValueSurface | null)[],
): void {
  for (let i = 0; i + 1 < shots.length; i++) {
    const shot = shots[i];
    const next = shots[i + 1];
    const { obstacles, gate } = zoneInputsForBall(balls, firstBallIndex + i + 1, surfaces);
    const zc = zoneContext(next.ball.pos, next.pocket, obstacles, [], gate);
    const impact = contactAt(next.stroke, dist(next.cuePos, next.ghost));
    if (impact && next.type) {
      zc.potStroke = { type: next.type, sidespin: next.sidespin, hit: rollingEnergy(impact.speed) };
      // The interval used an estimated pot. Keep its landing inside the
      // window when the selected stroke changes the cut or the pocket pace.
      const landing = zoneValue(next.cuePos, zc, skill);
      shot.windowRef = dist(next.pocket.target, next.pocket.center) > 0
        ? landing : Math.min(shot.windowRef ?? Infinity, landing / ZONE_RELATIVE);
    }
    shot.zone = zc;
    if (!shot.path || shot.zoneLen === null) continue;
    const bar = zoneBar(zc, skill, 0, shot.windowRef ?? Infinity);
    // Keep the in-window run the cue ball ends in.
    let run = 0;
    let runEntryDir: Vec | null = null;
    let inside = false;
    for (let j = 0; j + 1 < shot.path.length; j++) {
      const a = shot.path[j];
      const b = shot.path[j + 1];
      const segLen = dist(a, b);
      if (segLen < 1e-9) continue;
      const d = norm(sub(b, a));
      for (let t = 0; t <= segLen; t += WALK_STEP) {
        if (zoneValue(add(a, scale(d, t)), zc, skill) >= bar) {
          if (!inside) {
            run = 0;
            runEntryDir = d;
            inside = true;
          }
          run += Math.min(WALK_STEP, segLen - t);
        } else {
          inside = false;
        }
      }
    }
    // The final sample can fall short of the landing. A change of pocket
    // can put only that last fraction of a step in the selected window.
    const end = shot.path.at(-1)!;
    if (zoneValue(end, zc, skill) < bar) {
      shot.zoneLen = null;
      shot.entryDeg = null;
      continue;
    }
    if (!inside) {
      const start = shot.path.at(-2)!;
      run = dist(start, end) % WALK_STEP;
      runEntryDir = norm(sub(end, start));
    }
    shot.zoneLen = run;
    shot.entryDeg = runEntryDir && lineAngleDeg(runEntryDir, zc);
  }
}

function finalize(
  nodes: Node[],
  balls: Ball[],
  firstBallIndex: number,
  skill: SkillProfile,
  surfaces: (ValueSurface | null)[],
  explainFirstAsHand = true,
  mode: SearchMode = 'full',
): Pattern | null {
  // The full beam priced the best finish from each sampled leave. Screening
  // only priced the intended pocket and still needs the safety adjustment.
  let best: (Pattern & { sortKey: number }) | null = null;
  for (const node of nodes) {
    const p = node.pending;
    if (!p.fromHand && best && node.score < best.score * 0.98) continue;
    const screened = mode !== 'full' && !p.fromHand;
    const safe = finalSafetyRoute(p.cuePos, p.ball.pos, skill, p.fromHand,
      screened ? p.pocket : undefined);
    if (!safe) continue;
    let score = p.fromHand ? safe.value : node.score;
    if (screened) {
      const soft = potProbability(safe.g, safe.pocket, skill);
      score *= Math.min(1, safe.potProb / soft) * safe.noScratch;
    }
    const sortKey = p.fromHand ? score : node.sortKey * score / node.score;
    if (best && compareScores({ score, sortKey }, best) >= 0) continue;
    const last: PlannedShot = {
      ball: p.ball,
      cuePos: p.cuePos,
      eNext: null,
      windowRef: null,
      zoneLen: null,
      entryDeg: null,
      zone: null,
      explanation: '',
      pocket: safe.pocket,
      ghost: safe.g.ghost,
      cutDeg: (safe.g.cut * 180) / Math.PI,
      potProb: safe.potProb,
      type: safe.type,
      stroke: safe.stroke,
      sidespin: safe.sidespin,
      path: safe.path,
      landing: safe.landing,
      rails: safe.rails,
      travel: safe.travel,
    };
    const shots = [...node.done, last];
    if (!p.fromHand && safe.pocket !== p.pocket) {
      // The interval peak belongs to the original pocket. Anchor the new
      // window at the planned landing when the safer finish changes pocket.
      const zone = zoneContext(p.ball.pos, safe.pocket, []);
      shots[shots.length - 2].windowRef = zoneValue(p.cuePos, zone, skill);
    }
    best = { shots, score, sortKey };
  }
  if (!best) return null;
  const { shots, score } = best;
  if (mode !== 'full') return { shots, score };
  resolveShotZones(shots, balls, firstBallIndex, skill, surfaces);
  for (let i = 0; i < shots.length; i++) {
    shots[i].explanation = explainShot(
      shots[i],
      shots[i + 1] ?? null,
      i === 0 && explainFirstAsHand,
      skill,
    );
  }
  return { shots, score };
}

function fixedCueNodes(
  layout: Layout,
  startIndex: number,
  cuePos: Vec,
  surfaces: (ValueSurface | null)[],
  skill: SkillProfile,
  fromHand: boolean,
): Node[] {
  const ball = layout.balls[startIndex];
  const { obstacles } = zoneInputsForBall(layout.balls, startIndex, surfaces);
  const nodes: Node[] = [];
  for (const pocket of POCKETS) {
    const zc = zoneContext(ball.pos, pocket, obstacles);
    if (!zc.ballPathClear) continue;
    const potProb = zoneValue(cuePos, zc, skill);
    if (potProb <= 0) continue;
    const g = shotGeometry(cuePos, ball.pos, pocket);
    if (!g) continue;
    nodes.push({
      score: potProb,
      sortKey: potProb,
      done: [],
      pending: { ball, pocket, cuePos, g, potProb, fromHand },
    });
  }
  sortChildren(nodes);
  return nodes;
}

function expandToTargets(
  nodes: Node[],
  nextBall: Ball,
  laterPos: Vec[],
  targets: ZoneTarget[],
  skill: SkillProfile,
  mode: SearchMode = 'full',
): Node[] {
  for (const lenient of [false, true]) {
    const children = expandPass(nodes, nextBall, laterPos, targets, skill, lenient, mode);
    if (children.length > 0 || lenient) return children;
  }
  return [];
}

export function solveFromCue(
  layout: Layout,
  skill: SkillProfile,
  startIndex: number,
  cuePos: Vec,
  surfaces: (ValueSurface | null)[] = surfacesForLayout(layout, skill),
): Pattern | null {
  if (startIndex < 0 || startIndex >= layout.balls.length) return null;
  let nodes = fixedCueNodes(layout, startIndex, cuePos, surfaces, skill, true);
  if (nodes.length === 0) return null;
  for (let k = startIndex + 1; k < layout.balls.length; k++) {
    nodes = expandNodes(nodes, layout.balls, k, surfaces, skill);
    if (nodes.length === 0) return null;
  }
  return finalize(nodes, layout.balls, startIndex, skill, surfaces, startIndex === 0);
}

export function previewLegFromCue(
  layout: Layout,
  skill: SkillProfile,
  startIndex: number,
  cuePos: Vec,
  targetZone: ZoneContext,
): PlannedShot | null {
  if (startIndex < 0 || startIndex + 1 >= layout.balls.length) return null;
  const surfaces = surfacesForLayout(layout, skill);
  const nodes = fixedCueNodes(layout, startIndex, cuePos, surfaces, skill, true);
  if (nodes.length === 0) return null;
  const nextBall = layout.balls[startIndex + 1];
  const target: ZoneTarget = {
    pocket: targetZone.pocket,
    zc: targetZone,
    zcPot: zoneContext(targetZone.ball, targetZone.pocket, targetZone.obstacles),
  };
  const children = expandToTargets(nodes, nextBall, targetZone.obstacles, [target], skill);
  const best = children[0]?.done[0] ?? null;
  if (!best) return null;
  best.zone = targetZone;
  return best;
}

/** Full search, with an optional score floor for generation's best-so-far cutoff. */
export function solve(layout: Layout, skill: SkillProfile, minimumScore = 0): Pattern | null {
  // Backward pass first (value.ts): V_k surfaces from the 9 down, so every
  // zone the forward beam search measures against already carries the chain
  // of requirements of the balls after it.
  const surfaces = surfacesForLayout(layout, skill);
  return searchLayout(layout, skill, surfaces, 'full', minimumScore);
}

/** Cheap ordering hint. Coarse grids stay outside the full-solve surface cache. */
export function screenLayout(
  layout: Layout, skill: SkillProfile, mode: 'screen' | 'screenSpin' = 'screen',
): number {
  const surfaces = buildSurfaces(layout.balls, skill, SCREEN_GRID_STEP, mode);
  return searchLayout(layout, skill, surfaces, mode, 0)?.score ?? 0;
}

function searchLayout(
  layout: Layout,
  skill: SkillProfile,
  surfaces: (ValueSurface | null)[],
  mode: SearchMode,
  minimumScore: number,
): Pattern | null {
  // Ball-in-hand placement may be engineered against the SECOND ball's shot
  // lines (shotline-aligned seeds): hand the next zone targets to the seeder.
  const nextTargets =
    layout.balls.length > 1 ? zoneTargets(layout.balls, 1, surfaces, skill, mode) : [];
  let nodes = initialNodes(layout, skill, surfaces, nextTargets, mode);
  if (nodes.length === 0) return null;
  for (let k = 1; k < layout.balls.length; k++) {
    nodes = expandNodes(nodes, layout.balls, k, surfaces, skill, mode, k === 1 ? nextTargets : undefined);
    // Each later leg is a conditional probability bounded by one.
    if (nodes.length === 0 || nodes.every(node => node.score < minimumScore)) return null;
  }
  const pattern = finalize(nodes, layout.balls, 0, skill, surfaces, true, mode);
  return pattern && pattern.score >= minimumScore ? pattern : null;
}
