import { dist, vec, type Vec } from '../src/geometry';
import { INTERMEDIATE } from '../src/skill';
import { solve, solveFromCue, type Pattern } from '../src/solver';
import { MIN_X, MIN_Y, MAX_X, MAX_Y, type PocketId } from '../src/table';

interface Route {
  eight: PocketId;
  nine: PocketId;
  rails: string;
  leave: Vec;
  radius: number;
  spin?: number[];
  stop?: boolean;
}

export interface Example {
  id: string;
  cue: Vec | null;
  eight: Vec;
  nine: Vec;
  accepted: Route[];
}

// Source keys and scoring conventions are in docs/pattern-benchmark.md.
function match(id: string, cue: Vec, eight: Vec, nine: Vec, first: PocketId,
               last: PocketId, leave: Vec, rails = ''): Example {
  return { id, cue, eight, nine, accepted: [{ eight: first, nine: last, rails, leave, radius: 12.5 }] };
}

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
  match('Lechner 8', vec(20.98, 17.75), vec(36.38, 14.56), vec(23.79, 25.16),
    'BR', 'TL', vec(34.33, 12.49)),
  match('Shaw 19', vec(49.42, 23.23), vec(20.18, 15.2), vec(22.89, 25.65),
    'BL', 'BL', vec(40.91, 38.44), 'LT'),
];

export const lessons: Example[] = [
  {
    id: 'Either corner', cue: null, eight: vec(50, 25), nine: vec(50, 38),
    accepted: [
      { eight: 'BL', nine: 'TS', rails: '', leave: vec(52, 26), radius: 2.25, stop: true },
      { eight: 'BR', nine: 'TS', rails: '', leave: vec(48, 26), radius: 2.25, stop: true },
    ],
  },
  {
    id: 'Stop for 9', cue: null, eight: vec(70, 15), nine: vec(84, 33),
    accepted: [{ eight: 'BR', nine: 'TR', rails: '', leave: vec(68, 16), radius: 2.25, stop: true }],
  },
];

const rightRail = { eight: 'BR', nine: 'TR', rails: 'R', leave: vec(50, 38), radius: 8 } as const;

export const feedback: Example[] = [
  {
    id: 'One rail', cue: vec(53, 20), eight: vec(74, 15), nine: vec(42, 17),
    accepted: [{ eight: 'BR', nine: 'BS', rails: 'R', leave: vec(33, 36), radius: 10, spin: [0.5, 0.625] }],
  },
  {
    id: 'Short', cue: vec(62.2333134901, 18.099436792), eight: vec(74, 15), nine: vec(67, 40),
    accepted: [{ ...rightRail, spin: [0.5, 0.625] }],
  },
  {
    id: 'Long', cue: vec(32.8493425645, 24.147763225), eight: vec(74, 15), nine: vec(67, 40),
    accepted: [{ ...rightRail, spin: [0.25] }],
  },
];

export function recommend(example: Example) {
  const balls = [{ num: 8, pos: example.eight }, { num: 9, pos: example.nine }];
  const layout = { balls, seed: 0 };
  return example.cue ? solveFromCue(layout, INTERMEDIATE, 0, example.cue) : solve(layout, INTERMEDIATE);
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

export function compare(example: Example, pattern: Pattern | null) {
  const [first, last] = pattern?.shots ?? [];
  if (!first?.landing || !first.path || !last) return { accepted: false, detail: 'no complete Pattern' };
  const landing = first.landing;
  const rails = cushions(first.path);
  const accepted = example.accepted.some(route =>
    route.eight === first.pocket.id && route.nine === last.pocket.id &&
    route.rails === rails && dist(landing, route.leave) <= route.radius &&
    (!route.stop || first.type === 'stop') &&
    (!route.spin || route.spin.includes(first.sidespin)));
  const expected = example.accepted.map(r => {
    const spin = r.spin ? ' spin ' + r.spin.join('/') : r.stop ? ' stop' : '';
    return `${r.eight}-${r.nine} ${r.rails || 'direct'}${spin}, ${dist(landing, r.leave).toFixed(1)} in from target`;
  });
  const actual = `${first.pocket.id}-${last.pocket.id} ${rails || 'direct'} ${first.type} spin ${first.sidespin}`;
  return { accepted, detail: actual + ' | reference ' + expected.join(' or ') };
}
