# Carom paths follow the 30-degree-rule shape without an engine

The cue ball's post-contact path is no longer a straight ray along the type's
departure direction: it departs ALONG THE TANGENT LINE and sliding friction
bends it on a parabola into the carom line (the 30-degree rule, pooltool's
`30_degree_rule` example). The carom lines themselves did not change. The
existing `departureDir` follow direction is algebraically identical to the
rolling-ball theory (its deflection peaks at ~34° near a 28° cut, the
30°-rule plateau). Only the path SHAPE near the object ball is new.

The slide phase is closed-form (constant-direction friction, so a parabola),
derived from each type's impact spin as a fraction of natural roll: follow 1,
stun 0, and for draw/touch-of-low the fraction is RECOVERED from the
calibrated `signedRollShare` (draw −5/9, i.e. the backspin that realistically
survives to contact) so every calibrated carom line, zone and test holds.
One physics constant, `SLIDE_ROLL_RATIO` (µ_roll/µ_slide = 0.05, pooltool's
cloth defaults), sets the slide's share of the travel. Every term scales with
v², so the path shape is speed-invariant and scales linearly with the chosen
travel. Harder shots ride the tangent line farther in absolute inches, as on
a real table.

Because of that linear scaling, the landings of ALL travels on a route lie on
one straight ray off the ghost (`caromLocus`): the interval walks
(`samplePath`, `onwardControl`) stay single-trace by walking that locus, while
the chosen candidate's exact curved path (`caromCurve` fed to `tracePath`) is
used for the drawn route, scratch/obstacle detection, and the landing-spread
quadrature. On a cushion rebound mid-slide the remaining parabola is mirrored
with the table. This is exact under the mirror-law abstraction.

## Consequences

- Scratch and obstacle checks near the object ball are honest: a follow or
  draw route is tested where the ball actually rolls (tangent first), not on
  the idealized carom ray.
- Draw's tangent-line hook and follow's forward bend now render, matching how
  a player visualizes the shot.
- The locus walk prices candidate landings exactly before a rail. Curved routes
  that reach a cushion are exact-sampled in route search because the true
  rail contact can differ enough to expose or hide a one-rail position route.
- `hitDistance` now lets follow use its top-spin roll share, but still prices
  draw/low with the legacy sin²+k²cos² speed share. Physics says draw keeps
  less tangent speed (5/9). Recalibrating draw is a separate decision that is
  flagged but not taken.

## Amendment for [#50](https://github.com/frendsick/pool-pattern-solver/issues/50)

The slide parabola and the approach now share the same target spin
`Rω/v` at contact. During the approach, sliding friction changes the
surface speed from spin by 2.5 times the change in translational speed
in the opposite direction. Once the ball rolls, rolling friction applies
over the remaining distance. Stun-run-through uses a quarter of natural
roll as a representative intermediate state.

The carom still scales with impact energy for each target spin. The
solver checks the required launch after accounting for cushion losses.
A straight stop can use a firmer hit to retain stun without moving the
leave. For a moving cue ball, a firmer impact changes the travel, so
the solver must check the new path. Both draw and follow now use the
slide arc and rolling distance to price the hit. This supersedes the
legacy draw pricing described above.

## Amendment for [#51](https://github.com/frendsick/pool-pattern-solver/issues/51)

A cushion interrupts the slide. Use the local direction and remaining
roll-out energy at contact, then apply the [cushion impulse](./0007-sidespin-as-orthogonal-control-axis.md).
This replaces the mirrored continuation of the parabola. The approximation
assumes a rolling arrival. An early contact during a strong draw or follow
can still need a separate model of the horizontal spin at the rail.

The landing locus remains a straight ray until the first cushion.
After that, different speeds can reach different rails. Route search and
onward control trace each sampled power and reuse collisions that occur
before the first rebound.
