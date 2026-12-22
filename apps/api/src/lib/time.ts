// India Standard Time helpers. Indian Railways works in IST (UTC+05:30), but servers
// usually run in UTC, so we never rely on the server's own timezone.
const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

// Today's date in India as "YYYY-MM-DD" (plus `days`). `now` is a parameter so tests can fix the clock.
export function istDateString(days = 0, now: Date = new Date()): string {
  return new Date(now.getTime() + IST_OFFSET_MS + days * DAY_MS).toISOString().slice(0, 10);
}

// "2026-12-22" + "10:00" (IST) -> the exact moment as a Date.
export function istDateTime(date: string, hhmm: string): Date {
  return new Date(`${date}T${hhmm}:00+05:30`);
}

// "2026-12-22" + 1 -> "2026-12-23". Pure calendar maths, no timezone involved.
export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}
