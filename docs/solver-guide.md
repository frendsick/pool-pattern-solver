# Solver Guide For Agents

This guide is the durable map of how the application works and where solver
decision parameters live. It is written for AI agents first, but should stay
useful to human maintainers.

Do not copy current numeric defaults into this file. Defaults drift as the
model is calibrated. Link to the owning source module and describe what each
parameter controls instead.

## Keep This Updated

When changing solver behavior, update this guide in the same change if you:

- add, remove, rename, or reinterpret a parameter that affects solver choices.
- move a decision rule between modules.
- change the meaning of a score, gate, zone, route, or generated layout.
- add a new player profile, shot type, route type, or generation mode.

Use [CONTEXT.md](../CONTEXT.md) for domain vocabulary and design rationale.
Use ADRs in [docs/adr/](./adr/) for decisions that should be preserved over
time. Use this file as the index from behavior to source.

## Application Flow

The app is a browser-based 9-ball pattern-play trainer. It generates a late
rack layout, solves a complete run-out pattern, and renders step-by-step SVG
diagrams.

The runtime flow is:

1. [src/main.ts](../src/main.ts) reads the URL hash, selected ball count, and
   selected Skill Profile.
2. [src/generator.worker.ts](../src/generator.worker.ts) runs
   [src/generator.ts](../src/generator.ts) off the main thread. It
   samples object-ball layouts and calls the solver. Larger layouts are
   screened in batches, then fully solved in estimated-quality order. Small
   layouts go directly to the full solver. A generated puzzle is accepted
   only after a complete full-search pattern is found, with fallback to the
   best sampled full-search pattern.
   [src/generation.ts](../src/generation.ts) sends the resolved pattern and
   backward grids to the UI, then restores the zone lookup functions and
   surface cache without another backward pass. A new request terminates the
   previous worker. Only the current worker can replace the displayed puzzle.
3. [src/solver.ts](../src/solver.ts) solves the forced 9-ball order. It does
   not choose ball order. It chooses ball-in-hand placement, pocket choices,
   shot types, routes, and position-zone landings.
4. [src/value.ts](../src/value.ts) builds backward value surfaces from the
   last ball toward the first, so earlier zones already encode requirements
   of the rest of the rack.
5. [src/seed.ts](../src/seed.ts) creates opening ball-in-hand candidate nodes.
6. [src/route.ts](../src/route.ts) expands each node by finding cue-ball
   routes into the next ball's gated position zone.
7. [src/solver.ts](../src/solver.ts) beam-prunes candidates, evaluates landing
   uncertainty, finalizes the best pattern, stamps each shot's resolved
   Position Zone (`resolveShotZones`, so the renderer draws the same zone the
   route was scored against), and asks [src/explain.ts](../src/explain.ts) for
   human-readable shot text.
8. [src/scene.ts](../src/scene.ts) builds render scenes for the layout,
   overview, and each shot. [src/render.ts](../src/render.ts) renders pure
   SVG.

When the player changes the Skill Profile, the worker solves the current
Layout again. It rebuilds the backward values, then reapplies any cue
placements in shot order. The app keeps the previous profile and Pattern
if the new solve fails. A new Layout uses the selected profile for both
generation and solving.

## Solver Model

The Pattern score estimates the chance of running out. Full search
samples each stroke and values the continuation from the resulting leave
only when the pot succeeds and the cue ball stays clear. Each sampled
arrival on the 9 already includes the chance of potting it safely.
The beam uses a separate sort key to favor simpler and better-aligned
Routes in near ties.

Position zones are not merely places where the next ball is pottable. They
are cue-ball positions where the next ball can be potted and the cue ball can
still be moved toward what the rest of the rack requires. The drawn zones and
route search share the same backward-gated value surfaces.

Routes use an analytic cue-ball model. A Shot Type specifies the target
spin at contact. The solver uses launch speed, approach distance, and
the available tip offset to check that the stroke can produce that spin
at the required speed. A stop requires a straight hit. Follow and draw start on the tangent and curve during sliding.
The required hit and minimum pot pace use the same slide-to-roll energy model
for both balls.

The cushion sees the speed and sidespin left after the approach, collision
and cloth travel. Friction can add sidespin even on a natural Route. Each
rebound changes the direction, speed and spin for the next leg. A fuller
hit can leave less speed for the same amount of spin. A fixed adjustment
to the mirror angle missed that difference.

The planar model assumes rolling arrival at a cushion. For an early rail
during a slide it uses the local direction and remaining roll-out energy.
The approach includes an aim correction for squirt and swerve. See the
[reference comparisons](./physics-benchmark.md) for limits on accuracy.

A scratch requires clearing the jaws and reaching the drop. The cue ball
can still rebound beside the mouth. Invalid contact positions and traces
stopped by the rail limit cannot become planned landings.

The opening shot is special because the player has ball in hand. The solver
can choose exact cue-ball placement, including placements engineered so the
first cue-ball route enters the next shot line.

## Decision Parameters

This section inventories parameters that affect solver decisions. Keep the
names and ownership current, but keep actual defaults in source only.

### Player Skill Profile

