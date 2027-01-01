# Architecture

A 9-ball pattern-play trainer. It **generates** a random late-rack layout, **solves**
for the highest run-out-probability pattern, and **renders** it as a top-down table
diagram with pie-shaped position windows and arrowed cue-ball routes. The whole thing
is a static client-side app (Vite + TypeScript, no backend). The solver runs in the
browser. It ships as an installable, fully-offline **PWA** (`vite-plugin-pwa` precaches
every build asset). It is installed onto Android over USB + `adb reverse` to `localhost`
as described in [ADR-0007](docs/adr/0007-installable-offline-pwa-no-hosting.md).
The phone layout has changed since that decision. CSS rotates the table on
portrait phones and places the controls beside the table on short landscape
screens. Pointer input uses `getScreenCTM` in both orientations.

For domain vocabulary (Pattern, Layout, Position Window, Route, Shot Type, Run-out
Probability, etc.) see `CONTEXT.md`. For the load-bearing design decisions see `docs/adr/`.
This file is about *how the modules fit together*.

---

## Module map

Modules grouped by layer, lowest (no project dependencies) first. Everything is under
`src/`.

| Module | Lines | Responsibility | Imports (project) |
| --- | --- | --- | --- |
| `geometry.ts` | 71 | 2D vector math, ray/segment-circle intersection, reflection. Pure, leaf. | None |
| `table.ts` | 94 | Table dimensions, jaw and shelf measurements, `Ball` and `Layout` types, `onTable`. | `geometry` |
| `stroke.ts` | 135 | Cue-ball speed and spin from launch to contact, inverse stroke and tip limits. | None |
| `cushion.ts` | 71 | Cushion impulse, roll-out and sidespin decay between contacts. | `geometry`, `stroke`, `table` |
| `clearance.ts` | 157 | Cue clearance, elevation, launch limits and aim corrections for squirt and swerve. | `cushion`, `geometry`, `shots`(types), `stroke`, `table` |
| `pocket.ts` | 89 | Jaw openings, shelf depth, selected mouth target and scratch checks. | `geometry`, `stroke`, `table` |
| `shots.ts` | 618 | Shot Types, stroke verification, 30°-rule carom path, power and distance traces, obstacle and scratch clearance (ADR-0001/0003/0007). | `clearance`, `cushion`, `geometry`, `pocket`, `stroke`, `table` |
| `throw.ts` | 137 | Systematic throw at contact and the corrected ghost for each stroke. | `clearance`, `cushion`, `geometry`, `shots`, `stroke` |
| `skill.ts` | 670 | Skill Profile (ADR-0002): P(pot) vs cut/distance, max cut, landing-spread sigmas, and type reliability. `SKILL_PROFILES` maps each level to its parameters. | `clearance`, `geometry`, `pocket`, `shots`, `stroke`, `table` |
| `execution.ts` | 156 | Joint pot, scratch and position probabilities from sampled strokes. | `clearance`, `cushion`, `geometry`, `pocket`, `shots`, `skill`, `stroke`, `table`, `throw` |
| `zone.ts` | 739 | Position Window: the `zoneValue` scoring field + `zonePolygons` render approximation. `zoneContext`, `zonePeak`, `zoneBar`, rail-band/proximity logic. | `clearance`, `geometry`, `shots`, `skill`, `stroke`, `table`, `throw` |
| `value.ts` | 193 | Backward value surfaces (ADR-0004): `V_k` rasters built from the 9 down, the shared onward-control gate (`gateFor`, `surfacesForLayout`, `zoneInputsForBall`). | `geometry`, `skill`, `table`, `zone` |
| `route.ts` | 776 | Route proposals, `evaluateRoute`, `recoveryValue` and `finalSafetyRoute`. | `execution`, `geometry`, `pocket`, `shots`, `skill`, `stroke`(types), `table`, `throw`, `value`, `zone` |
| `seed.ts` | 187 | Ball-in-hand seeds: angle×distance grid per pocket + shotline-aligned `alignedCuts`. Produces the beam search's `initialNodes`. | `geometry`, `table`, `shots`, `skill`, `zone`, `value`, `route`, `solver`(types) |
| `solver.ts` | 586 | Beam search over Patterns. `solve`, `solveFromCue`, `previewLegFromCue`, `expandNodes`, `finalize`. The orchestrator. | `explain`, `geometry`, `pocket`, `route`, `seed`, `shots`, `skill`, `stroke`, `table`, `value`, `zone` |
| `explain.ts` | 85 | Explains the stroke, cue setup and position play. | `geometry`, `instruction`, `shots`, `skill`, `solver`(types) |
| `generator.ts` | 110 | Solver-validated layout generation: rejection-sample positions, `solve`, accept on score. `mulberry32` seeded RNG. | `geometry`, `table`, `skill`, `solver`, `shots` |
| `generator.worker.ts` | 6 | Solves generation and profile change requests in a Web Worker. | `generation` |
| `continuation.ts` | 40 | `editCue` applies an exact placement, retains shot history and composes Run-out Probability (ADR-0005). | `geometry`, `skill`(types), `solver`, `table`(types) |
| `generation.ts` | 115 | Generates or solves a Layout, reapplies cue placements, and transfers Patterns and backward grids. | `continuation`, `generator`, `geometry`, `interaction`, `scene`, `skill`, `solver`, `table`(types), `value` |
| `interaction.ts` | 102 | Hit-testing & clamping for drag: point-in-polygon, legal cue position, `wholeTablePolygon`. | `geometry`, `table` |
| `scene.ts` | 162 | Builds a `Scene` (one Pattern step) for the renderer: gathers window polygons, paths, ghosts. Shared by app and snapshot tool. | `geometry`, `table`, `skill`, `solver`, `zone`, `render`, `interaction` |
| `render.ts` | 265 | Pure SVG renderer + `svgToTablePoint` inverse mapping. No DOM events. | `geometry`, `table` |
| `playback.ts` | 163 | Kinematic shot replay (ADR-0006): maps animation time `t` to ball positions along the solver's already-traced geometry under one rolling-friction constant. Pure, no DOM/time. | `geometry`, `shots`, `solver`(types), `stroke` |
| `instruction.ts` | 63 | Shot names, cue setup, cut direction and cue-ball travel for practice controls. | `geometry`, `shots`, `solver`(types), `stroke` |
| `main.ts` | 633 | App entry: DOM wiring, puzzle lifecycle, step navigation, drag handlers (opening cue + alternative leave), the per-shot `requestAnimationFrame` playback loop, calls scene/render. | `continuation`, `generation`, `generator`(types), `geometry`, `instruction`, `interaction`, `playback`, `render`, `scene`, `skill`, `solver`, `table` |

