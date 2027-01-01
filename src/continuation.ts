import { clamp, type Vec } from './geometry';
import type { SkillProfile } from './skill';
import { solveFromCue, type Pattern } from './solver';
import type { Layout } from './table';

export interface CuePlacement {
  index: number;
  cue: Vec;
}

export interface Continuation {
  pattern: Pattern;
  placements: CuePlacement[];
}

/** Apply a legal opening or a leave clamped to the drawn Position Window. */
export function editCue(
  layout: Layout,
  skill: SkillProfile,
  current: Continuation,
  placement: CuePlacement,
): Continuation | null {
  const { index, cue } = placement;
  const suffix = solveFromCue(layout, skill, index, cue);
  if (!suffix || suffix.score <= 0) return null;
  if (index === 0) return { pattern: suffix, placements: [placement] };

  // Price both continuations from an exact leave. Even on a repeat edit,
  // the retained probability comes from the active Pattern (ADR-0005).
  const { pattern, placements } = current;
  const old = solveFromCue(layout, skill, index, pattern.shots[index].cuePos);
  const prefix = old && old.score > 0 ? pattern.score / old.score : 1;
  return {
    pattern: {
      shots: [...pattern.shots.slice(0, index), ...suffix.shots],
      score: clamp(prefix * suffix.score, 0, 1),
    },
    placements: [...placements.filter(p => p.index < index), placement],
  };
}