[src/skill.ts](../src/skill.ts) defines `SkillProfile` and maps the three
level names to profiles in `SKILL_PROFILES`. `calibratedProfile` scales
player errors relative to `INTERMEDIATE`. See the [calibration notes](./skill-profiles.md)
for the measurements and assumptions. Use the [Pattern benchmark](./pattern-benchmark.md)
to compare Route choices on fixed Layouts independently of those estimates.

These fields define the assumed player and affect pot probabilities, route
reliability, landing spread, and zone feasibility:

- `aimSigma`: base cue-aim direction error.
- `throwSigma` sets residual object-ball direction noise after the
  systematic throw correction. It is independent of cue-ball distance.
- `maxCut`: hard maximum makeable cut.
- `comfortCut`: cut threshold after which long cue-to-object distances are
  rejected.
- `cutSweetMax` and `cutGrowth`: gradual difficulty growth for thinner cuts.
- `thinCutMaxDist`: distance gate for very thin cuts and distance scale for
  draw difficulty.
- `launchSpeedSigma` sets the relative error in launch speed by Shot Type.
- `tipHeightSigma` and `tipSideSigma` set vertical and horizontal tip
  placement errors in ball radii. These and the launch errors are estimates.
- `speedSigma` sets approximate travel error for candidate search.
- `speedSigmaFloor`: minimum landing-distance uncertainty by shot type.
- `dirSigma`: shot-type departure-direction uncertainty.
- `railDirSigma`: added direction uncertainty per rail.
- `overBallReliability` estimates the chance of a steady bridge when the
  cue ball nearly touches a ball directly behind the stroke.
- `elevatedReliability` estimates clean delivery at the greatest playable
  cue elevation. The extra cost grows with the angle.
- `sidespinReliability`: clean execution reliability for moderate sidespin at
  the reference distance. The cost scales with tip offset.
- `sidespinReferenceDistance`: cue-to-contact distance at which the full
  execution cost applies. Shorter approaches reduce the cost in both Route
  search and onward control. The distance after contact has no effect on it.
- `sidespinRailDirSigma`: added rebound-direction uncertainty per rail for
  moderate sidespin, scaled by the chosen amount independently of approach distance.
- `drawDistFactor`: long-shot draw difficulty multiplier.
- `drawShortEase`: short-shot draw reliability easing.
- `stopDrift`: distance-dependent drift for stop shots.
- `railBrake`: cushion damping of distance error.
- `railNoise`: extra distance noise per cushion.
- `straightFollowMultiRailCut` and `straightFollowMultiRailReliability`:
  execution cost for multi-rail follow from very straight cuts.
- `positionTravelScale`: discount for cue-ball travel forced by the pot.
- `typeReliability`: clean execution reliability by shot type.
- `drawRailRoom`: first-rail room needed for draw and touch-of-low.
- `handDirEase` reduces tip placement error on the first shot from Ball in
  Hand or an exact Alternative Leave. Pot aim retains its usual uncertainty.
- `hitComfort` and `hitMax`: hit-power comfort range and hard ceiling, in
  equivalent rolling inches. The power price uses impact energy. The ceiling
  also limits launch energy before cloth losses.

`potProbability` estimates a pot for candidate search and Position Windows.
`pocketMargin` applies the cut limits and returns the angular margins on
each side of the selected aim at the requested object-ball pace.

[src/execution.ts](../src/execution.ts) owns the joint probability estimate.
`evaluateStroke` uses deterministic samples of aim, launch speed and both
tip offsets. The aim nodes concentrate near the pot line. Their weights
account for that change of distribution. The other three errors use
balanced pairs of signs. Treat the results as estimates, especially for
small openings between blockers. Tip offsets stay within the practical
limit and launch speed saturates at the player's ceiling.

Each sample checks the approach, finds the actual contact point and
recalculates throw from the cut, speed and spin there. On a sidespin or elevated stroke,
the cue keeps its planned aim correction. Speed and tip errors change
the deflection and can change both the pot and the leave. `potWithThrow` integrates the remaining
object-ball direction noise over the visible part of the mouth. The
object ball must reach the pocket. `traceContact` in [src/shots.ts](../src/shots.ts)
uses the actual roll, including any lost backspin, for that sample's
cue-ball path. A scratch or collision earns zero position credit. A miss
cannot earn credit even if it leaves the cue ball in the window.
Full search compares recoveries from each successful stroke. Screening
only checks for a viable exit from the intended pocket and uses its
pot-only zone value.

The travel and direction estimates in [src/skill.ts](../src/skill.ts)
still serve proposal ranking, window descriptions and geometric comparisons.
`DIST_NODES` and `DIST_WEIGHTS` also estimate stop drift in onward control.
The final stroke evaluation replaces the old landing perturbations.

[src/skill.ts](../src/skill.ts) also owns two shared route-pricing primitives,
the single source for what the route search and the onward-control gate used to
inline separately:

- `routeEase`: a position route's execution price at a chosen travel. It combines
  reliability x draw rail-room x rail-route x hit-power x pot-pace adjustment,
  zero outside the achievable impact range or below pot pace. Used by the route search (route.ts)
  and the gate (zone.ts onwardControl).