### Dependency layering

```
            geometry            (leaf: pure math)
               │
             table              (board, balls, pockets)
               │
stroke ──► cushion             (friction and spin transfer)
               │
             shots              (cue-ball physics, ADR-0001/0003/0007)
               │
             skill              (player errors and reliability, ADR-0002)
               │
             zone               (Position Window field + polygon)
               │
             value              (backward V_k surfaces, ADR-0004)
               │
execution ─► route              (route candidates + scoring)
            ╱   │
        seed    │
            ╲   │
            solver ── explain   (beam-search orchestrator)
            ├──── continuation  (cue edits and profile replay)
        generator
        (build layout)
            │
        ┌───┴──────┬──────────┬───────────┐
     scene ──    playback   interaction   main  (browser app: events, lifecycle)
       render
```

`playback.ts` is a sibling consumption module: like `scene`/`render` it reads a
solved Pattern, but it produces ball *positions over time* rather than a static
Scene. `main.ts` feeds those positions back through `render.ts` each frame.

Arrows point from a module to the ones it depends on (read top→down = "is built on").
`solver.ts` is the hub: the lower half (geometry through route) is the scoring engine,
the upper half (generator/scene/render/main) is consumption.

---

## How a run-out (Pattern) is calculated

Given a Layout and a Skill Profile, the solver searches for the Pattern with
the highest estimated Run-out Probability.
Order is forced (lowest ball first), so the only decisions are placement, pocket per
ball, shot type, route, and which window to land in.

It is a **two-direction** computation: a backward value pass establishes "how good is
each spot for the rest of the rack", then a forward beam search builds the Pattern,
scoring each leg against those backward surfaces.

