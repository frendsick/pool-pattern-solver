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
reserves room for both offsets on the cue ball. The cushion model still
receives the selected sidespin setting.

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

The first implementation models sidespin only through cushion rebound. Known
full effects of sidespin include squirt, swerve, object-ball throw, and changed
cushion rebound angles, but squirt, swerve, and throw are deferred. The first
solver win is rail-assisted position: sidespin can open or hold a rebound angle
that mirror-law rebound cannot express.

Cushion rebound is calibrated by diamond displacement: half-maximum sidespin
(`0.5`, roughly one tip of spin) moves a straight long-rail-to-long-rail kick
about one diamond from the mirror line, while maximum sidespin would move about
two diamonds. The effect scales down as the cue ball attacks the cushion at a
larger angle.

That dropoff is an intentional heuristic: the rebound adjustment is multiplied
by the cue ball's normal component into the cushion, so square cushion contact
gets the full calibrated effect and glancing contact gets little effect. In
real play, the rebound change depends on the spin/speed ratio at cushion
contact, not just the originally chosen sidespin amount. That ratio can be
changed before the cushion by cloth drag, draw/drag action, object-ball
collision speed loss, shot speed, cue elevation, and table conditions. The
implementation does not maintain that physical spin state.

Each cushion retains a fraction of the incoming sidespin. The model still
omits spin induced by cushion contact.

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
