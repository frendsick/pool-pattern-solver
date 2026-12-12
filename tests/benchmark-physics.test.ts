import { describe, expect, it } from 'vitest';
import { vec } from '../src/geometry';
import { angleDelta, banks, consequence, measured, rebounds, shots, type Reference } from '../scripts/physics-cases';

describe('offline physics comparison', () => {
  it('uses the short signed angle across the bearing discontinuity', () => {
    expect(angleDelta(vec(-1, -0.01), vec(-1, 0.01))).toBeCloseTo(1.146, 3);
  });

  it('compares only a shared sequence of cushion contacts', () => {
    const { trace, impact } = banks()[1];
    const outgoing = { x: -1, y: 0.45, speed: 1 };
    const contacts = [{ ...trace.points[1], outgoing }, { x: 1.125, y: 12, outgoing }];
    const result = rebounds(trace, { contacts, end: trace.end, departure: null, pots: {}, disturbed: false });
    expect(result.sequence).toBe('RT');
    expect(result.actual).toBe('RL');
    expect(result.angles).toHaveLength(1);
    expect(result.angles[0]).toBeCloseTo(0);
    expect(impact.speed ** 2).toBeGreaterThan(2 * 0.01 * 9.81 * 130 * 0.0254);
  });

  it('checks pot and interference before scoring the leave', () => {
    const cases = shots();
    const [draw, stun, follow] = cases;
    expect(draw.impact.roll).toBeCloseTo(-5 / 9);
    expect(stun.impact.roll).toBe(0);
    expect(follow.impact.roll).toBe(1);
    const c = cases.find(s => s.plan)!;
    const ref: Reference = {
      departure: null, contacts: [], end: c.trace.end, pots: { eight: c.pocket }, disturbed: false,
    };
    expect(consequence(c, ref)).toBe('in window');
    expect(consequence(c, { ...ref, pots: {} })).toBe('pot changed');
    expect(consequence(c, { ...ref, pots: { cue: 'BR' } })).toBe('scratch');
    expect(consequence(c, { ...ref, disturbed: true })).toBe('9 moved');
    expect(consequence(c, { ...ref, end: c.impact.nine! })).toContain('outside window');
  });

  it('uses speed retention, not energy retention, for the measured rebounds', () => {
    const { predicted, impact } = measured[0];
    expect(predicted / impact.speed).toBeCloseTo(0.82);
  });
});
