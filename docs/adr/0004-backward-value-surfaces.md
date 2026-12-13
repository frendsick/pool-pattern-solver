# Backward value surfaces for onward control

Position Zones are gated on onward control computed by backward induction from the 9. For each ball k of a Layout, a value surface V_k rasterizes over the table (1.5″ grid, bilinear lookup) how good a cue position is for shooting ball k, including the pot of ball k discounted by onward control measured against V_{k+1}, down to the pot-only surface of the 9. The zone of ball k−1 gates against V_k, so the window drawn for the 7 already excludes spots from which the 8 is pottable but only into 8-on-9 dead positions. This replaces the previous one-ball-deep gate (zones of ball k+1 gated by the *pot-only* zones of ball k+2), which matched a player's thinking only two balls out. Players plan position requirements from the last ball backward, and full racks (9 balls) make the difference material.

We rejected recursive on-demand gating (each `onwardControl` probing a gated next zone, recursively): the per-level fan-out of exit-line samples multiplies cost ~100× per ball of depth. The surfaces invert that. They are built once per Layout, last ball first, with each level reading the previous as a grid lookup. They are pattern-independent, so the beam search, the landing-spread quadrature and the renderer all share them (`surfacesForLayout` cache). `bestNextValue` becomes a single array read instead of a loop of full zone evaluations, which made solving *faster* than before despite the deeper gate (full 9-ball rack ≈ 450 ms cold, surfaces ≈ 110 ms of that).

Each surface is normalized to its own peak before use as a gate target: chained values are products and shrink with rack depth, so the absolute CONTROL_SAT bar would drown the signal on long racks. The gate thus reads "can the cue ball reach a spot worth ≥ 60% of the best still available for the rest of the rack". This follows the same relative-to-best philosophy as ZONE_RELATIVE.

## Original consequences

- The gate is a feasibility prior, not a maximizer: it saturates, so it must only filter dead futures and never *rank* near-tied candidates. Ranking the ball-in-hand placements by gated value regressed the side-hanger golden (the rigid straight-in stop placement outranked the angled placement that flows to the next ball, and the exact eNext search never saw the angled seed). `initialNodes` keeps pot-only ranking and uses the gate only to discard placements whose rest-of-rack value is zero.
- The reported score is untouched (ADR-0002): P(pot) factors stay pot-only, and the future is still measured exactly by the eNext chain. Surfaces only shape which zones, bars and candidates the search and renderer see.
- Bilinear interpolation smears `zoneValue`'s hard zeros (ball shadows, clearance rings) by under a grid cell. The error enters only at gate depth ≥ 2. The immediate next zone is always measured with exact `zoneValue`, so far-future requirements are coarse, which matches how fuzzy they really are.
- A dead surface (ball pottable from nowhere) gates the level above as "no gate" rather than zeroing it, so the failure surfaces at the dead ball's own zone targets, exactly where it did before.
- Surfaces depend only on Layout and forced ball order, so `generatePuzzle`'s solve-to-validate retries rebuild them per candidate layout. At ~110 ms per 9-ball build this is a real share of generation cost. Coarsening the grid is the lever if generation ever needs to be faster.

## Amendment for [#53](https://github.com/frendsick/pool-pattern-solver/issues/53)

The feasibility gate still filters Ball in Hand placements. Full search
also reads the surfaces to compare recoveries after a speed or aim error.
This estimate can change the relative value of two Routes. The beam
prices the planned next stroke separately, as described in
[ADR-0002](./0002-run-out-probability-as-pattern-score.md).

## Amendment for [#54](https://github.com/frendsick/pool-pattern-solver/issues/54)

A change of Skill Profile can change which shots are feasible even when
the balls stay in place. Rebuild the surfaces for the new profile from
the 9 backward. The solver, renderer, and Alternative Leaves can then
share them until the Layout or profile changes.
