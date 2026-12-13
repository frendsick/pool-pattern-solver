// Pure SVG renderer shared by the trainer and snapshot tool.
import { Vec } from './geometry';
import {
  TABLE_W, TABLE_H, BALL_R, CORNER_MOUTH, SIDE_MOUTH, CORNER_JAW, SIDE_JAW, CORNER_SHELF, SIDE_SHELF, Ball,
} from './table';

const routeColor = '#ffb585';
const windowColor = '#d0bdff';

const S = 9; // px per inch
const RAIL = 7; // rail width, inches

export interface SceneShot {
  cuePos: Vec;
  ghost: Vec;
  ballPos: Vec;
  pocketTarget: Vec;
  path: Vec[] | null;
  landing: Vec | null;
}

export interface Scene {
  balls: Ball[];
  /** The previous shot's destination window; first shot uses the whole table. */
  originZone: Vec[][];
  originZoneHighlighted?: boolean;
  /** Position window polygons (a ball cutting clean across can split one). */
  zone: Vec[][];
  /** Zones via other open pockets: a fainter, second-choice expansion. */
  altZones: Vec[][];
  shot: SceneShot | null;
  /** Cue routes (overview step). */
  ghostPaths: Vec[][];
  cue: Vec | null;
  cueDraggable?: boolean;
}

const px = (v: number) => (v * S).toFixed(1);
const X = (v: number) => px(v + RAIL);
const Y = (v: number) => px(TABLE_H - v + RAIL); // flip y so +y is up

export function tableToSvgPoint(p: Vec): Vec {
  return {
    x: (p.x + RAIL) * S,
    y: (TABLE_H - p.y + RAIL) * S,
  };
}

export function svgToTablePoint(p: Vec): Vec {
  return {
    x: p.x / S - RAIL,
    y: TABLE_H + RAIL - p.y / S,
  };
}

function pt(p: Vec): string {
  return `${X(p.x)},${Y(p.y)}`;
}

function polyline(points: Vec[], attrs: string): string {
  return `<polyline points="${points.map(pt).join(' ')}" fill="none" ${attrs}/>`;
}

function line(a: Vec, b: Vec, attrs: string): string {
  return `<line x1="${X(a.x)}" y1="${Y(a.y)}" x2="${X(b.x)}" y2="${Y(b.y)}" ${attrs}/>`;
}

function ballColor(num: number): { fill: string; stripe: boolean } {
  const colors: Record<number, string> = {
    1: '#f2b705', 2: '#1e58c8', 3: '#d23b32', 4: '#5c2d83',
    5: '#e6731f', 6: '#1d7a4d', 7: '#8a2c35', 8: '#191919',
    9: '#f2b705',
  };
  return { fill: colors[num] ?? '#888', stripe: num === 9 };
}

function drawBall(b: Ball): string {
  const { fill, stripe } = ballColor(b.num);
  const r = BALL_R * S;
  const cx = X(b.pos.x);
  const cy = Y(b.pos.y);
  let body: string;
  if (stripe) {
    const id = `clip${b.num}-${cx}-${cy}`;
    body =
      `<clipPath id="${id}"><circle cx="${cx}" cy="${cy}" r="${r}"/></clipPath>` +
      `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#fdfdf6"/>` +
      `<rect x="${Number(cx) - r}" y="${Number(cy) - r * 0.62}" width="${2 * r}" height="${r * 1.24}" fill="${fill}" clip-path="url(#${id})"/>`;
  } else {
    body = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}"/>`;
  }
  return (
    `<g>` +
    `<ellipse cx="${cx}" cy="${Number(cy) + r * 0.28}" rx="${r * 1.04}" ry="${r * 0.95}" fill="#00081366"/>` +
    body +
    `<circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#ballLight)"/>` +
    `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#fff" stroke-opacity="0.32" stroke-width="1"/>` +
    `<circle cx="${cx}" cy="${cy}" class="number-disc" r="${r * 0.63}" fill="#fdfdf6"/>` +
    `<text class="ball-number" x="${cx}" y="${cy}" text-anchor="middle" dominant-baseline="central" font-size="${r * 1.05}" font-family="Arial, sans-serif" font-weight="900" fill="#222">${b.num}</text>` +
    `</g>`
  );
}

function drawCueBall(p: Vec, draggable: boolean): string {
  const attrs = draggable ? ' class="cue-ball-draggable" data-role="cue-ball"' : '';
  return `<g transform="translate(${pt(p)})"${attrs}>` +
    `<circle cy="2.5" r="${BALL_R * S}" fill="#0008"/>` +
    `<circle r="${BALL_R * S}" fill="url(#cueLight)" stroke="#fff9" stroke-width="0.8"/></g>`;
}

