import { describe, it, expect } from 'vitest';
import { evaluateStroke } from '../src/execution';
import { shotGeometry } from '../src/shots';
import { vec, distPointSegment, Vec } from '../src/geometry';
import { Ball, Layout, BALL_R } from '../src/table';
import { INTERMEDIATE } from '../src/skill';
import { solve } from '../src/solver';

// Feedback (seed 1147167, n=4): the solver opened with a 6 -> bottom-side
// follow whose cue-ball path threaded the 9 with a 0.2" edge gap — "for most
// of the path the cue ball is blocked by the 9". A short clean follow to the
// top side reaches position for the 7 with every lane wide open and almost the
// same run-out value, so the blocked route should lose. A sampled stroke
// that clips the 9 cannot earn credit for the planned leave.
describe('blocked cue-ball routes lose to open lanes (seed 1147167)', () => {
  const layout: Layout = {
    seed: 1147167,
    balls: [
      { num: 6, pos: vec(43.1, 28.3) },
      { num: 7, pos: vec(53.3, 4.8) },
      // Shift the 8 to retain competing open and blocked routes with mouth-center aim.
      { num: 8, pos: vec(65, 23.2) },
      { num: 9, pos: vec(64.6, 12.0) },
    ],
  };

  /** Smallest edge gap from a shot's cue path to a ball it is not playing. */
  function minNonTargetGap(path: Vec[] | null, later: Ball[]): number {
    if (!path) return Infinity;
    let worst = Infinity;
    for (const b of later) {
      let d = Infinity;
      for (let k = 0; k + 1 < path.length; k++) {
        d = Math.min(d, distPointSegment(b.pos, path[k], path[k + 1]));
      }
      worst = Math.min(worst, d - 2 * BALL_R);
    }
    return worst;
  }

  it('does not thread a non-target ball when an open route exists', () => {
    const pattern = solve(layout, INTERMEDIATE);
    expect(pattern).not.toBeNull();

    // The original opening grazed the 9. Keep the wide lane on the 6.
    const [opening, ...rest] = pattern!.shots;
    expect(opening.path).not.toBeNull();
    expect(minNonTargetGap(opening.path, layout.balls.slice(1))).toBeGreaterThan(BALL_R);

    // From close to the 7 a smaller gap can still clear the 9 reliably.
    // Check the actual strokes as well as the intended line.
    for (const shot of rest) {
      const later = layout.balls.filter(b => b.num > shot.ball.num);
      expect(shot.path).not.toBeNull();
      expect(minNonTargetGap(shot.path, later)).toBeGreaterThan(BALL_R / 2);
      const g = shotGeometry(shot.cuePos, shot.ball.pos, shot.pocket, shot.ghost)!;
      const { pot, safe } = evaluateStroke(g, shot.type!, shot.sidespin, shot.stroke,
        later.map(b => b.pos), INTERMEDIATE, false);
      expect(safe / pot).toBeGreaterThan(0.95);
    }

    // Safety came nearly free: the open pattern is barely below the blocked
    // one's old 0.368 — not a collapse to some far worse line.
    expect(pattern!.score).toBeGreaterThan(0.33);
  });
});
