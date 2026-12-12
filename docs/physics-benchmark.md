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
the impact states to [pooltool](../scripts/pooltool_reference.py) once.
Compare the same inputs across revisions. The three recommendations can
change with the solver. Use the fixed controls to isolate physics changes.

## Which differences affect play?

At `626f354` the solver recommended follow with right spin on three Layouts
from [#46](https://github.com/frendsick/pool-pattern-solver/issues/46) and
[#47](https://github.com/frendsick/pool-pattern-solver/issues/47). All three
potted the 8 in the bottom-right corner in pooltool and hit the right rail.
All three stopped outside the planned Position Window. Solving the 9 from
each simulated leave changed the pocket.

| Approach | Planned leave | Pooltool leave | Error (in) | Planned 9 | Recomputed 9 |
| --- | --- | --- | ---: | --- | --- |
| One rail | 34.52, 38.71 | 81.31, 27.85 | 48.0 | Bottom side | Bottom left |
| Short | 50.34, 36.90 | 83.50, 28.49 | 34.2 | Top right | Top left |
| Long | 47.57, 40.67 | 77.43, 34.05 | 30.6 | Top right | Top left |

The comparison uses the primary window's quality threshold and the
intermediate profile. A scratch, a different pot outcome or contact with
the 9 invalidates this comparison. These results apply to the specified
stroke. A different speed or contact state might still reach the window.

- The draw, stun and follow controls used the same 17° cut and 20 inches
  of cue travel. The resting positions differed by 7.2, 5.4 and 2.1 inches.
  The impact speeds differ because the solver prices the requested travel.
- Mirrored left and right spin gave equal resting errors and opposite
  angular errors. The rolling two-cushion controls hit right then top in
  both models. Even without sidespin the resting positions differed by
  66.1 inches. Check speed loss before tuning sidespin from these results.
- The two side-pocket speeds agreed on a center scratch and a rebound
  3 inches off center. At a 2-inch offset the solver predicted a scratch
  both times and pooltool kept the ball out. That difference can exclude
  a candidate before the solver compares leaves.

## Simulation assumptions

Use [pooltool 1.0.1](https://pooltool.readthedocs.io/en/latest/autoapi/pooltool/physics/index.html)
with the stock 2D resolver. It uses frictional inelastic ball collisions,
Stronge compliant linear and circular cushions and canonical pocket capture.
Rotate the 100 by 50 inch surface into pooltool as `(50 - y, x)` and convert
inches to metres. Set the corner mouth to 4.5 inches. Keep the remaining
`PocketTableSpecs` defaults, including 137 mm side mouths and 36.576 mm
cushion height. The solver uses capture disks at the rail openings.

Balls have radius 28.575 mm and mass 170.097 g. Sliding and rolling friction
are 0.2 and 0.01. Gravity is 9.81 m/s². Start one micrometre before the
ghost along the incoming line. Convert the solver's impact energy in
equivalent rolling metres D to speed with `sqrt(2 × 0.01 × 9.81 × D)`.
Include the solver's cushion losses. For a path truncated by a scratch,
use the requested free travel to set the approach speed.

Use natural roll for follow, zero horizontal spin for stun and −5/9 of
natural roll for draw. Assume vertical angular velocity equals the signed
solver sidespin times speed divided by radius. Positive means right spin.
This conversion is uncalibrated. The comparison starts at contact and
cannot tell us which cue strokes produce those states.

The report gives signed solver minus pooltool differences. Angles are
counterclockwise in degrees, speeds in m/s. Compare the solver's tangent
and ideal separation speed (impact speed times sine of the cut) with
pooltool immediately after contact. Compare outgoing directions only
through the common sequence of cushion contacts. R, L, T and B identify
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

For each incident speed the solver uses the square root of its cushion
energy retention. The reference starts one micrometre before the middle
of the right cushion and reports speed immediately after the first rebound.
Both model speeds fell below all seven readings, by up to about 0.23 m/s.
The equipment differs. These observations cannot establish the restitution
of a pool cushion or validate the simulated leaves.
