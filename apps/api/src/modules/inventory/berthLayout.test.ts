import { berthTypeFor, buildClassBerths } from './berthLayout';

describe('berthLayout', () => {
  it('gives the real Indian Railways berth type for a berth number', () => {
    expect(berthTypeFor('SL', 1)).toBe('LB');
    expect(berthTypeFor('SL', 7)).toBe('SL');
    expect(berthTypeFor('SL', 8)).toBe('SU');
    expect(berthTypeFor('SL', 11)).toBe('UB'); // 2nd bay, 3rd berth
    expect(berthTypeFor('2A', 5)).toBe('SL');
    expect(berthTypeFor('1A', 2)).toBe('UB');
  });

  it('rejects berth numbers that do not exist', () => {
    expect(() => berthTypeFor('SL', 0)).toThrow(RangeError);
    expect(() => berthTypeFor('2A', 49)).toThrow(RangeError);
  });

  it('builds every berth of every coach exactly once', () => {
    const berths = buildClassBerths('3A', 2);
    expect(berths).toHaveLength(144);
    const keys = new Set(berths.map((b) => `${b.coach}-${b.berthNo}`));
    expect(keys.size).toBe(144); // no duplicates
    expect(berths[0]).toEqual({ class: '3A', coach: 'B1', berthNo: 1, type: 'LB' });
    expect(berths[143]).toEqual({ class: '3A', coach: 'B2', berthNo: 72, type: 'SU' });
  });
});
