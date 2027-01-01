import { editCue, type Continuation, type CuePlacement } from './continuation';
import { generatePuzzle } from './generator';
import type { GeneratedPuzzle } from './generator';
import { dist } from './geometry';
import { clampCuePosition } from './interaction';
import { originWindowForStep } from './scene';
import { SKILL_PROFILES } from './skill';
import type { SkillLevel, SkillProfile } from './skill';
import { solve } from './solver';
import type { Pattern } from './solver';
import type { Layout } from './table';
import { restoreSurfaces, surfacesForLayout, zoneInputsForBall } from './value';
import type { ValueSurfaceData } from './value';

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

export type GenerationResult = PuzzleMessage | 'incompatible-placement' | 'unsolved';

function replayPlacements(
  puzzle: GeneratedPuzzle,
  skill: SkillProfile,
  placements: CuePlacement[],
): Pattern | null {
  let current: Continuation = { pattern: puzzle.pattern, placements: [] };
  for (const placement of placements) {
    // A new Route can move the Position Window away from an Alternative Leave.
    // Keep the exact choice or reject the switch. Only Ball in Hand is free.
    if (placement.index > 0) {
      const window = originWindowForStep(current.pattern, placement.index + 2, skill);
      if (!window.length) return null;
      const clamped = clampCuePosition(placement.cue, window, puzzle.layout.balls.slice(placement.index));
      if (dist(clamped, placement.cue) > 1e-6) return null;
    }
    const placed = editCue(puzzle.layout, skill, current, placement);
    if (!placed) return null;
    current = placed;
  }
  return current.pattern;
}

export function solveRequest(request: GenerationRequest): GenerationResult {
  const skill = SKILL_PROFILES[request.skill];
  let layout: Layout;
  if ('layout' in request) {
    layout = request.layout;
  } else {
    // The same seed can pass generation on different attempts for different players.
    const puzzle = generatePuzzle(request.seed, request.ballCount, SKILL_PROFILES[request.generated]);
    if (!puzzle) return 'unsolved';
    if (request.generated === request.skill) return packPuzzle(puzzle, skill);
    layout = puzzle.layout;
  }
  const pattern = solve(layout, skill);
  if (!pattern) return 'unsolved';
  const puzzle: SolvedPuzzle = { layout, pattern };
  if ('placements' in request && request.placements.length) {
    const placed = replayPlacements(puzzle, skill, request.placements);
    if (!placed) return 'incompatible-placement';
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
