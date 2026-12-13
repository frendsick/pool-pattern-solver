import { describe, expect, it } from 'vitest';
import { add, dist, distPointSegment, norm, rotate, scale, sub, vec } from '../src/geometry';
import { ballPathToPocketClear, shotGeometry, strokeForRoute, traceShot } from '../src/shots';
import { INTERMEDIATE } from '../src/skill';
import { solve, solveFromCue, type PlannedShot } from '../src/solver';
import { zoneBar, zoneValue } from '../src/zone';
import { BALL_R, pocketById, type PocketId } from '../src/table';

// Constructed drills, in inches. The last coordinate is always the 9.
// A pocket used to place the cue does not prescribe the solver's choice.
type Point = [number, number];

function rack(name: string, cue: Point | null, ...positions: Point[]) {
  const balls = positions.map(([x, y], i) => ({ num: 10 - positions.length + i, pos: vec(x, y) }));
  return { name, cue: cue && vec(...cue), layout: { seed: 0, balls } };
}

function cut(name: string, pocket: PocketId, degrees: number, ...positions: Point[]) {
  const example = rack(name, null, ...positions);
  const ball = example.layout.balls[0].pos;
  const aim = norm(sub(pocketById(pocket).target, ball));
  const contact = sub(ball, scale(aim, 2 * BALL_R));
  const cue = sub(contact, scale(rotate(aim, degrees * Math.PI / 180), 12));
  return { ...example, cue, pocket };
}

function play({ layout, cue }: ReturnType<typeof rack>) {
  const pattern = cue ? solveFromCue(layout, INTERMEDIATE, 0, cue) : solve(layout, INTERMEDIATE);
  expect(pattern?.shots.map(s => s.ball.num)).toEqual(layout.balls.map(b => b.num));
  if (cue) expect(pattern!.shots[0].cuePos).toEqual(cue);
  return pattern!.shots;
}

// The displayed path ends at the planned landing. Retrace longer strokes
// too, with the selected spin, to check both sides of the Position Window.
function expectSpeedRoom(shot: PlannedShot, short: number, long: number) {
  const g = shotGeometry(shot.cuePos, shot.ball.pos, shot.pocket, shot.ghost)!;
  const zone = shot.zone!;
  const obstacles = [zone.ball, ...zone.obstacles];
  const bar = zoneBar(zone, INTERMEDIATE, 0, shot.windowRef!);
  for (let delta = -short; delta <= long; delta += 0.5) {
    const trace = traceShot(g, shot.type!, shot.travel + delta, obstacles, { sidespin: shot.sidespin });
    expect(trace.outcome).toBe('ok');
    const stroke = strokeForRoute(g, shot.type!, shot.sidespin, trace.powerTravel, INTERMEDIATE.hitMax, obstacles);
    expect(stroke).not.toBeNull();
    expect(zoneValue(trace.end, zone, INTERMEDIATE)).toBeGreaterThanOrEqual(bar);
  }
}

