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

The solver recommends follow with right spin on three Layouts
from [#46](https://github.com/frendsick/pool-pattern-solver/issues/46) and
[#47](https://github.com/frendsick/pool-pattern-solver/issues/47). All three
potted the 8 in the bottom-right corner in pooltool and hit the right rail.
All three stopped outside the planned Position Window. Solving the 9 from
each simulated leave changed the pocket.

| Approach | Planned leave | Pooltool leave | Error (in) | Planned 9 | Recomputed 9 |
| --- | --- | --- | ---: | --- | --- |
| One rail | 34.52, 38.71 | 83.03, 26.93 | 49.9 | Bottom side | Bottom left |
| Short | 51.23, 35.28 | 87.10, 26.32 | 37.0 | Top right | Top left |
| Long | 47.57, 40.67 | 77.05, 34.67 | 30.1 | Top right | Top left |

The previous comparison at `626f354` began at the ghost with a provisional
sidespin conversion. It gave errors of 48.0, 34.2, and 30.6 inches.
The new comparison starts at launch, so the change in error includes
the different sidespin input.

The comparison uses the primary window's quality threshold and the
intermediate profile. A scratch, a different pot outcome or contact with
the 9 invalidates this comparison. These results apply to the specified
stroke. A different speed or contact state might still reach the window.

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
are 0.2 and 0.01. Gravity is 9.81 m/s². For the object-ball shots, use the
[impulse of a level cue](https://drdavepoolinfo.com/technical_proofs/new/TP_A-12.pdf).
Multiply each tip offset in ball radii by 2.5 to get the corresponding
spin relative to launch speed. The horizontal offset is half the signed
sidespin setting in radii. Positive means right spin. Pooltool evolves
both components during the approach. The solver still passes the selected
sidespin setting directly to its cushion model.

The isolated rolling controls retain the original input spin and speed
conversion. Convert equivalent rolling metres D to speed with
`sqrt(2 × 0.01 × 9.81 × D)`. Include cushion losses. For paths cut short
by a scratch, use the requested free travel. Start the measured normal
rebounds one micrometre from the cushion.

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
