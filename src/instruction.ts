import { cross, sub } from './geometry';
import { contactRoll, MODERATE_SIDESPIN, type Sidespin } from './shots';
import { launchSpin } from './stroke';
import type { PlannedShot } from './solver';

type Stroke = Pick<PlannedShot, 'type' | 'sidespin' | 'stroke'>;
type FocusShot = Stroke & Pick<PlannedShot, 'ball' | 'cuePos' | 'ghost' | 'cutDeg' | 'rails' | 'travel'>;

const shotNames = {
  draw: 'Draw', follow: 'Follow', lowTouch: 'Touch of low',
  runThrough: 'Stun-run-through', stop: 'Stop', stun: 'Stun',
};

export function spinName(sidespin: Sidespin): string {
  if (sidespin === 0) return '';
  const offset = Math.abs(sidespin);
  const amount = offset < MODERATE_SIDESPIN ? 'light' : offset === MODERATE_SIDESPIN ? 'moderate' : 'firm';
  return `${amount} ${sidespin > 0 ? 'right' : 'left'} spin`;
}

// A slight draw at contact can require a much lower hit on the cue ball.
export function isDragDraw(shot: Stroke): boolean {
  return shot.type === 'lowTouch' && launchSpin(shot.stroke.height, shot.sidespin).roll <= contactRoll('draw');
}

export function shotName(shot: Stroke): string {
  const spin = spinName(shot.sidespin);
  const name = isDragDraw(shot) ? 'Drag draw' : shot.type ? shotNames[shot.type] : 'Pot';
  return spin ? `${name} with ${spin}` : name;
}

export function cueSetup({ elevation, aimAdjustment }: PlannedShot['stroke']): string {
  const setup: string[] = [];
  if (elevation) {
    // Round up so the suggested angle still clears the obstruction.
    setup.push(`Elevate the cue to ${Math.ceil(elevation * 180 / Math.PI - 1e-9)}°.`);
  }
  if (aimAdjustment) {
    const degrees = Math.round(Math.abs(aimAdjustment) * 1800 / Math.PI) / 10;
    const side = aimAdjustment > 0 ? 'left' : 'right';
    if (degrees) setup.push(`Aim the cue about ${degrees}° ${side} of the line to contact.`);
  }
  return setup.join(' ');
}

export function shotInstruction(shot: FocusShot, nextBall: number | undefined): string {
  const setup = cueSetup(shot.stroke);
  const prefix = setup ? setup + '\n' : '';
  if (shot.type === 'stop') return prefix + 'Hit straight on. Stop the cue ball at contact.';

  // The cut is relative to the incoming cue, so it stays correct in portrait.
  const turn = cross(sub(shot.ghost, shot.cuePos), sub(shot.ball.pos, shot.ghost));
  const degrees = Math.round(shot.cutDeg);
  const aim = degrees ? `Cut ${degrees}° ${turn > 0 ? 'left' : 'right'}` : 'Hit straight on';
  if (!shot.type) return `${aim}.`;

  const stroke = isDragDraw(shot) ? 'drag draw' : shot.type === 'lowTouch' ? 'a touch of low' : shotNames[shot.type].toLowerCase();
  const spin = spinName(shot.sidespin);
  const rails = shot.rails === 1 ? ' off one rail' : shot.rails ? ` off ${shot.rails} rails` : '';
  const target = nextBall ? ` for the ${nextBall}` : '';
  return `${prefix}${aim} with ${stroke}${spin ? ` and ${spin}` : ''}.\n` +
    `Send the cue ball ${Math.round(shot.travel)}″${rails}${target}.`;
}