function tableDefs(): string {
  return `
    <linearGradient id="railFinish" x2="0" y2="1">
      <stop stop-color="#2c3242"/><stop offset=".45" stop-color="#131621"/><stop offset="1" stop-color="#2c3242"/>
    </linearGradient>
    <linearGradient id="pocketLiner" x2="0" y2="1"><stop stop-color="#29282a"/><stop offset="1" stop-color="#0b0c0e"/></linearGradient>
    <linearGradient id="cushion" x2="0" y2="1">
      <stop stop-color="#366ca9"/><stop offset="1" stop-color="#12274a"/>
    </linearGradient>
    <radialGradient id="cloth" r="68%"><stop stop-color="#20538a"/><stop offset="1" stop-color="#173d70"/></radialGradient>
    <linearGradient id="endCushion" href="#cushion" x2="1" y2="0"/>`;
}

/** Draw in inches, with six separate cushions and recessed pocket wells.
 * The jaw noses and facing angles come from the table model.
 */
function tableBase(): string {
  const cornerEnd = CORNER_MOUTH / Math.SQRT2;
  // The corner well is centered one inch beyond each cushion line.
  const wellRadius = CORNER_MOUTH / 2 + Math.SQRT2 - CORNER_SHELF;
  const cushionDepth = 2;
  const cornerBack = cornerEnd - cushionDepth / Math.tan(Math.PI / 4 - CORNER_JAW);
  const sideEnd = TABLE_W / 2 - SIDE_MOUTH / 2;
  const sideBack = sideEnd + cushionDepth * Math.tan(SIDE_JAW);
  // Ease the back of each facing into the rail. The straight part still
  // starts at the physical mouth and follows the original jaw angle.
  const shoulder = (cornerBack + cornerEnd) / 2;
  const longCushion = `M${cornerEnd},0 H${sideEnd} L${sideBack},-2 H${shoulder} Q${cornerBack},-2 ${shoulder},-1 Z`;
  const shortCushion = `M0,${cornerEnd} V${TABLE_H - cornerEnd} L-1,${TABLE_H - shoulder}
    Q-2,${TABLE_H - cornerBack} -2,${TABLE_H - shoulder} V${shoulder} Q-2,${cornerBack} -1,${shoulder} Z`;
  let s = `<g transform="translate(${RAIL * S} ${RAIL * S}) scale(${S})">`;
  s += `<rect x="-7" y="-7" width="${TABLE_W + 14}" height="${TABLE_H + 14}" rx="4" fill="url(#railFinish)" stroke="#566079" stroke-width="0.2"/>`;
  s += `<rect x="-6.5" y="-6.5" width="${TABLE_W + 13}" height="${TABLE_H + 13}" rx="3.6" fill="none" stroke="#131621" stroke-width="0.3"/>`;
  s += `<rect x="-2" y="-2" width="${TABLE_W + 4}" height="${TABLE_H + 4}" fill="url(#cloth)"/>`;
  s += `<path d="M25 0V50" stroke="#fff" stroke-width=".1" opacity=".18"/>`;

  // Flush U-shaped liners and rounded wells, based on the reference photographs:
  // https://dlbilliards.com/cdn/shop/products/black_pockets.jpg?v=1616529623
  // https://dlbilliards.com/cdn/shop/products/black_side_pocket_4d89ab2f-7369-4643-9e25-df5f3f67d95a_1024x1024.jpg?v=1616533057
  // Draw them before the cushions so the cloth facings cover the liner ends.
  for (const y of [0, TABLE_H]) {
    const throat = TABLE_W / 2 - sideBack;
    const shelf = SIDE_MOUTH / 2 - SIDE_SHELF * Math.tan(SIDE_JAW);
    s += `<g transform="translate(${TABLE_W / 2} ${y}) scale(1 ${y ? -1 : 1})">`;
    s += `<path d="M -3.2,-1.8 L -3.2,-3.2 Q -3.2,-5.9 0,-5.9 Q 3.2,-5.9 3.2,-3.2 L 3.2,-1.8 Z" fill="url(#pocketLiner)" stroke="#41494d" stroke-width="0.12"/>`;
    s += `<path d="M -${shelf},-${SIDE_SHELF} L -${throat},-2 L -${throat},-3.2 Q -${throat},-4.7 0,-4.7 Q ${throat},-4.7 ${throat},-3.2 L ${throat},-2 L ${shelf},-${SIDE_SHELF} Z" fill="#030608"/>`;
    s += `</g>`;
  }

  // Mirror one long cushion and one corner well into each quadrant.
  for (const x of [0, TABLE_W]) {
    for (const y of [0, TABLE_H]) {
      s += `<g transform="translate(${x} ${y}) scale(${x ? -1 : 1} ${y ? -1 : 1})">`;
      // Return the rim to the back edges of both cushions, beneath the cloth.
      s += `<path d="M2,-2 A3.45,3.45 0 1 0 -2,2 Z" fill="url(#pocketLiner)" stroke="#41494d" stroke-width=".12"/>`;
      s += `<circle cx="-1" cy="-1" r="${wellRadius}" fill="#030608"/>`;
      s += `<path d="${longCushion}" fill="url(#cushion)" stroke="#12274a" stroke-width="0.12" stroke-linejoin="round"/>`;
      s += `</g>`;
    }
  }
  for (const x of [0, TABLE_W]) {
    s += `<g transform="translate(${x} 0) scale(${x ? -1 : 1} 1)">`;
    s += `<path d="${shortCushion}" fill="url(#endCushion)" stroke="#12274a" stroke-width="0.12" stroke-linejoin="round"/>`;
    s += `</g>`;
  }
  const diamond = (x: number, y: number, rotation = 0) =>
    `<path transform="translate(${x} ${y}) rotate(${rotation})" d="M 0,-0.5 L 0.3,0 0,0.5 -0.3,0 Z" fill="#d3ddff"/>`;
  for (let i = 1; i < 8; i++) {
    if (i === 4) continue;
    s += diamond(TABLE_W * i / 8, -4.4);
    s += diamond(TABLE_W * i / 8, TABLE_H + 4.4);
  }
  for (let i = 1; i < 4; i++) {
    s += diamond(-4.4, TABLE_H * i / 4, 90);
    s += diamond(TABLE_W + 4.4, TABLE_H * i / 4, 90);
  }
  s += `<circle cx="${TABLE_W * 3 / 4}" cy="${TABLE_H / 2}" r="0.22" fill="#d3ebee" fill-opacity="0.4"/>`;
  return s + `</g>`;
}

