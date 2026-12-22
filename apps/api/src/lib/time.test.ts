import { addDays, istDateString, istDateTime } from './time';

describe('IST time helpers', () => {
  it('uses the Indian date, not the UTC date', () => {
    // 21 Dec, 20:00 UTC is already 22 Dec, 01:30 in India.
    const now = new Date('2026-12-21T20:00:00Z');
    expect(istDateString(0, now)).toBe('2026-12-22');
    expect(istDateString(1, now)).toBe('2026-12-23');
  });

  it('converts an IST wall-clock time to the right moment', () => {
    expect(istDateTime('2026-12-22', '10:00').toISOString()).toBe('2026-12-22T04:30:00.000Z');
  });

  it('adds days across month and year ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28');
  });
});
