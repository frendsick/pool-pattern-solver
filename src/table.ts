// 9-foot table, WPA playing surface 100" x 50". Origin at the bottom-left
// cushion nose; x runs along the long rail, y along the short rail.

import { Vec, vec, norm } from './geometry';

export const TABLE_W = 100;
export const TABLE_H = 50;
export const BALL_R = 1.125;
/** Physical distance between corner jaw noses, shared with the renderer. */
export const CORNER_MOUTH = 4.5;
export const SIDE_MOUTH = 5;
// Inward tilt of each jaw relative to the pocket axis, in radians.
export const CORNER_JAW = 7 * Math.PI / 180;
export const SIDE_JAW = 14 * Math.PI / 180;
export const CORNER_SHELF = 1.125;
export const SIDE_SHELF = 0.2;
/** Minimum cue-center distance from an obstacle ball's center. */
export const CUE_OBSTACLE_CLEARANCE = 2 * BALL_R + 0.05;

export type PocketId = 'BL' | 'BR' | 'TL' | 'TR' | 'BS' | 'TS';

export interface Pocket {
  id: PocketId;
  /** Fixed midpoint between the jaw noses. */
  center: Vec;
  /** Selected point on the mouth, centered unless the player cheats the pocket. */
  target: Vec;
  /** Unit vector pointing from the table into the pocket. */
  facing: Vec;
  /** Physical width at the jaw noses, and at the far edge of the shelf. */
  mouth: number;
  throat: number;
  shelf: number;
  label: string;
}

function corner(id: PocketId, x: number, y: number, label: string): Pocket {
  const facing = norm(vec(x === 0 ? -1 : 1, y === 0 ? -1 : 1));
  const center = vec(x - facing.x * CORNER_MOUTH / 2, y - facing.y * CORNER_MOUTH / 2);
  return {
    id, center, target: center, facing, label,
    mouth: CORNER_MOUTH, shelf: CORNER_SHELF,
    throat: CORNER_MOUTH - 2 * CORNER_SHELF * Math.tan(CORNER_JAW),
  };
}

function side(id: PocketId, x: number, y: number, label: string): Pocket {
  const center = vec(x, y);
  return {
    id, center, target: center, facing: vec(0, y === 0 ? -1 : 1), label,
    mouth: SIDE_MOUTH, shelf: SIDE_SHELF,
    throat: SIDE_MOUTH - 2 * SIDE_SHELF * Math.tan(SIDE_JAW),
  };
}

export const POCKETS: Pocket[] = [
  corner('BL', 0, 0, 'bottom-left corner'),
  corner('BR', TABLE_W, 0, 'bottom-right corner'),
  corner('TL', 0, TABLE_H, 'top-left corner'),
  corner('TR', TABLE_W, TABLE_H, 'top-right corner'),
  side('BS', TABLE_W / 2, 0, 'bottom side pocket'),
  side('TS', TABLE_W / 2, TABLE_H, 'top side pocket'),
];

export const pocketById = (id: PocketId): Pocket =>
  POCKETS.find((p) => p.id === id)!;

/**
 * Foot spot: long-axis centerline, a quarter of the table length off a short
 * rail. The 9 racks here and, on most breaks, rests on or near it. By symmetry
 * either short rail is equivalent; we pick the right-hand one.
 */
export const FOOT_SPOT = vec((TABLE_W * 3) / 4, TABLE_H / 2);

/** Ball-center bounds: the cue/object ball center must stay inside these. */
export const MIN_X = BALL_R;
export const MAX_X = TABLE_W - BALL_R;
export const MIN_Y = BALL_R;
export const MAX_Y = TABLE_H - BALL_R;

export const onTable = (p: Vec): boolean =>
  p.x >= MIN_X && p.x <= MAX_X && p.y >= MIN_Y && p.y <= MAX_Y;

export interface Ball {
  /** 9-ball number, e.g. 7, 8, 9. */
  num: number;
  pos: Vec;
}

export interface Layout {
  /** Remaining object balls, sorted ascending by number (forced 9-ball order). */
  balls: Ball[];
  seed: number;
}
