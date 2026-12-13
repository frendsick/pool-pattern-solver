// From the repo root, with the offline reference environment activated:
// npx vite-node scripts/benchmark-physics.ts
import { execFileSync } from 'node:child_process';
import { type TraceResult } from '../src/shots';
import { dist, type Vec } from '../src/geometry';
import { angleDelta, banks, consequence, cushionDeltas, measured, pockets, rebounds, shallowRailCuts, shots,
  type Reference } from './physics-cases';

const routes = shots();
const paths = banks();
const approaches = [
  ...pockets().map(c => ({ ...c, label: `BS offset ${c.offset} in` })),
  ...shallowRailCuts().map(c => ({ ...c, label: 'TL rail cut' })),
];
const inputs = [...routes.map(c => c.launch), ...[...paths, ...approaches, ...measured].map(c => c.impact)];
const results: Reference[] = JSON.parse(execFileSync('python', ['scripts/pooltool_reference.py'], {
  input: JSON.stringify(inputs), encoding: 'utf8',
}));
if (results.length !== inputs.length) throw new Error('Incomplete pooltool results');

function position(p: Vec) {
  return '(' + p.x.toFixed(2) + ', ' + p.y.toFixed(2) + ')';
}

function rest(a: { trace: TraceResult }, ref: Reference) {
  return ref.pots.cue || a.trace.outcome !== 'ok' ? '-' : dist(a.trace.end, ref.end).toFixed(1);
}

function rails({ sequence, actual, angles, chords }: ReturnType<typeof rebounds>) {
  const format = (values: number[]) => values.map(a => a.toFixed(1)).join(',') || '-';
  return `${sequence || '-'}/${actual || '-'} ${format(angles)} / ${format(chords)}`;
}

console.log('Solver minus pooltool. Speeds in m/s, angles in degrees, rest error in inches.');
console.log('Rail angle deltas compare each traced leg with the immediate rebound / chord to the next cushion or rest.');
console.log('Shot | side / tip limit | height/R | launch | impact | impact roll | impact speed delta | roll delta | departure | separation speed delta | rails and rebound deltas | rest | 8 | consequence');
for (const c of routes) {
  const ref = results.shift()!;
  const departure = ref.departure!;
  const label = c.plan ? `plan ${c.name} (${c.plan.type})` : c.name;
  console.log([label, c.impact.spin, c.stroke.height.toFixed(3), c.launch.speed.toFixed(3),
    c.impact.speed.toFixed(3), c.impact.roll.toFixed(3),
    (c.impact.speed - ref.contact!.speed).toFixed(5), (c.impact.roll - ref.contact!.roll).toFixed(5),
    angleDelta(c.tangent, departure).toFixed(1),
    (c.separation - departure.speed).toFixed(3), rails(rebounds(c.trace, ref)), rest(c, ref),
    c.pocket + '/' + (ref.pots.eight ?? 'miss'), consequence(c, ref)].join(' | '));
  if ((c.plan || c.trace.rails) && !ref.pots.cue) {
    console.log(`  predicted ${position(c.trace.end)}, pooltool ${position(ref.end)}`);
  }
}
console.log('\nRolling cue | spin | speed | rails and rebound deltas | rest | speed and Rω deltas at pooltool incidence (m/s)');
for (const c of paths) {
  const ref = results.shift()!;
  const impulses = cushionDeltas(ref).map(d => `${d.side} ${d.speed.toFixed(3)}/${d.spin.toFixed(3)}`);
  console.log(['two rails', c.impact.spin, c.impact.speed.toFixed(3), rails(rebounds(c.trace, ref)),
    rest(c, ref), impulses.join(', ')].join(' | '));
}
console.log('\nPocket approach | speed | solver | pooltool | rest');
for (const c of approaches) {
  const ref = results.shift()!;
  console.log([c.label, c.impact.speed.toFixed(3), c.trace.outcome, ref.pots.cue ?? 'no pot', rest(c, ref)].join(' | '));
}
console.log('\nMeasured normal rebound (snooker) | observed | solver delta | pooltool delta');
for (const c of measured) {
  const speed = results.shift()!.contacts[0].outgoing.speed;
  console.log([c.impact.speed, c.observed, c.predicted - c.observed, speed - c.observed]
    .map(x => x.toFixed(2)).join(' | '));
}
