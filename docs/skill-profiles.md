# Skill Profile calibration

The [Skill Profiles](../src/skill.ts) keep the existing intermediate
estimates. Advanced and professional scale the estimated errors for
the same stroke. Run-out Probability depends on those assumptions.
The profiles have no verified correspondence to player ratings.

## Measurements

[Pan, Komar, and Kong](https://link.springer.com/article/10.1186/s13102-021-00237-9)
measured 31 male 9-ball players over 10 valid trials per drill. The first
three rows below give the group mean of each player's standard deviation
in centimetres (Table 3). The draw row gives the mean absolute error in
centimetres (Table 2).

| Drill | Recreational | University team | National team |
| --- | ---: | ---: | ---: |
| Cue alignment after a rebound | 6.6 | 4.7 | 3.1 |
| Lag distance | 52.0 | 37.6 | 33.5 |
| Angle off one cushion | 10.5 | 6.9 | 4.2 |
| Draw to target | 64.9 | 26.5 | 26.4 |

Only the angle drill separated all three groups on these measures.
The recreational players often fell short on draw. They could miss the
target consistently, so using standard deviation alone would have given
them the best draw control. The draw drill counted only successful pots.

## Assumptions

For each row, divide the university and national results by the recreational
result to estimate the advanced and professional error multipliers.
This assumes a similar relative improvement across the trainer's three
levels. The study measured where balls finished. It did not isolate the
sources of error or measure pot probabilities for specific cuts.

- Cue alignment scales aim error, residual throw error, and the departure
  angle error used in Route search. The cut limits stay the same.
- Lag distance scales launch speed error and vertical tip error. It also
  scales the travel estimates and stop drift used in search.
- The one-cushion result estimates horizontal tip error and the risk of
  failing to deliver Sidespin. The study did not test Sidespin separately.
  The solver traces the resulting changes in contact and rebound for each
  sampled stroke. All players face the same uncertainty in table response.
- The draw ratio scales the chance of failing to deliver draw. For example,
  at the reference distance the estimated failure rate falls from 15% to
  about 6% for both stronger profiles. Speed and tip errors still affect
  where the cue ball stops on a clean draw.

## Checking the estimates

Run `npm test -- tests/skill-profiles.test.ts` to compare fixed strokes.
On the long pot, the model gives about 44%, 59%, and 78% in order of
increasing skill. The other drills compare how often the cue ball finishes
near the target after a successful pot. These results check the model's
behavior. Validating the percentages would require repeated attempts at
the same shots with the intended leaves recorded.

Use the [professional Pattern benchmark](./pattern-benchmark.md) to compare
pockets, cushion contacts, and leaves. A match recording shows the Route
a player took once. It cannot establish how often the player could repeat it.
