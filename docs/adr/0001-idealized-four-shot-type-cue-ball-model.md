# Idealized four-shot-type cue-ball model, no physics engine

Status: Accepted, amended by [ADR-0007](./0007-sidespin-as-orthogonal-control-axis.md) for sidespin.

The solver predicts cue-ball travel with four idealized shot types: stop, follow (natural roll angle), stun (tangent line), and draw. Each fixes a departure direction off the object ball, with travel distance as the free speed parameter and mirror-law rail rebounds. We deliberately rejected a time-stepped physics simulation: the knowledgebase (Dr. Dave's pattern-play principles, the PoolDawg zone-play article) *teaches* in exactly this idealized vocabulary, so a pattern the solver finds is by construction explainable in the same terms it is drawn and annotated with. A physics engine would find routes no principle can name and make "ease of execution" scoring murky.

## Original consequences

- Sidespin is modeled by ADR-0007 as an orthogonal control axis. Its first implementation changes cushion rebound only. Later [amendments to ADR-0007](./0007-sidespin-as-orthogonal-control-axis.md#amendment-for-56) account for throw, squirt, and swerve.
- Routes the model cannot express (banks, masse, and deferred sidespin effects) are invisible to the solver. The "best" pattern is best within the idealized vocabulary only.

## Amendment for [#50](https://github.com/frendsick/pool-pattern-solver/issues/50)

A Shot Type describes the action at contact. The same low tip position
can produce draw, stun, or follow as the approach gets longer. Search
still proposes named caroms. It now includes stun-run-through between
stun and follow. A drag draw reaches the touch-of-low carom after losing
most of its backspin on the cloth.

We solve for cue-ball launch speed and vertical tip position from the
requested impact. A level cue must fit both offsets inside the same
[practical tip limit](https://drdavepoolinfo.com/bd_articles/2009/april09.pdf).
The selected stroke must also reach contact within the player's power
limit. This keeps the search analytical and the app usable offline.
The [reference simulation](../physics-benchmark.md) runs separately.
