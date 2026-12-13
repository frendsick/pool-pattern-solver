import { generatePuzzle } from './generator';
import type { GeneratedPuzzle } from './generator';
import { dist, Vec } from './geometry';
import { clampCuePosition } from './interaction';
import { originWindowForStep } from './scene';
import { SKILL_PROFILES } from './skill';
import type { SkillLevel, SkillProfile } from './skill';
import { solve, solveFromCue } from './solver';
import type { Pattern } from './solver';
import type { Layout } from './table';
import { restoreSurfaces, surfacesForLayout, zoneInputsForBall } from './value';
import type { ValueSurfaceData } from './value';

export interface CuePlacement {
  index: number;
  cue: Vec;
}

export type GenerationRequest =
  | { skill: SkillLevel; seed: number; ballCount: number; generated: SkillLevel }
  | { skill: SkillLevel; layout: Layout; placements: CuePlacement[] };

interface SolvedPuzzle extends GeneratedPuzzle {
  placed?: Pattern;
}

export interface PuzzleMessage {
  puzzle: SolvedPuzzle;
  surfaces: (ValueSurfaceData | null)[];
}

function placeCue(
  layout: Layout,
  skill: SkillProfile,
  current: Pattern,
  { index, cue }: CuePlacement,
): Pattern | null {
  const suffix = solveFromCue(layout, skill, index, cue);
  if (!suffix || suffix.score <= 0) return null;
  if (index === 0) return suffix;
  // Keep the earlier shots and replace only the probability of the continuation.
  const base = solveFromCue(layout, skill, index, current.shots[index].cuePos);
  const prefix = base && base.score > 0 ? current.score / base.score : 1;
  return {
    shots: [...current.shots.slice(0, index), ...suffix.shots],
    score: Math.max(0, Math.min(1, prefix * suffix.score)),
  };
}

function replayPlacements(
  puzzle: GeneratedPuzzle,
  skill: SkillProfile,
  placements: CuePlacement[],
): Pattern | null {
  let current = puzzle.pattern;
  for (const placement of placements) {
    // A new Route can move the Position Window away from an Alternative Leave.
    // Keep the exact choice or reject the switch. Only Ball in Hand is free.
    if (placement.index > 0) {
      const window = originWindowForStep(current, placement.index + 2, skill);
      if (!window.length) return null;
      const clamped = clampCuePosition(placement.cue, window, puzzle.layout.balls.slice(placement.index));
      if (dist(clamped, placement.cue) > 1e-6) return null;
    }
    const placed = placeCue(puzzle.layout, skill, current, placement);
    if (!placed) return null;
    current = placed;
  }
  return current;
}

export function editCue(
  puzzle: GeneratedPuzzle,
  skill: SkillProfile,
  current: Pattern,
  placements: CuePlacement[],
  placement: CuePlacement,
): { pattern: Pattern; placements: CuePlacement[] } | null {
  const retained = placements.filter((p) => p.index < placement.index);
  // When revisiting a shot, the active score includes the leaves we discard.
  // Rebuild just the retained choices before pricing the replacement.
  const base = placement.index > 0 && retained.length < placements.length
    ? replayPlacements(puzzle, skill, retained)
    : current;
  if (!base) return null;
  const pattern = placeCue(puzzle.layout, skill, base, placement);
  return pattern && { pattern, placements: [...retained, placement] };
}

export function solveRequest(request: GenerationRequest): PuzzleMessage | null {
  const skill = SKILL_PROFILES[request.skill];
  let layout: Layout;
  if ('layout' in request) {
    layout = request.layout;
  } else {
    // The same seed can pass generation on different attempts for different players.
    const puzzle = generatePuzzle(request.seed, request.ballCount, SKILL_PROFILES[request.generated]);
    if (!puzzle) return null;
    if (request.generated === request.skill) return packPuzzle(puzzle, skill);
    layout = puzzle.layout;
  }
  const pattern = solve(layout, skill);
  if (!pattern) return null;
  const puzzle: SolvedPuzzle = { layout, pattern };
  if ('placements' in request && request.placements.length) {
    const placed = replayPlacements(puzzle, skill, request.placements);
    if (!placed) return null;
    puzzle.placed = placed;
  }
  return packPuzzle(puzzle, skill);
}

function packPattern(pattern: Pattern): Pattern {
  return {
    ...pattern,
    shots: pattern.shots.map((shot) => ({
      ...shot,
      zone: shot.zone ? { ...shot.zone, nextValue: undefined } : null,
    })),
  };
}

/** Send resolved zones and their grids, omitting only the lookup functions. */
export function packPuzzle(puzzle: SolvedPuzzle, skill: SkillProfile): PuzzleMessage {
  return {
    puzzle: {
      layout: puzzle.layout,
      pattern: packPattern(puzzle.pattern),
      placed: puzzle.placed && packPattern(puzzle.placed),
    },
    surfaces: surfacesForLayout(puzzle.layout, skill).map((surface) => {
      if (!surface) return null;
      const { at, ...data } = surface;
      return data;
    }),
  };
}

/** Restore gates without repeating the backward pass or changing resolved zones. */
export function unpackPuzzle(
  { puzzle, surfaces: data }: PuzzleMessage,
  skill: SkillProfile,
): SolvedPuzzle {
  const surfaces = restoreSurfaces(puzzle.layout, skill, data);
  for (const pattern of [puzzle.pattern, puzzle.placed]) {
    pattern?.shots.forEach((shot, index) => {
      if (shot.zone) {
        shot.zone.nextValue = zoneInputsForBall(puzzle.layout.balls, index + 1, surfaces).gate;
      }
    });
  }
  return puzzle;
}
