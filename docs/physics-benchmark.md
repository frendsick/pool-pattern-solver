# Checking shot predictions

The [physics investigation](./physics-tools.md) proposed an offline comparison.
Run it from the repository root with Node dependencies installed, Python 3.12
and [uv](https://docs.astral.sh/uv/). The extra index supplies the Panda3D
build required by this pooltool release. The app and its tests need no Python.

```sh
npm ci
uv venv --python 3.12 /tmp/pps-physics
. /tmp/pps-physics/bin/activate
uv pip install --extra-index-url https://archive.panda3d.org/simple/ pooltool-billiards==1.0.1
npx vite-node scripts/benchmark-physics.ts
```

The [cases](../scripts/physics-cases.ts) use fixed coordinates in inches
from the bottom left. The [runner](../scripts/benchmark-physics.ts) sends
the initial ball states to [pooltool](../scripts/pooltool_reference.py) once.
Compare the same inputs across revisions. The three recommendations can
change with the solver. Use the fixed controls to isolate physics changes.

## From the stroke to the object ball

For each shot, start pooltool at the cue position with the solver's
launch speed and tip offsets. Compare speed and vertical spin just before
the collision. In the ten shots from [#50](https://github.com/frendsick/pool-pattern-solver/issues/50),
both differences rounded to zero at five decimal places. Both models
assume the same cloth friction. Agreement checks the calculation under
those assumptions. It does not calibrate the cloth or the player's stroke.

These controls use the same 17° cut and 20 inches of travel after contact.
Height is the signed vertical tip offset divided by ball radius. Roll is
the signed surface speed from vertical action divided by ball speed at
contact. Negative values indicate backspin.

| Stroke | Height | Launch (m/s) | Impact (m/s) | Roll | Rest error (in) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Draw | −0.459 | 1.938 | 1.349 | −0.556 | 7.2 |
| Drag draw | −0.340 | 2.053 | 1.509 | −0.256 | 7.6 |
| Stun | −0.275 | 2.020 | 1.464 | 0 | 5.4 |
| Stun-run-through | −0.255 | 1.891 | 1.280 | 0.250 | 4.9 |
| Follow | 0.400 | 0.825 | 0.764 | 1 | 2.1 |

## Which differences affect play?

With the cue at (53, 20), the 8 at (74, 15) and the 9 at (42, 17),
the solver used to recommend follow with firm right spin. It predicted
a leave near the middle of the table. Pooltool put the cue ball near
the right rail, 49.9 inches from the prediction. The
[new rebound calculation](../src/cushion.ts) puts the same stroke
2.6 inches from the simulated leave.

The controls preserve the launch conditions from
[`ac17d41`](https://github.com/frendsick/pool-pattern-solver/commit/ac17d41d45033bc5cf92d6dfee3a7d29730c0193).
All three pot the 8 in the bottom-right corner and rebound off the right
rail. Distances are between the predicted and simulated resting centers.

| Fixed follow | Previous error (in) | Current prediction | Pooltool leave | Current error (in) |
| --- | ---: | --- | --- | ---: |
| One rail | 49.9 | 84.30, 29.25 | 83.03, 26.93 | 2.6 |
| Short approach | 37.0 | 87.99, 28.31 | 87.10, 26.32 | 2.2 |
| Long approach | 30.1 | 77.53, 35.84 | 77.05, 34.67 | 1.3 |

With [throw correction](./solver-guide.md#shot-physics), the intermediate
player gets stun, a two-rail follow and a touch of low on the same Layouts.
Pooltool left the cue ball 2.7, 2.7 and 9.1 inches from these predictions. The first two leaves met
the primary Position Window's quality threshold. On the long approach,
the simulated leave changed the 9 from bottom left to top side.
A scratch, a different pot outcome or contact with the 9 invalidates a
leave comparison.

## What happens at the second cushion?

The rolling controls hit the right rail and then the top rail in both
models. They start with signed sidespin divided by forward speed of
−0.5, 0 and +0.5. Even the center-axis stroke picks up sidespin at the
first rail. Rest errors fell from 63.1, 66.1 and 69.0 inches to 0.9 inches
in each case. The mirrored single-rail controls both went from 55.1 to
2.8 inches.

The solver represents the short slide after each rebound as travel along
the rolling direction. On the two-rail controls this line differed from
the chord to the next contact or rest by at most 1°. It differed from the
immediate direction by up to 14.1°. A nearby obstacle or a second cushion
during the slide can expose that difference.

## Which approaches drop?

The [pocket model](../src/pocket.ts) and pooltool both drop the shallow
cut from (56, 43) to the top-left mouth at both speeds. Both also drop
the straight approach to the bottom side through center and keep the
ball out at offsets of 2 and 3 inches. The old capture disk counted
both 2-inch offsets as scratches.

At 1.75 inches off center both models drop the ball at 0.282 m/s.
At 0.773 m/s only pooltool drops it. The side mouths differ in width.
The solver also uses the straight cushion response for a rejected entry.
At the 2-inch offset, a deflection off the jaw in pooltool changes the
resting position by 3.0 inches on the soft approach and 20.0 inches
on the firm one.

## Simulation assumptions

Use [pooltool 1.0.1](https://pooltool.readthedocs.io/en/latest/autoapi/pooltool/physics/index.html)
with the stock 2D resolver. It uses frictional inelastic ball collisions,
Stronge compliant linear and circular cushions and canonical pocket capture.
Rotate the 100 by 50 inch surface into pooltool as `(50 - y, x)` and convert
inches to metres. Set the corner mouth to 4.5 inches. Keep the remaining
`PocketTableSpecs` defaults, including 137 mm side mouths and 36.576 mm
cushion height. The solver uses [table dimensions](../src/table.ts)
with a narrower side mouth and estimates the tolerance for glancing blows.

Balls have radius 28.575 mm and mass 170.097 g. Sliding and rolling friction
are 0.2 and 0.01. Gravity is 9.81 m/s². For the object-ball shots, use the
[impulse of a level cue](https://drdavepoolinfo.com/technical_proofs/new/TP_A-12.pdf).
Multiply each tip offset in ball radii by 2.5 to get the corresponding
spin relative to launch speed. The horizontal offset is half the signed
sidespin setting in radii. Positive means right spin. Pooltool evolves
both components during the approach. The solver preserves sidespin at
object-ball contact and reduces it with time on the cloth.

The isolated rolling controls specify initial spin relative to speed.
Convert the fixed free-cloth roll-out in metres D to speed with
`sqrt(2 × 0.01 × 9.81 × D)`. Holding energy fixed keeps the stroke the
same when cushion losses change.

The report gives signed solver minus pooltool differences. Angles are
counterclockwise in degrees, speeds in m/s. Compare the solver's tangent
and ideal separation speed (impact speed times sine of the cut) with
pooltool immediately after contact. Compare outgoing directions only
through the common sequence of cushion contacts. For rolling controls,
also apply the solver's impulse to each pooltool arrival. This separates
the local speed and spin differences from errors on the preceding leg. R, L, T and B identify
the right, left, top and bottom rails. J marks a contact away from those
lines near a jaw. Pairs list the solver first. Rest error is the distance
between cue centers in inches, omitted for a scratch.

## Measurements on a table

The seven incident and rebound speed pairs come from
[Mathavan, Jackson and Parkin, section 3.5 and figure 7a](https://drdavepoolinfo.com/physics_articles/Mathavan_IMechE_2010.pdf#page=8).
The authors used a high-speed camera on a Riley Renaissance snooker table.
The ball rolled perpendicular to the cushion without sidespin. The values
in the cases approximate selected marker centers read against the axes.
Two decimals preserve the readings without implying measurement precision.

For each incident speed the solver reports speed at separation. The reference starts one micrometre before the middle
of the right cushion and reports speed immediately after the first rebound.
Both model speeds fell below all seven readings, by up to about 0.24 m/s.
The equipment differs. These observations cannot establish the restitution
of a pool cushion or validate the simulated leaves.
