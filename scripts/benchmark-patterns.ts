// Run with npx vite-node scripts/benchmark-patterns.ts
import { compare, feedback, lessons, matches, recommend } from './pattern-cases';

for (const [source, cases] of Object.entries({ matches, lessons, feedback })) {
  let count = 0;
  for (const example of cases) {
    const result = compare(example, recommend(example));
    if (result.accepted) count++;
    console.log(result.accepted ? 'OK  ' : 'MISS', example.id.padEnd(12), result.detail);
  }
  console.log(`${source}: ${count}/${cases.length} accepted\n`);
}
