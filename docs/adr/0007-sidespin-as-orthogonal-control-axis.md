# Sidespin as an orthogonal control axis

Status: Accepted.

ADR-0001 deliberately deferred sidespin while preserving the no-physics-engine
cue-ball model. That core decision still stands: solver routes must remain
idealized, explainable, and priced through the Skill Profile rather than by a
time-stepped physics simulation.

Sidespin is now part of the model, but not as another Shot Type. Shot Type stays
the vertical cue-ball action: stop, follow, stun, stun-run-through, touch of low, or draw.
Sidespin is a signed left/right control axis composed with those actions.
The [stroke check](./0001-idealized-four-shot-type-cue-ball-model.md)
reserves room for both offsets on the cue ball. The launch speed and side
offset set the initial sidespin.

## Decision

Represent sidespin as a normalized signed amount:

- `0` means no sidespin.
- positive means right spin.
- negative means left spin.
- `1.0` means maximum practical side offset near the miscue limit.

Route search offers light, moderate, and firm spin in either direction.
Moderate spin represents roughly one tip, and firm spin just over one tip.
These are teaching cues. The exact offset depends on tip size and shape.
Maximum spin stays outside ordinary pattern play.

The Skill Profile prices moderate spin at a reference approach distance.
Shorter approaches reduce the execution cost because a small aim error has
less distance to move the cue ball off line. Extra uncertainty at the rail
still depends on the spin amount. Adding a firmer stroke does not change
the reference for either calculation.

## Amendment for [#51](https://github.com/frendsick/pool-pattern-solver/issues/51)

The original diamond adjustment used the selected tip offset and retained
a fixed fraction of spin at each rail. It missed the speed lost in a full
hit and the spin that a cushion can impart. On the [one-rail control](../physics-benchmark.md)
the predicted leave differed from pooltool by almost half a table.

Track signed sidespin as surface speed. Reduce it with time on the cloth
and preserve it through the ideal object-ball collision. At the cushion,
friction opposes slip at the nose. Running spin opens the rebound and
reverse spin checks it. An oblique hit can give a rolling ball sidespin
even with a center-axis stroke. Pass the new state to the next leg.

Treat each arrival as rolling and include the short slide after rebound
in the outgoing travel. This keeps the calculation analytic. Revisit the
slide when nearby cushions or balls make the immediate direction important.
At this stage the model still omitted squirt, swerve, and object-ball throw.

Route search and onward control compare left and right spin with the natural
rebound. A playable natural Route can cross a narrow part of the Position
Window when spin would allow an easier approach from one rail. The original
fallback rule excluded that choice. Natural Routes still avoid the execution
cost and extra rebound uncertainty of sidespin.

Final-ball safety routes do not use sidespin in the first implementation. They
have no next Position Window to reach, and adding spin there would mostly create
odd explanations before the safety value is well calibrated.

## Consequences

- Route generation composes sidespin with existing Shot Type choices instead
  of adding `leftFollow`, `rightDraw`, or similar shot types.
- Code should name the field `sidespin`, not `side`, so the implementation
  matches the domain term directly.
- Instructions and explanations name the amount and direction of spin.
- Direct no-rail routes use `0` sidespin in the first implementation because
  rebound-only sidespin has no modeled benefit before a cushion.
- The rebound model is best read as a pattern-play control vocabulary, not as a
  measured ball-cushion simulator. It can compare natural and left/right-spin
  route shapes, but it should not be used to predict exact multi-rail spin
  physics.
- ADR-0001 remains accepted for the idealized cue-ball model and the rejection
  of a physics engine. This ADR amends only its deferred-sidespin limitation.

## Amendment for [#56](https://github.com/frendsick/pool-pattern-solver/issues/56)

The [throw correction](../solver-guide.md#shot-physics) now changes the
line of centers needed to pot the ball. Recalculate the cue-ball Route
from that contact and use the same friction model for execution samples.
We retain the analytic tangent and roll model for cue-ball separation.
Revisit spin transfer between balls if measured caroms show that moving
the contact alone leaves a systematic error. Direct and final Routes
still use no sidespin.

## Amendment for [#57](https://github.com/frendsick/pool-pattern-solver/issues/57) and [#62](https://github.com/frendsick/pool-pattern-solver/issues/62)

A clear path to the object ball can still leave too little room for the
cue behind the white. The [clearance check](../solver-guide.md#shot-physics)
limits tip height and launch power and accounts for the required elevation.
The solver discounts an obstructed bridge when choosing the preceding
Route, even if the next pot is easy.

Squirt and swerve can move the cue ball in opposite directions. Correct
the aim for their combined effect and check clearance along the adjusted
shaft. Execution samples keep that aim so errors in speed and tip placement
can change the contact. The diagram still draws a straight approach to
contact. The model does not simulate jumps.
