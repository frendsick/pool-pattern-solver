import { describe, expect, it } from 'vitest';
import { vec } from '../src/geometry';
import { MAX_X, MAX_Y, MIN_X, pocketById } from '../src/table';
import { compare, cushions, feedback, lessons, recommend } from '../scripts/pattern-cases';

describe('fixed 8 and 9 comparisons', () => {
  it('keeps rail order and skips endpoints and carom vertices', () => {
    const path = [vec(MAX_X, 12), vec(23, 24), vec(MIN_X, 43), vec(12, MAX_Y), vec(17, 26)];
    expect(cushions(path)).toBe('LT');
    expect(cushions(path.reverse())).toBe('TL');
  });

  it('requires both pots and one complete accepted Route, including the leave', () => {
    const example = lessons[0];
    const pattern = recommend(example)!;
    const [first, last] = pattern.shots;
    first.type = 'stop';
    first.path = [vec(48, 26)];
    first.pocket = pocketById('BR');
    last.pocket = pocketById('TS');
    first.landing = vec(48, 26);
    expect(compare(example, pattern).accepted).toBe(true);
    first.landing = vec(52, 26);
    expect(compare(example, pattern).accepted).toBe(false);
    first.pocket = pocketById('BL');
    expect(compare(example, pattern).accepted).toBe(true);
    last.pocket = pocketById('TL');
    expect(compare(example, pattern).accepted).toBe(false);
    expect(compare(example, null).accepted).toBe(false);
  });

  it('checks spin only when the reference specifies it', () => {
    const example = feedback[1];
    const pattern = recommend(example)!;
    const [first, last] = pattern.shots;
    first.pocket = pocketById('BR');
    last.pocket = pocketById('TR');
    first.landing = vec(50, 38);
    first.path = [first.ghost, vec(MAX_X, 25), first.landing];
    first.sidespin = 0.5;
    expect(compare(example, pattern).accepted).toBe(true);
    first.sidespin = 0;
    expect(compare(example, pattern).accepted).toBe(false);
    const accepted = [{ ...example.accepted[0], spin: undefined }];
    expect(compare({ ...example, accepted }, pattern).accepted).toBe(true);
  });
});
