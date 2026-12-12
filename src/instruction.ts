import { cross, sub } from './geometry';
import { MODERATE_SIDESPIN, type Sidespin } from './shots';
import type { PlannedShot } from './solver';

type Stroke = Pick<PlannedShot, 'type' | 'sidespin'>;
type FocusShot = Stroke & Pick<PlannedShot, 'ball' | 'cuePos' | 'ghost' | 'cutDeg' | 'rails' | 'travel'>;

const shotNames = {
  draw: 'Draw', follow: 'Follow', lowTouch: 'Touch of low', stop: 'Stop', stun: 'Stun',
};

export function spinName(sidespin: Sidespin): string {
  if (sidespin === 0) return '';
  const offset = Math.abs(sidespin);
  const amount = offset < MODERATE_SIDESPIN ? 'light' : offset === MODERATE_SIDESPIN ? 'moderate' : 'firm';
  return `${amount} ${sidespin > 0 ? 'right' : 'left'} spin`;
}

export function shotName(shot: Stroke): string {
  const spin = spinName(shot.sidespin);
  const name = shot.type ? shotNames[shot.type] : 'Pot';
  return spin ? `${name} with ${spin}` : name;
}

export function shotInstruction(shot: FocusShot, nextBall: number | undefined): string {
  // Stop routes carry a small travel allowance for scratch risk only.
  if (shot.type === 'stop') return 'Hit straight on. Stop the cue ball at contact.';

  // The cut is relative to the incoming cue, so it stays correct in portrait.
  const turn = cross(sub(shot.ghost, shot.cuePos), sub(shot.ball.pos, shot.ghost));
  const degrees = Math.round(shot.cutDeg);
  const aim = degrees ? `Cut ${degrees}° ${turn > 0 ? 'left' : 'right'}` : 'Hit straight on';
  if (!shot.type) return `${aim}.`;

  const stroke = shot.type === 'lowTouch' ? 'a touch of low' : shotNames[shot.type].toLowerCase();
  const spin = spinName(shot.sidespin);
  const rails = shot.rails === 1 ? ' off one rail' : shot.rails ? ` off ${shot.rails} rails` : '';
  const target = nextBall ? ` for the ${nextBall}` : '';
  return `${aim} with ${stroke}${spin ? ` and ${spin}` : ''}.\n` +
    `Send the cue ball ${Math.round(shot.travel)}″${rails}${target}.`;
}
