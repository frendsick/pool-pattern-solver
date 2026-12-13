import { describe, expect, it } from 'vitest';
import { sub, vec } from '../src/geometry';
import { angleDelta, banks, consequence, cushionDeltas, measured, rebounds, shots,
  type Reference } from '../scripts/physics-cases';

describe('offline physics comparison', () => {
  it('uses the short signed angle across the bearing discontinuity', () => {
    expect(angleDelta(vec(-1, -0.01), vec(-1, 0.01))).toBeCloseTo(1.146, 3);
  });

  it('compares only a shared sequence of cushion contacts', () => {
    const { trace, impact } = banks()[1];
    const incoming = { x: 1, y: 0, speed: 1, spin: 0 };
    const outgoing = { ...incoming, x: -1 };
    const contacts = [{ ...trace.points[1], incoming, outgoing }, { x: 1.125, y: 12, incoming, outgoing }];
    const result = rebounds(trace, { contacts, end: trace.end, departure: null, pots: {}, disturbed: false });
    expect(result.sequence).toBe('RT');
    expect(result.actual).toBe('RL');
    expect(result.angles).toHaveLength(1);
    const leg = sub(trace.points[2], trace.points[1]);
    expect(result.angles[0]).toBeCloseTo(angleDelta(leg, outgoing));
    expect(result.chords).toHaveLength(1);
    expect(result.chords[0]).toBeCloseTo(angleDelta(leg, sub(contacts[1], contacts[0])));
    expect(impact.speed).toBeCloseTo(0.932326777, 8);
  });

  it('keeps the original control strokes separate from the current recommendations', () => {
    const cases = shots();
    const [draw, stun, follow] = cases;
    expect(draw.impact.roll).toBeCloseTo(-5 / 9);
    expect(stun.impact.roll).toBe(0);
    expect(follow.impact.roll).toBe(1);
    const controls = cases.filter(s => !s.plan && s.impact.nine);
    expect(controls.map(c => c.launch.speed.toFixed(5))).toEqual(['1.92720', '1.71672', '1.80448']);
    expect(controls.map(c => c.stroke.height.toFixed(5))).toEqual(['0.39031', '0.39031', '0.40000']);
    expect(controls.map(c => c.launch.spin)).toEqual([0.78125, 0.78125, 0.3125]);
    expect(controls.map(c => c.trace.rails)).toEqual([1, 1, 1]);
    expect(cases.filter(c => c.plan)).toHaveLength(3);
  });

  it('checks pot and interference before scoring the leave', () => {
    const c = shots().find(s => s.plan)!;
    const ref: Reference = {
      departure: null, contacts: [], end: c.trace.end, pots: { eight: c.pocket }, disturbed: false,
    };
    expect(consequence(c, ref)).toBe('in window');
    expect(consequence(c, { ...ref, pots: {} })).toBe('pot changed');
    expect(consequence(c, { ...ref, pots: { cue: 'BR' } })).toBe('scratch');
    expect(consequence(c, { ...ref, disturbed: true })).toBe('9 moved');
    expect(consequence(c, { ...ref, end: c.impact.nine! })).toContain('outside window');
  });

  it('compares immediate speed and spin at the reference incidence and skips jaw contacts', () => {
    const { predicted, impact } = measured[0];
    const incoming = { x: impact.speed, y: 0, speed: impact.speed, spin: 0 };
    const outgoing = { x: -0.24, y: 0, speed: 0.24, spin: 0.01 };
    const contacts = [{ ...impact.start, incoming, outgoing }, { x: 1, y: 1, incoming, outgoing }];
    const deltas = cushionDeltas({ contacts, end: impact.start, departure: null, pots: {}, disturbed: false });
    expect(predicted / impact.speed).toBeCloseTo(0.804, 3);
    expect(deltas).toEqual([{ side: 'R', speed: predicted - outgoing.speed, spin: -outgoing.spin }]);
  });
});
