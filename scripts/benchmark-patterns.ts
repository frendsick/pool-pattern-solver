// Run with npx vite-node scripts/benchmark-patterns.ts
import { dist } from '../src/geometry';
import { SKILL_PROFILES } from '../src/skill';
import { cushions, exercises, feedback, holdsPosition, matches, recommend } from './pattern-cases';

for (const [level, skill] of Object.entries(SKILL_PROFILES)) {
  console.log(`\nSkill Profile: ${level}\n`);
  console.log('Professional observations | recorded | solver | leave separation');
  for (const example of matches) {
    const { first, last, rails, leave } = example.observed;
    const recorded = `${first}-${last} ${rails || 'direct'}`;
    const [eight, nine] = recommend(example, skill)?.shots ?? [];
    if (!eight?.landing || !eight.path || !nine) {
      console.log(example.id, '|', recorded, '| no complete Pattern');
      continue;
    }
    const route = `${eight.pocket.id}-${nine.pocket.id} ${cushions(eight.path) || 'direct'}`;
    console.log(example.id, '|', recorded, '|', route, '|', dist(leave, eight.landing).toFixed(1), 'in');
  }

  console.log('\nPosition exercises');
  let count = 0;
  for (const exercise of exercises) {
    const held = holdsPosition(recommend(exercise, skill));
    if (held) count++;
    console.log(exercise.id, held ? 'held position' : 'missed target');
  }
  console.log(`${count}/${exercises.length} held position`);

  console.log('\nPlayer examples | shot on 8 | signed spin | cut on 9');
  for (const example of feedback) {
    const [eight, nine] = recommend(example, skill)?.shots ?? [];
    if (!nine) {
      console.log(example.id, '| no complete Pattern');
      continue;
    }
    console.log(example.id, '|', eight.type, cushions(eight.path ?? []) || 'direct',
      '|', eight.sidespin, '|', nine.cutDeg.toFixed(1) + '°');
  }
}
