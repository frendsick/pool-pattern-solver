"""Read initial states on stdin. Return only pooltool observations on stdout."""
import json
import sys
from math import hypot

import pooltool as pt
from pooltool.evolution import SimulationEngine
from pooltool.objects.table.specs import PocketTableSpecs

if pt.__version__ != "1.0.1":
    raise RuntimeError("Use pooltool-billiards==1.0.1 for this reference")

ENGINE = SimulationEngine(is_3d=False, resolver=pt.physics.Resolver.default(False))
INCH = 0.0254
# Rotate the solver table 90 degrees counterclockwise, preserving handedness.
POCKETS = {"lb": "TL", "lc": "TS", "lt": "TR", "rb": "BL", "rc": "BS", "rt": "BR"}


def xy(p):
    return ((50 - p["y"]) * INCH, p["x"] * INCH)


def position(rvw):
    x, y, _ = rvw[0]
    return {"x": y / INCH, "y": 50 - x / INCH}


def velocity(event, initial=False):
    cue = event.get_ball("cue", initial=initial)
    vx, vy, _ = cue.state.rvw[1]
    return {"x": vy, "y": -vx, "speed": hypot(vx, vy), "spin": cue.params.R * cue.state.rvw[2, 2]}


def simulate(case):
    table = pt.Table.from_table_specs(PocketTableSpecs(
        l=100 * INCH, w=50 * INCH, corner_pocket_width=4.5 * INCH,
    ))
    speed = case["speed"]
    direction = case["direction"]
    dx, dy = -direction["y"], direction["x"]
    x, y = xy(case["start"])
    # Avoid the ambiguous initial touching state at impact.
    gap = 1e-6 if case["kind"] == "cushion" else 0
    cue = pt.Ball.create("cue", xy=(x - gap * dx, y - gap * dy))
    omega = speed / cue.params.R
    roll = case["roll"] * omega
    cue.state.rvw[1] = [dx * speed, dy * speed, 0]
    cue.state.rvw[2] = [-dy * roll, dx * roll, case["spin"] * omega]
    cue.state.s = pt.constants.rolling if case["roll"] == 1 else pt.constants.sliding
    balls = [cue]
    for key in ("eight", "nine"):
        if key in case:
            balls.append(pt.Ball.create(key, xy=xy(case[key])))
    system = pt.System(cue=pt.Cue(cue_ball_id="cue", V0=0), table=table, balls=balls)
    result = pt.simulate(system, engine=ENGINE)
    contacts, pots = [], {}
    contact = departure = None
    disturbed = False
    for event in result.events:
        kind = event.event_type.value
        if kind == "ball_pocket":
            ball, pocket = event.ids
            pots[ball] = POCKETS[pocket]
        if kind == "ball_ball":
            if "nine" in event.ids:
                disturbed = True
            elif departure is None:
                initial = event.get_ball("cue", initial=True).state.rvw
                vx, vy, _ = initial[1]
                wx, wy, _ = initial[2]
                speed = hypot(vx, vy)
                contact = dict(speed=speed, roll=cue.params.R * (dx * wy - dy * wx) / speed)
                departure = velocity(event)
        if "cue" in event.ids and kind in ("ball_linear_cushion", "ball_circular_cushion"):
            rvw = event.get_ball("cue", initial=False).state.rvw
            contacts.append(dict(position(rvw), incoming=velocity(event, initial=True), outgoing=velocity(event)))
    if "eight" in case and departure is None:
        raise RuntimeError("No cue to 8 contact")
    return dict(contact=contact, departure=departure, contacts=contacts, pots=pots, disturbed=disturbed,
                end=position(result.balls["cue"].state.rvw))


json.dump([simulate(case) for case in json.load(sys.stdin)], sys.stdout)