function guideDefs(): string {
  return `
    <marker id="arrowPot" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto">
      <path d="M0 0 10 5 0 10 2 5Z" fill="#fffbed"/>
    </marker>`;
}

// Point along long segments instead of covering the landing marker with an arrow.
function route(points: Vec[]): string {
  let s = polyline(points, 'stroke="#061315" stroke-opacity=".65" stroke-width="6" stroke-linejoin="round"');
  s += polyline(points, `stroke="currentColor" stroke-width="4.5" stroke-linejoin="round"`);
  for (let i = 1; i < points.length; i++) {
    const a = tableToSvgPoint(points[i - 1]);
    const b = tableToSvgPoint(points[i]);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    if (Math.hypot(dx, dy) < 48) continue;
    const angle = Math.atan2(dy, dx) * 180 / Math.PI;
    const arrow = '<path d="M-8-7 9 0-8 7-5 0Z" fill="currentColor"/>';
    s += `<g transform="translate(${a.x + dx / 2} ${a.y + dy / 2}) rotate(${angle})">${arrow}</g>`;
  }
  return s;
}

function landing(p: Vec): string {
  return `<g transform="translate(${pt(p)})">
    <circle r="${BALL_R * S}" fill="#0c161e" fill-opacity=".85" stroke="currentColor" stroke-width="2.6"
      stroke-dasharray="5.3 2.65"/>
    <circle r="3" fill="currentColor"/></g>`;
}

export function renderScene(scene: Scene): string {
  const w = (TABLE_W + 2 * RAIL) * S;
  const h = (TABLE_H + 2 * RAIL) * S;
  const defs = tableDefs() + guideDefs() + `
    <radialGradient id="ballLight" cx="32%" cy="25%" r="75%">
      <stop stop-color="white" stop-opacity=".65"/><stop offset=".35" stop-color="white" stop-opacity="0"/>
      <stop offset=".75" stop-color="black" stop-opacity=".12"/><stop offset="1" stop-color="black" stop-opacity=".52"/>
    </radialGradient>
    <radialGradient id="cueLight" cx="32%" cy="25%" r="75%">
      <stop stop-color="white"/><stop offset=".5" stop-color="#fffef5"/><stop offset="1" stop-color="#b5b7af"/>
    </radialGradient>`;
  let body = tableBase();
  function windows(polygons: Vec[][], attrs: string) {
    for (const poly of polygons) {
      if (poly.length >= 3) body += `<polygon points="${poly.map(pt).join(' ')}" ${attrs}/>`;
    }
  }

  if (scene.originZoneHighlighted) {
    windows(scene.originZone, 'fill="#ffffff24" stroke="white" stroke-width="2.5" stroke-dasharray="9 5"');
  }
  windows(scene.altZones, 'fill="#e1e9fa12" stroke="#d4ddeb" stroke-width="1.8" stroke-dasharray="4 5"');
  windows(scene.zone, `fill="${windowColor}" fill-opacity="0.34"
    stroke="${windowColor}" stroke-width="2.2" stroke-linejoin="round"`);

  body += `<g color="${routeColor}">`;
  for (const gp of scene.ghostPaths) {
    if (gp.length >= 2) body += route(gp);
  }

  const shot = scene.shot;
  if (shot) {
    body += line(shot.ballPos, shot.pocketTarget, 'stroke="#fffbed" stroke-width="2.6" stroke-dasharray="7 5" marker-end="url(#arrowPot)"');
    body += line(shot.cuePos, shot.ghost, 'stroke="#fffbed" stroke-width="2.5"');
    if (shot.path && shot.path.length >= 2) body += route(shot.path);
    if (shot.landing) body += landing(shot.landing);
  }
  body += '</g>';
  for (const b of scene.balls) body += drawBall(b);
  if (scene.cue) body += drawCueBall(scene.cue, scene.cueDraggable ?? false);

  return (
    `<svg viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Top-down nine-ball pool table"><title>Nine-ball practice table</title>` +
    `<defs>${defs}</defs>${body}</svg>`
  );
}
