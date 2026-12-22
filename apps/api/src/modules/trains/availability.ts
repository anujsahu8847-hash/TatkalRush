// Turns raw numbers into what the user sees on the search page, in the order Indian Railways uses:
// free berths first -> then RAC (share a side-lower berth) -> then waitlist -> then "REGRET" (closed).
// A PURE function: same input, same output, no database. That makes it trivial to test.

export type AvailabilityInput = {
  availableBerths: number; // berths with status AVAILABLE
  racLimit: number;
  racUsed: number;
  wlLimit: number;
  wlCounter: number; // last WL number given out
};

export type Availability =
  | { status: 'AVAILABLE'; count: number } // "AVAILABLE 120"
  | { status: 'RAC'; next: number } // your booking would get RAC <next>
  | { status: 'WL'; next: number } // your booking would get WL <next>
  | { status: 'REGRET' }; // nothing left, booking not allowed

export function availabilityFor(a: AvailabilityInput): Availability {
  if (a.availableBerths > 0) return { status: 'AVAILABLE', count: a.availableBerths };
  if (a.racUsed < a.racLimit) return { status: 'RAC', next: a.racUsed + 1 };
  if (a.wlCounter < a.wlLimit) return { status: 'WL', next: a.wlCounter + 1 };
  return { status: 'REGRET' };
}

// Short label for the UI, e.g. "AVAILABLE 120", "RAC 3", "WL 7", "REGRET".
export function availabilityLabel(a: Availability): string {
  switch (a.status) {
    case 'AVAILABLE':
      return `AVAILABLE ${a.count}`;
    case 'RAC':
    case 'WL':
      return `${a.status} ${a.next}`;
    case 'REGRET':
      return 'REGRET';
  }
}