describe('golden: keep position when the cue is already on line', () => {
  it.each([
    cut('straight 7 with the 8 up table', 'BR', 0, [70, 15], [84, 33], [43, 19]),
    cut('straight 7 with an angle to come back for the 9', 'TL', 0, [35, 31], [24, 15], [78, 27]),
  ])('$name', example => {
    const [first, next] = play(example);
    // Contact already gives a short, open pot. A direct roll within one
    // diamond can improve the angle for the 8 without a return off a rail.
    expect(first.rails).toBe(0);
    expect(first.travel).toBeLessThan(12.5);
    expect(next.cutDeg).toBeLessThan(30);
    expect(dist(next.cuePos, next.ball.pos)).toBeLessThan(25);
  });

  it('keeps the 7 close and shortens the approach to the 8 after a straight 6', () => {
    const example = cut('straight 6', 'BL', 0, [30, 12], [18, 29], [69, 18], [84, 32]);
    const [six, seven, eight] = play(example);
    // Stopping and rolling six inches on the 7 left a 53-inch approach
    // to the 8. The four-inch stun from there needed a tip offset of 0.70R.
    expect(six.rails).toBe(0);
    expect(six.travel).toBeLessThan(12.5); // stay within one diamond
    expect(seven.cutDeg).toBeLessThan(30);
    expect(dist(seven.cuePos, seven.ball.pos)).toBeLessThan(25);
    expect(dist(eight.cuePos, eight.ball.pos)).toBeLessThan(37.5);
  });

  it.each([
    cut('small cut with the 8 across the shot line', 'TR', 3, [70, 30], [85, 15], [41, 27]),
    cut('take the tangent toward the top rail', 'BR', 20, [70, 15], [84, 33], [40, 14]),
    cut('move down table with the 6 near the end rail', 'TR', -19, [63, 34], [82, 16], [44, 23], [30, 35], [38, 12]),
  ])('$name', example => {
    // The natural departure reaches the next shot within two diamonds.
    const [first, next] = play(example);
    expect(first.travel).toBeLessThan(25);
    expect(first.rails).toBe(0);
    expect(next.cutDeg).toBeLessThan(30);
  });

  it('keeps the 7 close and leaves a nearly straight 8', () => {
    const example = cut('draw back for the 8', 'BR', 17, [72, 16], [84, 38], [46, 27], [33, 11]);
    const [six, seven, eight] = play(example);
    // A short pot on the 7 can take more cut and still leave a simple 8.
    expect(six.travel).toBeLessThan(25);
    expect(six.rails).toBe(0);
    expect(dist(seven.cuePos, seven.ball.pos)).toBeLessThan(25);
    expect(seven.potProb).toBeGreaterThan(0.95);
    expect(dist(eight.cuePos, eight.ball.pos)).toBeLessThan(25);
    expect(eight.cutDeg).toBeLessThan(10);
  });
});

describe('golden: avoid a losing line', () => {
  it.each([
    cut('straight into a side pocket', 'BS', 0, [50, 13], [33, 25], [69, 35]),
    cut('corner with the next ball below the shot line', 'TL', 0, [16, 36], [24, 19], [64, 29], [81, 18]),
    cut('corner with a full return across the table ahead', 'TR', 0, [80, 40], [70, 20], [29, 34], [15, 11], [91, 14]),
  ])('$name', example => {
    const [first] = play(example);
    const others = example.layout.balls.slice(1).map(b => b.pos);
    const danger = shotGeometry(example.cue, first.ball.pos, pocketById(example.pocket))!;
    // Running through the object ball into the same pocket loses the rack.
    expect(traceShot(danger, 'follow', danger.dBallPocket + 5, others).outcome).toBe('scratch');
    const chosen = shotGeometry(example.cue, first.ball.pos, first.pocket, first.ghost)!;
    const trace = traceShot(chosen, first.type!, first.travel, others, { sidespin: first.sidespin });
    expect(trace.outcome).toBe('ok');
  });

  it.each([
    { ...rack('7 covers the top left', [59, 27], [38, 31], [20, 40], [61, 40], [34, 14]), blocked: 'TL' },
    { ...rack('6 covers the bottom right', [36, 20], [55, 25], [77, 13], [71, 30], [87, 16], [31, 22]), blocked: 'BR' },
    { ...rack('8 covers the bottom left', [52, 19], [32, 20], [17, 11], [61, 26]), blocked: 'BL' },
  ] as const)('$name', example => {
    const [first] = play(example);
    const others = example.layout.balls.slice(1).map(b => b.pos);
    expect(ballPathToPocketClear(first.ball.pos, pocketById(example.blocked), others)).toBe(false);
    expect(ballPathToPocketClear(first.ball.pos, first.pocket, others)).toBe(true);
  });

  it.each([
    rack('8 blocks the long follow toward the 7', [38, 25], [61, 19], [82, 34], [72, 23], [33, 11]),
    rack('7 blocks the direct path toward the 6', [75, 18], [45, 28], [23, 16], [32, 29], [69, 28], [79, 40]),
    rack('8 near the tangent below the 7', [38, 25], [61, 19], [82, 34], [70, 19], [33, 11]),
  ])('$name', example => {
    // A short recovery is available with more than three quarters of a radius to spare.
    const [first, next, blocker] = play(example);
    expect(first.travel).toBeLessThan(25);
    const path = first.path!;
    expect(path.length).toBeGreaterThan(1);
    for (let i = 1; i < path.length; i++) {
      expect(distPointSegment(blocker.ball.pos, path[i - 1], path[i])).toBeGreaterThan(2.75 * BALL_R);
    }
    expect(next.cutDeg).toBeLessThan(30);
  });
});

