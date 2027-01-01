import { dist, norm, scale, sub, vec, type Vec } from '../src/geometry';
import { INTERMEDIATE } from '../src/skill';
import { solve, solveFromCue, type Pattern } from '../src/solver';
import { BALL_R, MIN_X, MIN_Y, MAX_X, MAX_Y, pocketById, type PocketId } from '../src/table';

export interface Example {
  id: string;
  cue: Vec | null;
  eight: Vec;
  nine: Vec;
}

// Source keys and coordinate conventions are in docs/pattern-benchmark.md.
function match(id: string, cue: Vec, eight: Vec, nine: Vec, first: PocketId,
               last: PocketId, leave: Vec, rails = '') {
  return { id, cue, eight, nine, observed: { first, last, leave, rails } };
}

const lechner = match('Lechner 8', vec(20.98, 17.75), vec(36.38, 14.56), vec(23.79, 25.16),
  'BR', 'TL', vec(34.33, 12.49));

export const matches = [
  match('Filler 5', vec(57.44, 24.23), vec(70.59, 32.79), vec(14.08, 43.13),
    'TR', 'TL', vec(60.45, 31.57)),
  match('Filler 11', vec(74.17, 38.09), vec(33.73, 20.52), vec(22.18, 24.23),
    'BL', 'BL', vec(31.27, 31.86)),
  match('Gomez 8', vec(53.7, 25), vec(73.88, 14.73), vec(15.15, 25.35),
    'BR', 'BL', vec(46.74, 32.15)),
  match('Gomez 10', vec(24.58, 27.32), vec(16.19, 33.28), vec(26.66, 25.18),
    'TL', 'BS', vec(15.49, 33.48)),
  match('Lechner 1', vec(40.29, 23.5), vec(61.38, 15.42), vec(20.55, 27.98),
    'BR', 'TL', vec(47.2, 15.38)),
  lechner,
  match('Shaw 19', vec(49.42, 23.23), vec(20.18, 15.2), vec(22.89, 25.65),
    'BL', 'BL', vec(40.91, 38.44), 'LT'),
];

// Preserve the approach distance to the 8, removing only the small cut.
const aim = norm(sub(pocketById('BR').target, lechner.eight));
export const exercises: Example[] = [
  { id: 'Straightened Lechner 8', eight: lechner.eight, nine: lechner.nine,
    cue: sub(lechner.eight, scale(aim, dist(lechner.eight, lechner.cue))) },
  { id: 'Ball in Hand', cue: null, eight: vec(70, 15), nine: vec(84, 33) },
];

export const feedback = [
  { id: 'One rail', cue: vec(53, 20), eight: vec(74, 15), nine: vec(42, 17) },
  { id: 'Short', cue: vec(62.2333134901, 18.099436792), eight: vec(74, 15), nine: vec(67, 40) },
  { id: 'Long', cue: vec(32.8493425645, 24.147763225), eight: vec(74, 15), nine: vec(67, 40) },
];

export function holdsPosition(pattern: Pattern | null): boolean {
  const [first, last] = pattern?.shots ?? [];
  return !!first?.landing && !!last && first.rails === 0 &&
    dist(first.landing, first.ghost) <= 2 * BALL_R && last.cutDeg <= 10;
}

export function recommend(example: Example, skill = INTERMEDIATE) {
  const balls = [{ num: 8, pos: example.eight }, { num: 9, pos: example.nine }];
  const layout = { balls, seed: 0 };
  return example.cue ? solveFromCue(layout, skill, 0, example.cue) : solve(layout, skill);
}

export function cushions(path: Vec[]) {
  // Ignore the ghost, the landing and the extra vertices in a curved carom.
  return path.slice(1, -1).map(({ x, y }) => {
    if (Math.abs(x - MIN_X) < 1e-6) return 'L';
    if (Math.abs(x - MAX_X) < 1e-6) return 'R';
    if (Math.abs(y - MIN_Y) < 1e-6) return 'B';
    if (Math.abs(y - MAX_Y) < 1e-6) return 'T';
    return '';
  }).join('');
}
