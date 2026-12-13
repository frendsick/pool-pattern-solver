# Run-out probability as the pattern score

A pattern is scored under a fixed intermediate Skill Profile as P(pot | cut angle, distance) × P(reach the next position zone | zone size, approach angle vs. zone axis, route length, shot type, and whether a shorter no-rail route already reaches that window). We rejected a hand-tuned weighted-penalty score: every pattern-play principle (bigger zones, coming into the line, natural angles, simplicity) maps naturally onto a probability factor, the factors compose without arbitrary weights, and the resulting number is meaningful to the user ("~78% chance to run out") and per-shot explainable in the UI.

## Consequences

- Tuning means calibrating probability curves in the Skill Profile, not rebalancing weights. Disagreements with the solver's choice are resolved by asking "is that probability estimate realistic?"
- A skill slider later is purely a Skill Profile swap. The scoring code does not change.
- One deliberate impurity: near-tied patterns (within 2% relative score) are ranked with a tiny complexity discount for shot type, rails, and travel ("keep it simple", Dr. Dave #1), because easy layouts saturate every option near 100% and pure probability cannot break the tie. Outside that band, the higher probability wins. The discount affects ranking only. The reported Run-out Probability stays pure.

## Amendment for [#52](https://github.com/frendsick/pool-pattern-solver/issues/52)

A soft draw can lose backspin before contact. Changing only the distance
after contact misses the resulting change in direction. Sample the launch
instead. Each stroke contributes its own pot probability and the position
value of its own leave. The final ball uses the probability of making the
pot and avoiding a scratch together.

The beam still follows the intended path. Keep the clean stroke and table
response estimates separate from the sampled errors. Applying the old
travel, pot pace, scratch and clearance factors again would count errors
already present in the samples.

## Amendment for [#53](https://github.com/frendsick/pool-pattern-solver/issues/53)

The player sees where the cue ball stops before choosing the next shot.
Compare pockets and onward Routes at each sampled leave. Measure the
change in the best available continuation relative to the planned
landing. Keep the pot price of the planned pocket at that landing.
Otherwise a different, easier pocket could pay for the harder shot
the beam actually plays.

On the 9 each sample already includes the pot and scratch risk. Use the
finish at the intended landing for the diagram. Simulated arrivals keep
ordinary uncertainty. A player-selected [Alternative Leave](./0005-cue-ball-drag-continuation.md)
still gives exact placement for its first shot.