describe('golden: leave space for the stroke', () => {
  it.each([
    rack('8 behind a straight 7', null, [32, 15], [44, 20], [69, 35]),
    rack('7 behind a straight 6', null, [68, 31], [57, 24], [26, 19], [83, 12]),
    rack('6 behind a straight 5', null, [72, 16], [60, 22], [34, 34], [21, 12], [84, 33]),
  ])('Ball in Hand with $name', example => {
    const [first, ...later] = play(example);
    // With free placement there is room for a level cue. Check the first
    // eight inches behind the white, without requiring a particular angle.
    const back = norm(sub(first.cuePos, first.ghost));
    const bridge = add(first.cuePos, scale(back, 8));
    for (const shot of later) {
      expect(distPointSegment(shot.ball.pos, first.cuePos, bridge)).toBeGreaterThan(BALL_R);
    }
    expect(first.cutDeg).toBeLessThan(40);
  });
});

describe('golden: plan beyond the next pot', () => {
  it.each([
    cut('6 to a middle-table 7 and left-end 8', 'BR', 12, [76, 13], [42, 21], [14, 36], [23, 19]),
    cut('5 to a 6 and 7 across the table', 'BL', -19, [24, 14], [62, 16], [83, 32], [56, 38], [49, 23]),
    cut('5 to a 6 with a corner 7', 'BL', -12, [26, 16], [64, 27], [82, 12], [52, 10], [28, 36]),
  ])('$name', example => {
    // Avoid leaving a thin cut or forcing the second ball to rescue
    // position with another trip around the table.
    const [, second, third] = play(example);
    expect(second.cutDeg).toBeLessThan(25);
    expect(second.travel).toBeLessThan(25);
    expect(third.cutDeg).toBeLessThan(30);
  });

  it('keeps the approach to the 8 short and leaves room to reach the 9', () => {
    const example = cut('8 near the right rail', 'TL', 14, [23, 36], [61, 21], [83, 32], [32, 18]);
    const [, seven, eight, nine] = play(example);
    expect(seven.cutDeg).toBeLessThan(25);
    expect(seven.travel).toBeLessThan(25);
    // A little more cut on a close 8 gives a full diamond of room for the 9.
    expect(dist(eight.cuePos, eight.ball.pos)).toBeLessThan(25);
    expect(eight.cutDeg).toBeLessThan(35);
    expect(eight.potProb).toBeGreaterThan(0.95);
    expectSpeedRoom(eight, 7, 7);
    expect(nine.cutDeg).toBeLessThan(15);
  });

  it('leaves room for speed error on the way to the 7 near the top rail', () => {
    const example = cut('top rail', 'BR', 16, [71, 11], [42, 34], [12, 18], [23, 41]);
    const [first, next] = play(example);
    expect(next.cutDeg).toBeLessThan(20);
    // The shorter draw has more room beyond its target than before it.
    expectSpeedRoom(first, 2, 5);
  });

  it.each([
    cut('short tangent into the 8 line', 'TL', 17, [27, 38], [15, 17], [61, 12]),
    cut('approach the 8 from the bottom left', 'BL', -21, [27, 16], [66, 28], [78, 38]),
  ])('$name', example => {
    const [first, next] = play(example);
    // Running along the line gives room for speed error. A perpendicular
    // crossing can reach the same center but quickly leaves the window.
    if (first.travel > 2 * BALL_R) {
      expect(first.entryDeg).not.toBeNull();
      expect(first.entryDeg!).toBeLessThan(30);
      expect(first.zoneLen!).toBeGreaterThan(2 * BALL_R);
    }
    expect(next.cutDeg).toBeLessThan(20);
  });
});