```
 solve(layout, skill)                                            [solver.ts]
 │
 │ ── 1. BACKWARD PASS ───────────────────────────────────────  [value.ts]
 │    surfacesForLayout: build from the 9 back to the second ball.
 │    At each cue position, keep the best pocket value for ball k.
 │    Include position comfort and onward control against V_{k+1}.
 │    The 9 needs no onward control. Normalize each grid to its peak.
 │    (Every window the forward search sees is already gated by the
 │     whole tail of the rack, ADR-0004.)
 │
 │            V_9  ──gates──► V_8  ──gates──► V_7 ─► ...
 │
 │ ── 2. SEED (ball in hand) ─────────────────────────────────  [seed.ts]
 │    initialNodes: sample a grid of cue placements for each open pocket
 │    on the first ball. Add cuts that send the cue ball along the next
 │    shot line. Keep placements that pass the pot threshold, onward
 │    gate, and per-pocket selection limits.
 │
 │ ── 3. FORWARD BEAM SEARCH (one ball at a time) ────────────  [solver.ts]
 │    for k = 2 .. N:  nodes = expandNodes(nodes, k)
 │       │
 │       ▼  expandNodes / expandPass:
 │       │
 │       │  zoneTargets(k)         pockets+windows reachable for ball k   [route.ts]
 │       │       │
 │       │       ▼
 │       │  pocketAlternatives()   compare off-center aim points       [solver.ts]
 │       │  routeCandidates(...)   per node: enumerate pocket × shot type [route.ts]
 │       │       │                 × power, FAST prune by zone merit.    [shots.ts]
 │       │       │                 Strict bars span pockets. If no child
 │       │       │                 survives, retry with local bars.
 │       │       ▼
 │       │  tracePot()             correct the contact for throw       [throw.ts]
 │       │  top EVAL_CAP candidates:
 │       │     evaluateRoute()     price sampled strokes                [route.ts]
 │       │     aimStroke()         check shaft clearance and aim       [clearance.ts]
 │       │     evaluateStroke()    aim, speed and both tip offsets      [execution.ts]
 │       │         actual contact → pot, cue path and leave per sample
 │       │     recoveryValue()    compare pockets and exits per leave   [route.ts]
 │       │         on the 9, compare safe pots from that arrival
 │       │       │
 │       │       ▼
 │       │  child.score   = parent.score × conditional factor
 │       │  child.sortKey = parent.sortKey × conditional factor
 │       │                  × complexityDiscount × alignBoost
 │       │                  (sortKey ranks, score is the REPORTED prob)
 │       │       │
 │       │       ▼
 │       │  keep up to BEAM children, favoring distinct leaves
 │       ▼
 │    (each Node carries done[] = shots so far, pending = the shot at ball k)
 │
 │ ── 4. FINALIZE ────────────────────────────────────────────  [solver.ts]
 │    Compare complete finishes with finalSafetyRoute.                  [route.ts]
 │    The planned finish supplies the diagram. A one-ball solve prices it here.
 │    resolveShotZones: use the planned pocket's Position Window for
 │       the diagram and explanation. Remeasure zoneLen and entryDeg.
 │    explainShot: describe the stroke and leave.                [explain.ts]
 │
 ▼
 Pattern { shots: PlannedShot[], score }   ← score = Run-out Probability
```

### Scoring one leg

Each sample contributes its weight times the chance of making the pot.
For position, multiply that contribution by the value of the resulting
leave. A miss, scratch or collision contributes zero to the joint result.
Apply the delivery and window factors to the joint result, then divide
by the pot probability to estimate position given a successful pot.
The first stroke replaces the seed's pot estimate. Later strokes adjust the
pot already priced at arrival. See the [solver guide](docs/solver-guide.md)
for delivery reliability and the remaining uncertainty at the cushion.

`sortKey` (used only for ranking inside the beam) multiplies in a `complexityDiscount`
(prefer simpler routes on near-ties) and `alignBoost` (prefer entries along the next
shot line). Neither changes the reported probability.

---

## Generation loop

```
generatePuzzle(seed, ballCount, skill)                          [generator.ts]
   rng = mulberry32(seed)
   repeat up to MAX_TRIES:
       positions = randomPositions(...)        reject overlaps/cushion/pocket
       quickFeasible(balls)?                    cheap reachability prefilter
       for larger layouts, collect a batch and rank with screenLayout
       for each layout in estimated-quality order:
           pattern = solve(layout, skill, bestScore)  ← full solver above
           if pattern.score ≥ minScore: return       (minScore = perShot ^ ballCount)
           else keep best-so-far
   return best       best complete Pattern, or null if the solver found none
```