- `walkExit` samples stroke power between minimum pot pace and the player's
  limit. The Route search and onward control share these priced landings.
  `exitLine` bounds the clear part of the landing locus. A clear slide
  lets the trace start at the rolling segment. If the slide can reach an
  obstacle or cushion, the trace starts at the ghost. After a cushion,
  `walkExit` adjusts the power step for energy loss. A blocked sample can
  split an interval even when a firmer stroke clears the obstacle. Different
  spin settings can change contact before the first rail.

### Table And Pocket Geometry

Authoritative source: [src/table.ts](../src/table.ts).

These constants define the world in which every shot, zone, collision check,
and generated layout is interpreted:

- `TABLE_W`, `TABLE_H`, and `BALL_R`: table and ball dimensions.
- `CORNER_MOUTH` and `SIDE_MOUTH` are the distances between jaw noses.
  `CORNER_JAW` and `SIDE_JAW` set the inward tilt of each facing.
  `CORNER_SHELF` and `SIDE_SHELF` set the distance from the mouth
  to the drop. The width there is `Pocket.throat`. These dimensions use
  representative values within the [WPA equipment specifications, section 9](https://wpapool.com/wp-content/uploads/2024/01/RECOMMENDED-EQUIPMENT-SPECIFICATIONS.pdf#page=3).
- `CUE_OBSTACLE_CLEARANCE`: minimum cue-center distance from an obstacle ball.
  Shared by zone scoring, window edges, and drag validation. Drag clamping
  adds a small inset so rounding cannot put the cue inside the clearance ring.
- `POCKETS` defines each pocket's center, facing, dimensions and label.
- `MIN_X`, `MAX_X`, `MIN_Y`, and `MAX_Y`: legal ball-center bounds.

Changing these values changes pot probability, scratch checks, route tracing,
zone construction, and layout generation.

`Pocket.center` stays midway between the noses. `Pocket.target` is the
selected aim on that mouth. It starts at the center. A shifted aim changes
the ghost, cut, Route, Position Window, diagram and playback together.

[src/pocket.ts](../src/pocket.ts) projects the opening at the drop back
onto the mouth along the incoming line. A steep approach can catch the
near nose or run into the far facing across the shelf. Both pots and
scratches use this opening and require enough roll to cross the shelf.
Scratch traces end at the cushion limit. A rejected entry uses the usual
cushion rebound, so the exact leave after a jaw contact is approximate.

[Approach angle and speed affect how much of a pocket plays](https://drdavepoolinfo.com/faq/pocket/size-and-center/).
`CORNER_GLANCE` and `SIDE_GLANCE` estimate how much of a ball radius a
slow entry can overlap a facing and still drop. `GLANCE_ENERGY` sets the
arrival energy at which this allowance halves. These are estimates.
The model omits repeated jaw contacts and can miss balls that rattle in.

### Shot Physics

[src/throw.ts](../src/throw.ts) separates the intended pot line
(`ShotGeometry.aim`) from the line of centers at contact (`normal`).

- `throwAngle` uses [Alciatore's contact model and friction fit](https://drdavepoolinfo.com/technical_proofs/new/TP_A-14.pdf#page=5).
  Cut and sidespin can add or cancel horizontal slip. Draw and follow
  contribute vertical slip. The friction estimate depends on total slip
  speed and assumes equal solid balls. It has no table-specific calibration.
- `exitGeometry` estimates throw at the softest playable pace to scan a
  common landing line for each action and spin. This shortcut can miss a
  narrow opening that only a different speed clears. `tracePot` solves the
  aim again at the actual power of each shortlisted Route and finish.
  Each trial moves the ghost, recomputes the cut and traces the cue ball
  from that contact. The carom still assumes ideal separation.
- `potGeometry` uses the selected action, sidespin and impact energy
  (`ZoneContext.potStroke`) to calculate the next pot across the resolved
  Position Window. A longer approach may need a firmer hit to keep that
  spin. The window recalculates throw at the higher speed and excludes
  positions beyond the stroke limit. The onward gate compares all exits.
  The diagram and playback use the selected ghost and the original pot line.

[src/stroke.ts](../src/stroke.ts) owns the approach to contact.

- `contactAt` advances the launch speed and vertical spin through sliding
  and rolling. The friction coefficients set the decelerations and their
  ratio also sets the slide distance after contact.
- `TIP_LIMIT` is the maximum combined tip offset in ball radii.
  `launchSpin` uses the impulse of a level cue to convert offsets to
  surface speeds relative to the cue ball's launch speed.
- `minimumContactHit` and `maximumContactHit` bound the impact energies
  for a given approach, spin, and launch ceiling. Route search and onward
  control use these bounds when pricing an exit.
- `strokeForContact` inverts the approach and checks the resulting stroke
  with `contactAt`. [src/shots.ts](../src/shots.ts) calls it through
  `strokeForRoute` on the exact trace before a candidate enters the beam
  or wins final-ball selection. `PlannedShot.stroke` carries the launch
  speed and tip height. Playback timing remains kinematic.

[src/clearance.ts](../src/clearance.ts) checks cue delivery.

- `cueClearance` measures the shaft behind the cue ball. `SHAFT_RADIUS`
  and the cushion nose height set the clearance over the rail. A ball
  under the shaft can require a higher tip. `BRIDGE_GAP` sets the room
  for a normal bridge and `OVER_BALL_POWER` limits launch energy when
  the balls nearly touch. The limits ease as the gap widens.
- `USUAL_ELEVATION` and `MAX_ELEVATION` bound the cue angle. Route search
  and onward control use the reachable tip range. A firmer stroke can
  retain stun from a higher tip. `aimStroke` rechecks the shaft along the
  corrected aim before accepting a stroke. `PlannedShot.stroke` carries
  the required extra setup for the instructions. For an execution error
  the model allows the player to raise the shaft to clear a lower tip.
  It updates the difficulty and swerve while keeping the original aim.
  The resolved Position Window also checks that the adjusted stroke
  clears the rail and nearby balls.
- `approachDeflection` combines launch squirt (`SQUIRT`) with swerve while
  the cue ball slides. The signs and trends follow Dr. Dave's notes on
  [cue elevation](https://drdavepoolinfo.com/faq/cue/elevation/) and
  [sidespin](https://drdavepoolinfo.com/faq/sidespin/aim/effects/).
  The shaft dimensions, player limits and squirt angle are estimates.
  The approach uses the chord to contact, with the same planar launch
  speeds as before. A close blocker along the curve or an airborne
  collision would require a more detailed model.

[src/cushion.ts](../src/cushion.ts) owns the rebound calculation.

- `NOSE_RISE` and `NOSE_REACH` locate contact above the equator.
  `RESTITUTION` sets the normal impulse. `CUSHION_FRICTION` limits the
  impulse that opposes slip along and down the cushion.
- `rebound` returns the rolling direction, remaining sidespin and speed
  after the short slide. The equivalent speed includes the slide distance.
  The benchmark also uses the immediate state at separation.
- `SPIN_FRICTION` sets the rate of spin loss. `decaySpin` uses elapsed
  cloth time inferred from speed changes. `spinApproach` in
  [src/stroke.ts](../src/stroke.ts) supplies launch sidespin and the
  approach time for `caromSpin` in [src/shots.ts](../src/shots.ts).

[src/shots.ts](../src/shots.ts) defines the carom and traces each Route.

- `ShotType` and `MOVING_SHOTS` define the vertical actions at contact.
  `contactRoll` maps each action to the target spin used by the approach
  and carom. Stun-run-through uses partial forward roll and the stun
  estimates for execution errors. Coarse Route screening omits this extra
  option. `isDragDraw` in [src/instruction.ts](../src/instruction.ts)
  names a touch of low that starts with at least the backspin of a draw.
- `SIDESPINS`, `Sidespin`, and `MODERATE_SIDESPIN`: the left/right spin
  control axis composed with ShotType. Values are normalized by maximum
  practical side offset. Search starts with no spin, then tries light,
  moderate, and firm spin in both directions. The moderate offset anchors
  reliability and rebound uncertainty independently of the strongest option.
  `spinName` in [src/instruction.ts](../src/instruction.ts) supplies the
  same amount and direction to the shot picker, instructions, and explanations.
- `LOW_TOUCH`: how far the touch-of-low action sits between stun and draw.
- `POCKET_PACE` multiplies the ball-to-mouth distance for minimum travel
  and playback. `pocketPace` also requires the stroke to reach the drop
  when the object ball is close to the jaws.
- `SLIDE_ROLL_RATIO` comes from the approach model and sets the relative length of the carom slide.
- `CURVE_SEGS`: polyline resolution for the slide-phase curve.
- `signedRollShare`: the calibrated ratio of aim and tangent coefficients
  that determines the final carom direction.
- `SLIDING_DISTANCE_SHARE`, `shotPower`, `minCueTravel`, `hitDistance`, and `objectTravel`:
  one slide-to-roll energy calculation for cue motion, the pot-pace minimum,
  required impact energy, and object-ball roll-out.
- `isStraight`: shared eligibility for a stationary stop in routes and zones.
- `traceShotAtPower` scales the slide to the available energy and passes
  the remaining sidespin to `tracePathAtPower`. The latter handles ball
  contact, cushion openings, rebounds and the rail limit. Its spin input
  is signed surface speed in metres per second.
- `tracePath` and `traceShot` solve for the energy needed to travel a
  requested distance. `traceShot` recomputes the slide and spin at each
  trial power. If a trial hits a ball or pocket, it can solve the distance
  with uninterrupted rails and then check the resulting stroke against
  all obstacles and pockets. A failed solve cannot supply a landing.

When adding a shot type or sidespin amount, update the cue-ball model,
skill-profile pricing, route generation, explanation text, docs, and tests
together.

### Position Zones

Authoritative source: [src/zone.ts](../src/zone.ts).

These parameters shape whether a cue-ball position is usable for the next
shot and what window is drawn:

- `RAIL_MARGIN` and `RAIL_AWAY_GATE`: rail-band comfort and exclusion rules.
- `BALL_MARGIN_HARD` and `BALL_MARGIN`: clearance from the next object ball.
  Other balls reduce bridge comfort only behind the cue along the shot
  line. This affects Ball in Hand seeds, Position Windows and sampled
  leaves. Positions with a restricted tip range or obstructed bridge
  bypass the usual cut and distance bins in onward control. Full search
  also checks whether sidespin could put the shaft over a nearby ball
  even when the center line is clear.
- `proximity` with `POSITION_HALF`, `POSITION_DIAG`, and `POSITION_FLOOR`: a
  closeness preference on the cue-to-object distance of the shot being valued.
  Flat (full value) inside half the long rail, then falls progressively to
  `POSITION_FLOOR` at the far diagonal. Pot probability saturates for easy
  balls, so without this the value is blind to distance-to-the-next-ball and
  the solver will leave a dead-straight, full-table leave. Because it rides on
  `zoneValue` it shapes the drawn windows, the backward value surfaces, and
  every onward-control reading alike. This devalues a leave whose only cheap
  onward route stays full-table from the next ball.
- `CONTROL_SAT`: value threshold where onward control saturates.
- `CONTROL_STEP` and `CONTROL_RANGE`: scan resolution and reach for onward
  control exits. Onward control tries the natural exit first and considers
  sidespin after a cushion when its reliability ceiling can improve control.
  Once minimum pace is met, the scan stops when its decreasing
  route ease cannot improve the best control value already found.
- `recoveryControl` uses that exit search for a simulated arrival.
  `exitExpectation` estimates the spread along and across the last leg
  using ordinary distance and direction errors. It reads the following
  ball's value surface near each exit. A separate memo keeps these
  estimates out of the drawn Position Windows.
- `ZONE_RELATIVE` and `ZONE_FLOOR`: quality bar (the in-bar "core") for a point
  to count inside a zone.
- `zonePeak`, `zoneBar`, and `zonePolygons`/`buildWindows`: the peak-value
  anchor, display threshold, and the drawn window polygon. `buildWindows` is the
  morphological closing of the in-bar (core) region: shallow, still-playable
  below-bar gaps bracketed by core (along a ray or across the fan) are filled,
  so a stripey fan becomes one uniform window, but weak dips, dead spots, and
  the outer feasible fringe are not painted. Runs and lobes also split when
  an edge between valid samples would cross an obstacle's clearance ring.
- `BRIDGE_RELATIVE`: the drawn-window closing threshold for below-bar dips.
  It controls how close a feasible dip must remain to the window bar before
  the renderer may bridge it into one clamped drag polygon.
- `OPEN_RAYS` and `LANDING_KEEP`: the angular opening dissolves window wedges
  thinner than `OPEN_RAYS` rays. Thin radial slivers reaching outward are
  mishit lines, not leaves. The opening spares a `LANDING_KEEP`-inch disk around the
  route's landing. Only the one lobe holding the landing (else the largest) is
  drawn, so a ball cutting clean across shows just the played side, and stray
  islands fall away. If the selected stroke places the landing between
  samples at the window threshold, `buildWindows` keeps the playable
  corners of that fan cell. Each edge must still clear the obstacles.
- `cachedOnwardControl`: memoization quantization for onward-control values.
  Full search groups nearby cuts and approach distances to limit the cost
  of tracing each power. This can smooth narrow differences in the gate.
  Screening uses coarser angle and distance bins and estimates onward control
  from natural exits. Full search compares every modeled spin amount.
  Exact straight shots have a separate key so nearby cuts cannot inherit stop
  eligibility.

Zone logic affects both scoring and rendering. The route search and displayed
windows should keep using the same gated `ZoneContext` semantics.

### Backward Value Surfaces

Authoritative source: [src/value.ts](../src/value.ts).

These parameters and formulas control the backward pass from the last ball:

- `GRID_STEP`: raster pitch for value surfaces.
- `buildSurfaces`: builds one surface per future ball, normalized to its own
  peak. Screening supplies a coarser pitch and does not populate the full
  solver's per-layout cache.
- `gateFor`: selects the surface used to gate the previous ball's zone.
- `surfacesForLayout` shares grids between the solver and renderer only
  while both the Layout and Skill Profile match. `restoreSurfaces` associates
  the worker grids with the selected profile on the main thread.
- `zoneInputsForBall`: the single source of the rule "a ball's Position Zone
  uses obstacles = the balls after it and gate = the next ball's value
  surface". Read by the backward pass, the ball-in-hand seeds, the route
  search, the renderer, and the explanation pass, so the obstacle slice and
  gate index cannot drift between the window the search scores and the one
  drawn.

The surfaces filter dead ends and estimate how much onward control each
recovery preserves. Full search compares those estimates across pockets.
The beam still evaluates the planned stroke from its launch.

### Ball-In-Hand Seeds

Authoritative source: [src/seed.ts](../src/seed.ts).

These parameters define the first layer of the beam search:

- `ALIGN_MAX_DEG` and `ALIGN_MAX_OFF`: criteria for carom paths that count as
  aligned with the next shot line.
- `GRID_SEEDS_PER_POCKET`, `RAIL_SIDE_SEEDS_PER_POCKET`, and
  `ALIGNED_SEEDS_PER_POCKET`: per-pocket seed caps.
- The opening angle grid and distance grid inside `initialNodes`: standard
  ball-in-hand placement samples.
- `railSideSeed`: extra near-rail-side opening placements.
- `alignedCuts`: solved cut-angle placements that make the first cue-ball
  route run along a future shot line.
- The minimum starting `zoneValue` check inside `initialNodes`: rejects weak
  opening placements before the beam search starts.

Seed changes can remove entire classes of first-shot patterns before route
search ever sees them.

### Route Search

Authoritative source: [src/route.ts](../src/route.ts).

These parameters control route enumeration, candidate pruning, scratch risk,
and position expectation:

- `MAX_ROUTE`: maximum cue-ball travel explored for a route.
- `WALK_STEP` sets the target spacing of landings in the full search.
- `SearchMode` in [src/zone.ts](../src/zone.ts) selects the search pass.
  The first screening pass uses natural Routes. The optional second pass
  also checks moderate spin in both directions for the current Route.
  Both use `SCREEN_WALK_STEP` for coarse landing proposals and skip the
  window peak scan. Full search keeps the exact curved-route samples.
  The scan stops at the travel limit or the maximum achievable stroke.
  `scoreSamples` skips onward control for blocked strokes, excluded rail
  positions and samples that cannot reach `ZONE_FLOOR` even with perfect
  control. Each skipped sample still breaks the interval. This can change
  which sample first supplies the estimate for a nearby cut and distance.
  Selected landings use `tracePot`. Each execution sample uses `traceContact`.
  Screening scores only determine which Layouts get a full search.
- `ZONE_VMIN`: minimum effective value while identifying usable path runs.
- `SIMPLE_ROUTE_MAX_TRAVEL`: maximum no-rail stop/stun/low/draw travel that
  can count as the simple baseline when pricing redundant long rail-follow.
- `WINDOW_WIDTH_STEP`, `WINDOW_WIDTH_RANGE`, and `WINDOW_WIDTH_SIGMAS`: local
  cross-route width scan and required lateral-control margin for a multi-rail
  route's in-zone interval. The interval is selected on effective route value,
  but the lateral scan compares raw `zoneValue` against that route's raw
  equivalent bar. A long multi-rail path running down a narrow lobe no longer
  gets full window credit from path length alone. The lobe also needs enough
  in-bar width for uncertainty in the cushion response alone. Stroke
  samples already account for direction changes from the hit.
- `redundantLongFollowFactor`: lowers the proposal rank of a long rail-follow when a comparable
  short no-rail route reaches about the same window. The short route also
  stays inside the position window the whole way, while the rail follow loops
  outside it, so this also encodes the "stay in the window" preference. Gated
  on closeness: a long follow that is the only way to a far window keeps its
  full value. Its travel ramp controls how fast the in-window route wins.
- `LANDING_RAIL_INSET`: strict-pass clearance from awkward rail-band landings.
- `zoneTargets`: which pockets are eligible for the next ball.
- `routeCandidates` considers stops and the actions in `MOVING_SHOTS`,
  including stun-run-through. Rail Routes compete with and without
  sidespin even when the natural rebound is usable.
  Direct and final-ball Routes use no sidespin. Also owns
  effective-value bars, interval selection, deep-end landing candidates,
  simple-route comparison for redundant rail-follow, and route ease.
  `intervalBar` takes the lower value of each adjacent pair and sets
  the relative bar from the best pair. A lone speed cannot form an
  interval. Excluded samples and non-increasing travel break the pair.
  A stop needs no interval.
  A higher peak with spin can raise the strict bar for spin Routes only.
  Natural Routes keep their original bar until landing uncertainty is priced.
- `evaluateRoute` prices the joint outcome of a selected stroke. A seed
  already includes an estimate for the opening pot. Replace that estimate
  with the sampled result. On later balls the incoming distribution has
  already priced the next pot. Apply only the extra pot loss from the
  chosen stroke and the conditional position value. The Skill Profile
  estimates clean delivery by action, sidespin and power separately from
  variation within a delivered stroke. The score uses no extra factor for
  pot pace, lane clearance, scratch proximity or travel spread.
- `recoveryValue` compares the next ball's open pockets at each sampled
  leave by multiplying pot value by onward control. Divide the best
  result by the best result at the planned landing. Apply this ratio
  to the planned pocket's pot value and cap the estimate at one.
  At the intended landing the beam thus retains the pot price of the
  pocket it will actually play. The next expansion prices its Route.
  For a leave on the 9, use the best safe finish directly. Route tests
  that compare full-search prices should pass the callback returned by
  `recoveryValue` to `evaluateRoute`. Using the planned pocket’s
  `zoneValue` alone misses alternative finishes and scratch risk.
- `expectedNextPot` and `pocketRisk` support geometric comparisons of paths
  without launching a stroke. Neither multiplies the Pattern score.
- `finalSafetyRoute` compares the probability of potting the final ball
  and keeping the cue ball on the table on the same stroke. It tries
  reachable strokes at pot pace or the speed needed to preserve spin.
  `FINAL_TYPE_ORDER` favors the simpler stroke when the difference is
  below the sampling precision. The returned `noScratch` is conditional
  on making the pot. At each sampled arrival on the 9, `value` combines
  the joint outcome with the cue position's comfort. Exact placements
  use the joint outcome directly.

The route search has a strict pass and a lenient fallback. Preserve that
shape when tuning thresholds: strict keeps chosen landings consistent with
drawn windows. Lenient prevents otherwise solvable layouts from failing.

### Forward Beam Search

Authoritative source: [src/solver.ts](../src/solver.ts).

These parameters affect global pattern selection:

- `BEAM` limits the number of nodes kept per layer. When full search has
  more candidates than places, it first keeps distinct leaves. For the same
  next pocket, a landing within one ball radius of a higher-ranked leave
  can fill a spare place. This keeps similar spin choices from crowding
  out other angles. Screening keeps its original score order.
- `EVAL_CAP`: number of route candidates fully evaluated per expansion pass.
- `CHEAT_NODES` limits the leading shots that also try aiming
  `CHEAT_OFFSET` either side of center. Full search compares those Routes
  after repricing the pot. It skips shifts smaller than the player's
  `throwSigma` as seen from the ball. Screening, backward surfaces and
  the final ball use center aim.
- `SCREEN_BEAM`, `SCREEN_EVAL_CAP`, and `SCREEN_GRID_STEP`: search width,
  candidate evaluation limit, and backward-grid pitch used by `screenLayout`.
  This lower-cost search only orders generation candidates. Its grids and
  zone memos remain separate from full solves and displayed windows. It checks
  final-shot safety but skips display-window resolution and explanations.
- `solve`'s optional minimum score: generation's best completed pattern is
  a lower bound worth improving. After the opening shot, each remaining
  conditional factor is at most one. A beam entirely below the bound
  can stop early.
  Calls without the bound keep the full search behavior.
- `TYPE_RANK`: private complexity ordering by shot type.
- `complexityDiscount`: sort-key-only tie-break for simpler routes.
- `alignBoost`: sort-key-only preference for routes entering along the next
  shot line.
- `expandNodes` and `expandPass`: strict/lenient expansion policy.
- `resolveShotZones` stores the planned pocket's Position Window in
  `PlannedShot.zone` for the renderer and explanation. It remeasures
  `zoneLen` and `entryDeg` against that window, including the end of the
  path if a safer finish changes the pocket.
- `finalize` chooses the finish to show at the planned landing. Full
  search already counted the pot and scratch risk at each sampled arrival.
  A one-ball solve prices the finish at the exact cue position. Screening
  adjusts its estimate for the intended pocket. Missing finishes drop out.

Only `score` is the reported run-out probability. `sortKey` is private and
must remain a tie-break rather than a user-visible score.

### Layout Generation

Authoritative source: [src/generator.ts](../src/generator.ts).

These parameters control what problems the solver is asked to solve:

- `CUSHION_MARGIN`, `MIN_SEPARATION`, and `POCKET_MARGIN`: random object-ball
  placement constraints.
- `NINE_SPOT_BIAS` and `NINE_SPOT_RADIUS`: how often and how tightly the 9-ball
  is generated near the foot spot instead of uniformly across the table.
- Per-ball placement attempt limit inside `randomPositions`.
- `MIN_SCORE_PER_SHOT`: generated-layout acceptance bar, scaled by ball count.
- `MAX_TRIES`: rejection-sampling budget.
- `SCREEN_MIN_BALLS` sets the ball count at which screening starts.
  `SCREEN_BATCH_SIZE` and `SCREEN_MAX_BATCH` bound each group of feasible
  layouts, subject to the remaining sample budget.
- `SCREEN_PROMISE` and `SCREEN_RECHECK` are fractions of the acceptance
  threshold. If the best natural estimate falls below the first, the
  generator samples more layouts. Below the second, it ranks the group
  again with moderate spin available. After a failed full solve, weak
  candidates compete with the next group. Even a zero estimate remains
  eligible. Once sampling ends, full solves continue until a layout meets
  the threshold or the best fallback is known. A seed can select a different
  layout after a ranking change. Repeated generation remains deterministic.
- `quickFeasible`: cheap per-turn pocket-line precheck.
- `mulberry32`: deterministic PRNG used for seed reproducibility.
- Remaining-ball numbering derived from `ballCount`.

Generation parameters affect the distribution of layouts and may hide or
expose solver weaknesses. They do not change how a fixed layout is solved,
except by deciding whether that layout is presented.

### Alternative Leave probability

`editCue` in [src/continuation.ts](../src/continuation.ts) uses
`solveFromCue` and the cached backward surfaces. Only the shot from the
selected leave gets exact-placement accuracy. Later shots use normal
arrival uncertainty, as specified in [ADR-0005](./adr/0005-cue-ball-drag-continuation.md).

On each fork, keep the shots before the selected ball. Solve from the
active Pattern's cue position on that ball to estimate the old continuation.
Divide the active Run-out Probability by that estimate to retain the
prefix. Use a prefix of one if the old continuation fails or scores zero.
Multiply by the new continuation's probability and clamp the result to
the range from zero to one. A failed replacement leaves the Pattern intact.

Repeat this calculation against the active Pattern even when returning to
an earlier ball. A later choice can therefore affect the retained estimate.
Discard superseded placements for future profile changes. A profile change
starts from the new solver Pattern and reapplies only the remaining choices
in shot order. An opening placement replaces the whole Pattern.

### UI And Presentation Parameters

These parameters do not usually change the solver's choice for a fixed layout,
but they affect how users reach and inspect solver decisions:

- [src/main.ts](../src/main.ts): `MIN_BALLS`, `MAX_BALLS`, `DEFAULT_BALLS`,
  URL hash parsing, step navigation, the selected Skill Profile, and
  opening Ball in Hand interaction. The first-look layout accepts a click/tap
  as an exact player-placed Ball in Hand without revealing the Pattern.
  Reveal opens the first shot. Ball buttons select shots directly, All shows
  the overview, and Hide conceals the Pattern again. The buttons beside Play
  select the previous or next ball without animation. Once the opening cue is
  visible, dragging it adjusts that exact opening
  placement and re-solves the active Pattern on release. The app checks
  `legalCuePosition` before accepting an opening placement. Later cue drags
  clamp to the previous shot's Position Window and preview the current leg.
  Releasing the cue without moving it leaves the Pattern and placements
  unchanged. A failed edit keeps the current step. Reset cue restores the
  solver Pattern for the selected profile.
  The hash tracks which profile generated the balls separately from the
  selected profile because the acceptance test depends on the player.
- [src/generation.ts](../src/generation.ts) replays placements through
  `editCue` on a profile change. Each Alternative Leave must still be inside
  the new Position Window. A failed switch keeps the previous profile,
  Pattern and step. Only a rejected placement prompts the player to reset
  the cue.
- [src/scene.ts](../src/scene.ts): step semantics, zone display radius,
  primary-zone cap from `windowRef`, and second-choice pocket expansion. Reads
  the resolved `PlannedShot.zone` (and its own obstacles/gate for the alternate
  pockets) rather than rebuilding the gated zone, so it no longer depends on
  value.ts.
- [src/render.ts](../src/render.ts): SVG scale, rail width, colors, markers,
  and ball drawing. Mouth widths and facing angles come from the table
  model. The liners and rounded wells are artwork.
- [src/style.css](../src/style.css): the dark theme and responsive ball strip.
  Small portrait screens rotate the table and keep ball numbers upright.
  Pointer and keyboard directions use the SVG screen transform in `main.ts`.
- [src/playback.ts](../src/playback.ts): optional per-shot real-time playback
  (ADR-0006). `buildPlayback(shot)` returns a `ShotPlayback {duration, at(t)}`
  that maps animation time to ball positions ALONG the geometry the solver
  already traced, never a separate physics sim. Two phases cover the cue approach
  (`cuePos → ghost`), then the concurrent object-ball-to-pocket roll and the cue
  carom along the shot's `path` to `landing`. Motion is one rolling-friction
  deceleration constant `DECEL`. Playback uses `contactAt` on the selected stroke for
  approach timing, with a minimum hit of `HIT_FLOOR`. The full carom path
  length determines the cue ball's speed after contact. The object ball's
  launch speed follows the **90°
  rule** (`vContact·cos(cut)`, Alciatore): at impact it takes the impact-line
  share of the cue's speed, so a fuller hit sends it off faster. This is what
  keeps a near-straight follow from letting the caroming cue overtake the ball
  it just potted. The shared `POCKET_PACE` roll-out multiplier sets its minimum
  speed, so a thin soft cut never stalls short. Durations emerge from
  distance and hit power. Two motion invariants live in `playback.ts`: `covered`
  freezes the kinematic parabola at the rest-instant `v0/DECEL` (past it the
  parabola turns down and would walk a stopped ball backward, which caused an
  earlier "cue drifts back" artifact). A moving shot follows the entire
  path, even if it crosses its landing before the final rebound. A stop
  stays at the ghost and skips the short segment in the stored path.
  `DECEL` affects timing only. [src/main.ts](../src/main.ts)
  owns the rAF loop, rebuilds a bare Scene (planning overlays suppressed) at each
  frame's positions, and plays once. On completion it auto-advances one step to
  the next shot's static planning diagram (overlays restored) and waits for
  another Play. The final shot stays frozen on the leave, with Again returning
  to the concealed layout. Stop or manual navigation cancels the current replay.
  Because the bare Scene is assembled in `main.ts`, `scene.ts`/`render.ts` stay
  pure and the snapshot tool is unaffected.
- [src/explain.ts](../src/explain.ts): text thresholds and phrasing for shot
  explanations.

If a presentation parameter starts feeding back into scoring or candidate
selection, move it into the relevant solver section above.

## Golden Scenarios

Golden Scenarios are hand-built fixtures in
[tests/golden.test.ts](../tests/golden.test.ts) that encode a known-correct
Pattern or pattern-play principle reconstructed from the source articles.
Treat a failure as a solver-behavior regression to investigate, not expected
threshold churn during calibration.

## Common Change Checklist

Before editing solver behavior:

1. Read [CONTEXT.md](../CONTEXT.md) for domain terms.
2. Read the relevant module section in this guide.
3. Check whether an ADR already fixes the intended behavior.
4. Add or update focused tests for the changed decision rule.
5. Update this guide if the parameter inventory or module responsibility
   changes.

After editing solver behavior:

1. Run the smallest relevant test first.
2. Run `npm test` when practical.
3. Use snapshot scripts when a visual route or zone changed.
4. Keep numeric defaults in source and tests, not in this guide.