describe('golden: recover from an imperfect leave', () => {
  it('7 from the low side', () => {
    const example = rack('7 from the low side', [38, 25], [61, 19], [82, 34], [33, 11]);
    const [first, next] = play(example);
    expect(first.zoneLen!).toBeGreaterThan(6);
    expect(dist(next.cuePos, next.ball.pos)).toBeLessThan(25);
    expect(next.cutDeg).toBeLessThan(35);
  });

  it('keeps room for extra pace from below the pot line on the 6', () => {
    const example = rack('6 from below the pot line', [75, 18], [45, 28], [23, 16], [69, 28], [79, 40]);
    const [six, seven] = play(example);
    // The softest pot reaches the near edge of the window. A shorter
    // stroke fails the pot-pace check, even where the path is in the window.
    expectSpeedRoom(six, 0, 6);
    expect(dist(seven.cuePos, seven.ball.pos)).toBeLessThan(25);
    expect(seven.cutDeg).toBeLessThan(15);
    expect(seven.potProb).toBeGreaterThan(0.9);
    expectSpeedRoom(seven, 7, 7);
  });

  it('leaves a nearly straight 8 from the high side of the 7', () => {
    const example = rack('7 from the high side', [38, 36], [61, 19], [82, 34], [33, 11]);
    const [seven, eight, nine] = play(example);
    // The short approach used to leave a 31° cut and a two-cushion return.
    // The direct draw on the 8 has a full diamond of room for speed error.
    expectSpeedRoom(seven, 1, 6);
    expect(seven.rails + eight.rails).toBe(0);
    expect(dist(eight.cuePos, eight.ball.pos)).toBeLessThan(37.5);
    expect(eight.cutDeg).toBeLessThan(10);
    expect(eight.potProb).toBeGreaterThan(0.8);
    expectSpeedRoom(eight, 6, 7);
    expect(nine.cutDeg).toBeLessThan(10);
  });

  it('keeps a full diamond of room from above the pot line on the 6', () => {
    const example = rack('6 from above the pot line', [73, 31], [45, 28], [23, 16], [69, 28], [79, 40]);
    const [six, seven, eight] = play(example);
    expectSpeedRoom(six, 7, 7);
    expect(dist(seven.cuePos, seven.ball.pos)).toBeLessThan(27);
    expect(seven.cutDeg).toBeLessThan(35);
    expect(seven.potProb).toBeGreaterThan(0.85);
    expect(eight.cutDeg).toBeLessThan(10);
  });
});

describe('player preference: avoid a forced side pot beyond the stroke limit', () => {
  it.each([
    { ...cut('left spin to the bottom side line', 'BL', -17, [26, 15], [58, 17], [84, 36], [44, 10]),
      spin: -0.625, travel: 102.9 },
    { ...cut('right spin to the top side line', 'TL', 17, [26, 35], [58, 33], [84, 16]),
      spin: 0.625, travel: 94 },
    { ...cut('right spin to return from the far cushion', 'BR', 17, [74, 15], [42, 17], [16, 39]),
      spin: 0.625, travel: 94.8 },
  ] as const)('$name', example => {
    const [first, next] = play(example);
    // Replay the former one-cushion follow. The side pot required more
    // speed than the player can deliver once the cushion losses are included.
    const g = shotGeometry(example.cue, first.ball.pos, pocketById(example.pocket))!;
    const obstacles = example.layout.balls.slice(1).map(b => b.pos);
    const trace = traceShot(g, 'follow', example.travel, obstacles, { sidespin: example.spin });
    expect(trace).toMatchObject({ outcome: 'ok', rails: 1 });
    expect(strokeForRoute(g, 'follow', example.spin, trace.powerTravel, Infinity)).not.toBeNull();
    expect(strokeForRoute(g, 'follow', example.spin, trace.powerTravel, INTERMEDIATE.hitMax)).toBeNull();

    // A direct leave within one diamond still gives a small cut.
    expect(first).toMatchObject({ rails: 0, sidespin: 0 });
    expect(first.travel).toBeLessThan(12.5);
    expect(dist(next.cuePos, next.ball.pos)).toBeLessThan(37.5);
    expect(next.cutDeg).toBeLessThan(15);
  });
});
