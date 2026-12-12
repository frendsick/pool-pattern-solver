import { expect, it } from 'vitest';
import { renderScene, svgToTablePoint, tableToSvgPoint } from '../src/render';
import { TABLE_W } from '../src/table';

it('draws 4.5-inch corner mouths and 5-inch side mouths', () => {
  const svg = renderScene({
    balls: [], cue: null, shot: null,
    originZone: [], zone: [], altZones: [], ghostPaths: [],
  });
  // The first straight segment of each cushion runs between the pocket mouths.
  const long = [...svg.matchAll(/<path d="M([\d.]+),0 H([\d.]+) [^"]+" fill="url\(#cushion\)"/g)];
  const short = [...svg.matchAll(/<path d="M0,([\d.]+) V[\d.]+ [^"]+" fill="url\(#endCushion\)"/g)];
  expect(long).toHaveLength(4);
  expect(short).toHaveLength(2);
  expect(Math.hypot(Number(long[0][1]), Number(short[0][1]))).toBeCloseTo(4.5);
  expect(TABLE_W - 2 * Number(long[0][2])).toBeCloseTo(5);
});

it('keeps the cloth origin aligned with the wider rail', () => {
  const origin = tableToSvgPoint({ x: 0, y: 0 });
  expect(origin).toEqual({ x: 63, y: 513 });
  expect(svgToTablePoint(origin)).toEqual({ x: 0, y: 0 });
});

it('aligns the cue route, landing, and Position Window with the cloth', () => {
  const cue = { x: 10, y: 10 };
  const ghost = { x: 20, y: 10 };
  const landing = { x: 40, y: 20 };
  const scene = {
    balls: [], cue, originZone: [], altZones: [], ghostPaths: [],
    zone: [[{ x: 35, y: 15 }, { x: 45, y: 15 }, { x: 40, y: 30 }]],
    shot: {
      cuePos: cue, ghost, ballPos: { x: 22, y: 10 }, pocketTarget: { x: 50, y: 0 },
      path: [ghost, landing], landing,
    },
  };
  const svg = renderScene(scene);
  expect(svg).toContain('<polyline points="243.0,423.0 423.0,333.0"');
  expect(svg).toContain('translate(423.0,333.0)');
  expect(svg).toContain('<polygon points="378.0,378.0 468.0,378.0 423.0,243.0"');
});
