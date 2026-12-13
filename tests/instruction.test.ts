import { expect, it } from 'vitest';
import { vec } from '../src/geometry';
import { cueSetup, shotInstruction, shotName } from '../src/instruction';

const shot = {
  cuePos: vec(10, 10), ghost: vec(20, 10), ball: { num: 8, pos: vec(22, 11) },
  type: 'follow', stroke: { height: 0.4, speed: 1 }, sidespin: 0, cutDeg: 26.56, rails: 0, travel: 18.4,
} as const;

it('gives the shooter a cut direction and post-contact distance on direct shots', () => {
  expect(shotInstruction(shot, 9)).toBe('Cut 27° left with follow.\nSend the cue ball 18″ for the 9.');
});

it('distinguishes cut direction from sidespin and keeps the rail count', () => {
  const low = { ...shot, ball: { num: 8, pos: vec(22, 9) }, type: 'lowTouch', stroke: { height: -0.15, speed: 2 }, sidespin: -0.5, rails: 1 } as const;
  expect(shotName(low)).toBe('Touch of low with moderate left spin');
  expect(shotInstruction(low, 9)).toBe(
    'Cut 27° right with a touch of low and moderate left spin.\nSend the cue ball 18″ off one rail for the 9.',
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
    .toBe('Hit straight on with follow and moderate right spin.\nSend the cue ball 18″ for the 9.');
});

it('names light and firm spin in the shot picker and instructions', () => {
  for (const [sidespin, name] of [[-0.25, 'light left spin'], [0.625, 'firm right spin']] as const) {
    const railShot = { ...shot, sidespin, rails: 1 };
    expect(shotName(railShot)).toContain(name);
    expect(shotInstruction(railShot, 9)).toContain(name);
  }
});

it('names the stroke needed to retain slight backspin after a low hit', () => {
  const drag = { ...shot, type: 'lowTouch', stroke: { height: -0.35, speed: 2 } } as const;
  expect(shotName(drag)).toBe('Drag draw');
  expect(shotInstruction(drag, 9)).toContain('with drag draw');
  expect(shotName({ ...drag, type: 'runThrough' })).toBe('Stun-run-through');
});

it('gives the clearance angle even for a stop shot', () => {
  const stroke = { ...shot.stroke, elevation: 11.2 * Math.PI / 180 };
  const stop = { ...shot, stroke, type: 'stop', cutDeg: 0 } as const;
  expect(shotInstruction(stop, 9)).toBe('Elevate the cue to 12°.\nHit straight on. Stop the cue ball at contact.');
});

it('gives the cue adjustment separately from the cut and spin', () => {
  const play = (degrees: number) => shotInstruction({
    ...shot, sidespin: 0.25, stroke: { ...shot.stroke, aimAdjustment: degrees * Math.PI / 180 },
  }, 9);
  expect(play(-0.57)).toContain('Aim the cue about 0.6° right of the line to contact.\nCut 27° left');
  expect(play(0.39)).toContain('0.4° left of the line to contact.');
  expect(play(0.02)).toBe(play(0));
});

it('keeps the maximum cue elevation at 28 degrees after rounding', () => {
  const elevation = 28.00000000000001 * Math.PI / 180;
  expect(cueSetup({ ...shot.stroke, elevation })).toBe('Elevate the cue to 28°.');
});
