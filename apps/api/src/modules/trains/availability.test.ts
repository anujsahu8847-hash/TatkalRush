import { availabilityFor, availabilityLabel } from './availability';

const base = { availableBerths: 0, racLimit: 10, racUsed: 0, wlLimit: 50, wlCounter: 0 };
const label = (over: Partial<typeof base>) => availabilityLabel(availabilityFor({ ...base, ...over }));

describe('availability', () => {
  it('shows free berths first', () => expect(label({ availableBerths: 120 })).toBe('AVAILABLE 120'));
  it('goes to RAC when berths run out', () => expect(label({ racUsed: 2 })).toBe('RAC 3'));
  it('goes to WL when RAC is full', () => expect(label({ racUsed: 10, wlCounter: 6 })).toBe('WL 7'));
  it('says REGRET when WL is full too', () => expect(label({ racUsed: 10, wlCounter: 50 })).toBe('REGRET'));
  it('skips RAC for classes without RAC (1A)', () => expect(label({ racLimit: 0 })).toBe('WL 1'));
});
