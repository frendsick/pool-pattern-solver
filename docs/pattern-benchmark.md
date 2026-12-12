# Comparing 8 and 9 Patterns

Run `npm ci` once, then `npx vite-node scripts/benchmark-patterns.ts` from
the repository root. Compare revisions with the same
[fixtures](../scripts/pattern-cases.ts). Each fixes the balls in inches from
the bottom left. The solver uses the intermediate profile. No Layout
generation or network access is involved.

A match requires both pockets, the ordered cue-ball cushions after the 8,
and a leave within the specified radius. Any one complete listed Route
qualifies. A missing Pattern counts as a miss. The last shot ends the rack,
so only its pocket matters. L, R, B and T mean left, right, bottom and top.
For pockets the first letter is top or bottom and S means side.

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

The observed leave stands in for intent. We allow one diamond (12.5 inches)
around it and score only the observed cushion sequence and pockets. This
tolerance is a benchmark choice. The tracks establish neither the intended
spin nor which alternatives the player would accept.

## Instruction and player feedback

The two Ball in Hand exercises apply [Dr. Dave's stop shot lesson](https://drdavepoolinfo.com/faq/stun/stop/)
to constructed Layouts. Stop within one ball diameter of contact without a
cushion. In *Either corner*, either bottom corner on the 8 leaves the 9
for the top side. In *Stop for 9*, play BR then TR.

The [one-rail preference](https://github.com/frendsick/pool-pattern-solver/issues/46)
and [distance comparison](https://github.com/frendsick/pool-pattern-solver/issues/47)
use constructed positions. On the first, play BR with right spin off the
right cushion to within 10 inches of (33, 36) for BS. On the other two,
play BR off the same cushion to within 8 inches of (50, 38) for TR. Allow
moderate or firm right spin on the first two and light right spin from
40 inches. These targets translate feedback into examples. They do not
measure how often professionals use english.

## Baseline at `626f354`

The solver matched **3 of 7** professional Patterns, **1 of 2** exercises
and **3 of 3** player examples. A disagreement can be a playable alternative.

- In Shaw 19 both pockets agreed. One cushion instead of two put the cue
  4.3 inches from the recorded leave.
- In Gomez 10 the solver went off the left cushion for BL on the 9.
  Gomez left BS without a cushion. The leaves differ by 23.8 inches.
- In Filler 5 and Lechner 8 the solver agreed on the pockets and cushions.
  The leaves differed by 14.0 and 13.6 inches, just outside the tolerance.
- In *Either corner* the solver preferred follow into position from BS.