A Layout is only ever shown to the player if the solver found a complete Pattern for
it. The 9 is biased toward the foot spot (it racks center and rarely gets cleanly hit).
Screening uses a smaller beam, coarser grids, and coarse route proposals. Its score
only orders candidates. Full validation uses the normal search and separate cached
grids. After the opening shot, a beam can stop when no remaining candidate can beat
the best completed Pattern.

---

## Runtime / UI flow

```
main.ts (DOM ready)
   New Layout     ─► generator.worker.ts ─► generatePuzzle
   Profile change ─► generator.worker.ts ─► solve the same Layout
        │                  │                and replay cue placements
        │                  │
        │          {pattern, layout, backward grids}
        │                  │
        ◄── generation.ts restores zone gates and caches the grids
        │
   renderCurrent() ─► sceneForStep(pattern, step)  [scene.ts]
        │                 gathers window polygons (zonePolygons),
        │                 paths, ghost balls for this step
        └─► renderScene(scene) ─► SVG string        [render.ts]

   Navigation: Reveal opens the first shot. Ball buttons and prev / next select
     shots without playback. All shows the overview, Hide conceals the Pattern.
     CSS rotates the table on small portrait screens. SVG screen transforms
     map pointer input back to table inches in either orientation.

   Playback (opt-in, shot steps only):              [playback.ts + main.ts]
     • Play ─► buildPlayback(shot) ─► ShotPlayback {duration, at(t)}
     • requestAnimationFrame loop: per frame ask at(t) for ball positions,
       build a BARE Scene (overlays suppressed) at those positions, renderScene.
     • Kinematic replay over the traced geometry (ADR-0006): cue approach
       cuePos→ghost, then concurrent object-ball-to-pocket + cue carom along
       `path` to `landing`, under one friction-decel constant. Plays once, then
       auto-advances one step to the next shot's static diagram (overlays
       restored). The final shot stays frozen on its leave, with Again returning
       to the concealed layout. Stop and manual navigation cancel replay.
       main.ts assembles the bare Scene, so render.ts/scene.ts stay independent
       of animation and the snapshot tool is unaffected.

   Interaction (drag):                              [interaction.ts + main.ts]
     • Opening cue drag ─► validate Ball in Hand with legalCuePosition().
     • Alternative Leave ─► clamp to the drawn Position Window and
            preview the current leg with previewLegFromCue().
     • Release after movement ─► editCue() in continuation.ts uses
            solveFromCue() from the selected ball. Only a successful
            continuation replaces the active Pattern and placement history.
     svgToTablePoint() maps pointer px → table inches (render.ts inverse).
```

`scene.ts` and `render.ts` are pure (no DOM events) so the snapshot tool
(`scripts/snapshot.ts`) reuses them headlessly. `main.ts` handles practice controls
and updates the instructions and diagram key for the current shot. The shot picker
and instructions use native popovers so opening them keeps the table in place.

---

## Key invariants & where they live

- **One Position Window, two representations.** `zoneValue` (scoring field, `zone.ts`)
  and `zonePolygons` (drawn polygon) must agree. Disagreement is a bug, not a second
  concept. The forward search and the renderer gate against the *same* backward
  surfaces (`value.ts`).
- **Backward from the 9** (ADR-0004): onward control is `V_{k+1}` gating `V_k`, never
  one ball of lookahead. The gate filters placements. The recovery estimate
  also reads the surfaces to rank continuations after execution errors.
- **Ranking and scoring.** Only `sortKey` includes `complexityDiscount` and
  `alignBoost`. Distance to the next ball affects `positionComfort`, so it
  can change the reported Run-out Probability.
- **Strict and lenient passes.** Strict search compares pockets for the same
  shot. A stronger Route with sidespin can raise the bar for spin Routes
  alone. If expansion produces no children, each moving Route gets its own
  bar for each target in the lenient pass.
- **Skill is one swap point** (ADR-0002): every probability flows from a `SkillProfile`,
  so changing levels keeps the same scoring rules.
```
