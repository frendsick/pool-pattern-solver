# Comparing 8 and 9 Patterns

Run `npm ci` once, then `npx vite-node scripts/benchmark-patterns.ts` from
the repository root. Compare revisions with the same
[fixtures](../scripts/pattern-cases.ts). Each fixes the balls in inches from
the bottom left. The report repeats the same cases for each
[Skill Profile](./skill-profiles.md). It uses the recorded cue position or
Ball in Hand as specified below. It runs offline without generating Layouts.

Read the three sections separately. Only the controlled exercises have an
acceptance count. A single professional runout establishes which Route the
player took, without telling us what else would have worked. Player examples
show how a preference affects a recommendation.

For each match, compare both pockets, the ordered cue-ball cushions on the
8, and the distance between the planned and recorded leaves. L, R, B and T
mean left, right, bottom and top. In pocket names the first letter is top
or bottom and S means side.

## Professional matches

[Zhang et al.](https://zhengwang125.github.io/paper/SDM_Supplementary.pdf)
track moving balls. A single strike usually omits the stationary balls.
The separate post-break Layouts do not resolve later positions. We can
estimate an 8 and 9 Layout from consecutive strikes at the end of a run.

These examples come from the [2019 International 9-Ball Open files](https://drive.google.com/drive/folders/1V4yPsIZokWjOw-XOCGW83-O0SEfhJWjl).
Each link opens the round with both sets of XML tracks. Times identify the
first cue sample on the 8. The pockets follow the object-ball tracks. The
cushions follow the changes of direction near a rail. The leave is the
first cue sample on the 9.

| Round | Time | 8 then 9 | Cushions | Leave (in) |
| --- | --- | --- | --- | --- |
| [Joshua Filler 5](https://drive.google.com/drive/folders/1XxPvlKGhb7V_CXzZZzBNWNNsrOqwbtGF) | 24:20.36 | TR, TL | None | 60.45, 31.57 |
| [Joshua Filler 11](https://drive.google.com/drive/folders/1iibMfbAiSDkimWrBHxhOmd9npbWXi7Wv) | 44:05.04 | BL, BL | None | 31.27, 31.86 |
| [Roberto Gomez 8](https://drive.google.com/drive/folders/1qkmJ1NNlpmFmV1bl6MJ6lAEnQqqkqPY0) | 44:16.26 | BR, BL | None | 46.74, 32.15 |
| [Roberto Gomez 10](https://drive.google.com/drive/folders/1ELMTFL7BPh__8DhIUdQDt7Cxxe-rW0Ca) | 54:00.11 | TL, BS | None | 15.49, 33.48 |
| [Maximilian Lechner 1](https://drive.google.com/drive/folders/1pcRJR5TGu9xaGZMae4h2k1LW4idI7ZO5) | 7:17.54 | BR, TL | None | 47.20, 15.38 |
| [Maximilian Lechner 8](https://drive.google.com/drive/folders/1MOghbRSNpvuFtgekp0yqlWDIjV5ZOwiz) | 56:19.18 | BR, TL | None | 34.33, 12.49 |
| [Jayson Shaw 19](https://drive.google.com/drive/folders/1jG4eHRXBx4GuskrhDKjf5vmbntcMF_E5) | 1:31:49.18 | BL, BL | Left, top | 40.91, 38.44 |

Use rows marked clear in `Variables.xlsx` whose pot order ends in 8, 9.
For these vertical views, rotate the [normalized table](https://zhengwang125.github.io/paper/TKDD2024.pdf#page=8)
clockwise with `(x, y) = (rawY / 2, 50 - rawX / 2)`. Take the first cue and
8 samples from the 8 strike. Use the first 9 sample from the next strike,
assuming the 9 stayed put. Reject pairs where the cue positions between
strikes differ by more than one ball diameter (2.25 inches). Omit unclear
rebounds such as Gomez 9. Tracking and camera errors remain. The decimals
preserve the input for repeat runs.

The tracks establish neither the intended spin nor which alternatives the
player would accept. Keep all seven as observations. For example, on
`7b9ee3c` the solver took one cushion in Shaw 19 and finished 4.3 inches
from the recorded two-cushion leave. Filler 5 differed by 14 inches despite
a shorter, straighter pot on the 9. Neither distance settles which Route is
better. Gomez 10 also raises a [cue clearance question](https://github.com/frendsick/pool-pattern-solver/issues/62).

## Comparing Skill Profiles

On Gomez 10 the intermediate and advanced profiles send the 9 to BL.
The professional profile sends it to BS, as Gomez did. All three take
a left cushion on the 8 where Gomez went directly. On Lechner 8 all
three choose the side pocket for the 8 despite Lechner's corner pot.

These comparisons show how the estimated cost of a shot affects the
plan. The tracks give us one outcome per Layout. Estimating execution
error requires repeated attempts at the same target.

## Controlled exercises

Apply [Dr. Dave's stop shot lesson](https://drdavepoolinfo.com/faq/stun/stop/)
when the cue ball at contact already gives a straight or nearly straight 9.
Taking a cushion or moving well away from contact introduces extra speed
control for little gain. Accept any stroke that stays within one ball
diameter of contact without a cushion and leaves at most a 10° cut.
These bounds describe these two drills only.

- **Straightened Lechner 8** keeps the two object balls and the initial
  cue-to-8 distance. Move the cue onto the exact line to BR. The original
  roughly 0.1° cut stays in the match table. On the adjusted Layout the cue
  can stop for a 2.4° cut to TL. This separates position choice from how
  the model handles small cuts. The [jaw model](./solver-guide.md)
  can favor the closer side pocket over this long corner pot. The report
  still counts a departure from the line as a missed target. The test
  checks the straight corner option separately and requires a different
  pocket to improve the estimated run-out beyond the tie band.
- **Ball in Hand** puts the 8 at (70, 15) and the 9 at (84, 33). A straight
  shot to BR leaves the 9 almost straight to TR. The solver chooses the
  opening placement.

Both drills passed on the baseline. Add a golden check only when there
is a clear disadvantage to the alternative. Allow different strokes that
achieve the same positional goal. The symmetric *Either corner* exercise
had several reasonable continuations, including the side pocket, so it
does not qualify.

## Player preferences

The [one-rail preference](https://github.com/frendsick/pool-pattern-solver/issues/46)
and [distance comparison](https://github.com/frendsick/pool-pattern-solver/issues/47)
use constructed positions. Compare a right-spin rebound for the bottom
side with the natural two-cushion option. On the second Layout, compare
10 and 40 inches to contact on the same line. Read the amount of spin
alongside the cut on the 9. The preferred tradeoff is easier use of right
spin up close and less spin farther away. The exact amounts can change
with the physics model.
