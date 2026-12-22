// Tiny wrapper around fetch for our API. Every error from the API looks like
// { error: { code, message } }, so we turn it into an ApiError the UI can show.

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

const TOKEN_KEY = 'tatkalrush.token';
export const getToken = () => localStorage.getItem(TOKEN_KEY);
export const setToken = (t: string | null) => (t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY));

export async function api<T>(path: string, opts: { method?: string; body?: unknown; headers?: Record<string, string> } = {}): Promise<T> {
  const token = getToken();
  const res = await fetch(`/api${path}`, {
    method: opts.method ?? 'GET',
    headers: {
      ...(opts.body ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...opts.headers,
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, json.error?.code ?? 'UNKNOWN', json.error?.message ?? `HTTP ${res.status}`);
  return json as T;
}

// ---- Shapes returned by the API ----
export type ClassView = {
  code: string;
  fare: number;
  tatkalOpenAt: string;
  isTatkalOpen: boolean;
  availability: { status: 'AVAILABLE' | 'RAC' | 'WL' | 'REGRET' };
  label: string;
};
export type JourneyView = {
  id: string;
  trainNo: string;
  trainName: string;
  from: string;
  to: string;
  date: string;
  departsAt: string;
  classes: ClassView[];
};
export type BookingView = {
  id: string;
  pnr: string;
  status: string;
  class: string;
  amount: number;
  expiresAt: string;
  passengers: { name: string; age: number; seatStatus: string | null; berth: { coach: string; berthNo: number; type: string } | null }[];
};

// Show times in India time, whatever the user's computer timezone is.
export const istTime = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });

// Tomorrow's date in India, as YYYY-MM-DD (default for the search form).
export const istTomorrow = () =>
  new Date(Date.now() + (5.5 * 60 + 24 * 60) * 60_000).toISOString().slice(0, 10);
