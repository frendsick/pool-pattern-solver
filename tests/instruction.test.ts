import { expect, it } from 'vitest';
import { vec } from '../src/geometry';
import { shotInstruction, shotName } from '../src/instruction';

const shot = {
  cuePos: vec(10, 10), ghost: vec(20, 10), ball: { num: 8, pos: vec(22, 11) },
  type: 'follow', sidespin: 0, cutDeg: 26.56, rails: 0, travel: 18.4,
} as const;

it('gives the shooter a cut direction and post-contact distance on direct shots', () => {
  expect(shotInstruction(shot, 9)).toBe('Cut 27° left with follow.\nSend the cue ball 18″ for the 9.');
});

it('distinguishes cut direction from sidespin and keeps the rail count', () => {
  const low = { ...shot, ball: { num: 8, pos: vec(22, 9) }, type: 'lowTouch', sidespin: -0.5, rails: 1 } as const;
  expect(shotName(low)).toBe('Touch of low with left spin');
  expect(shotInstruction(low, 9)).toBe(
    'Cut 27° right with a touch of low and left spin.\nSend the cue ball 18″ off one rail for the 9.',
  );
});

it('gives the final route without naming a next ball', () => {
  expect(shotInstruction({ ...shot, rails: 2 }, undefined))
    .toBe('Cut 27° left with follow.\nSend the cue ball 18″ off 2 rails.');
});

it('does not present the stop shot risk allowance as travel', () => {
  const stop = { ...shot, cutDeg: 0, type: 'stop', travel: 0.5 } as const;
  expect(shotInstruction(stop, 9)).toBe('Hit straight on. Stop the cue ball at contact.');
});

it('does not assign a side when the angle rounds to zero', () => {
  expect(shotInstruction({ ...shot, cutDeg: 0.1, sidespin: 0.5 }, 9))
    .toBe('Hit straight on with follow and right spin.\nSend the cue ball 18″ for the 9.');
});
