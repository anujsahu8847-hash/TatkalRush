import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { api, ApiError, getToken, istTime, istTomorrow, setToken, type BookingView, type ClassView, type JourneyView } from './api';

// Week 1 basic UI: login -> search -> book -> see booking. No router yet: one "screen" state.
type Screen =
  | { name: 'search' }
  | { name: 'book'; journey: JourneyView; cls: ClassView }
  | { name: 'booking'; booking: BookingView }
  | { name: 'mine' };

export function App() {
  const [phone, setPhone] = useState<string | null>(null);
  const [screen, setScreen] = useState<Screen>({ name: 'search' });

  // On page load: if we have a saved token, ask the API who we are.
  useEffect(() => {
    if (!getToken()) return;
    api<{ phone: string }>('/auth/me')
      .then((me) => setPhone(me.phone))
      .catch(() => setToken(null)); // expired token -> logged out
  }, []);

  const logout = () => {
    setToken(null);
    setPhone(null);
    setScreen({ name: 'search' });
  };

  return (
    <div className="mx-auto max-w-3xl p-4 text-slate-800">
      <header className="mb-6 flex items-center justify-between">
        <button onClick={() => setScreen({ name: 'search' })} className="text-2xl font-bold text-orange-600">
          TatkalRush
        </button>
        {phone && (
          <div className="flex items-center gap-3 text-sm">
            <button onClick={() => setScreen({ name: 'mine' })} className="text-indigo-600 hover:underline">
              My bookings
            </button>
            <span className="text-slate-500">{phone}</span>
            <button onClick={logout} className="rounded border px-2 py-1 hover:bg-slate-100">
              Log out
            </button>
          </div>
        )}
      </header>

      {!phone ? (
        <Login onLogin={setPhone} />
      ) : screen.name === 'search' ? (
        <Search onBook={(journey, cls) => setScreen({ name: 'book', journey, cls })} />
      ) : screen.name === 'book' ? (
        <Book journey={screen.journey} cls={screen.cls} onBooked={(booking) => setScreen({ name: 'booking', booking })} />
      ) : screen.name === 'booking' ? (
        <BookingCard booking={screen.booking} />
      ) : (
        <MyBookings onOpen={(booking) => setScreen({ name: 'booking', booking })} />
      )}

      <p className="mt-10 text-center text-xs text-slate-400">Simulation only. Not connected to IRCTC. No real money.</p>
    </div>
  );
}

// ---------------- small building blocks ----------------

function Card({ children }: { children: ReactNode }) {
  return <div className="rounded-xl border bg-white p-5 shadow-sm">{children}</div>;
}
function ErrorText({ error }: { error: string | null }) {
  return error ? <p className="mt-3 rounded bg-red-50 p-2 text-sm text-red-700">{error}</p> : null;
}
const input = 'w-full rounded border px-3 py-2 focus:outline-none focus:ring-2 focus:ring-orange-300';
const button = 'rounded bg-orange-600 px-4 py-2 font-medium text-white hover:bg-orange-700 disabled:opacity-50';
const message = (e: unknown) => (e instanceof ApiError ? e.message : 'Network error. Is the API running?');

// ---------------- Login (mock OTP) ----------------

function Login({ onLogin }: { onLogin: (phone: string) => void }) {
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [devOtp, setDevOtp] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function requestOtp(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ devOtp?: string }>('/auth/otp/request', { method: 'POST', body: { phone } });
      setDevOtp(res.devOtp ?? null);
      setSent(true);
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  async function verify(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ token: string }>('/auth/otp/verify', { method: 'POST', body: { phone, otp } });
      setToken(res.token);
      onLogin(phone);
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <h2 className="mb-4 text-lg font-semibold">Log in with your mobile number</h2>
      {!sent ? (
        <form onSubmit={requestOtp} className="space-y-3">
          <input className={input} placeholder="10-digit mobile, e.g. 9000000001" value={phone} onChange={(e) => setPhone(e.target.value.trim())} />
          <button className={button} disabled={busy}>Get OTP</button>
        </form>
      ) : (
        <form onSubmit={verify} className="space-y-3">
          {devOtp && (
            <p className="rounded bg-amber-50 p-2 text-sm text-amber-800">
              Mock SMS: your OTP is <b className="font-mono">{devOtp}</b>
            </p>
          )}
          <input className={input} placeholder="6-digit OTP" value={otp} onChange={(e) => setOtp(e.target.value.trim())} />
          <div className="flex gap-2">
            <button className={button} disabled={busy}>Verify</button>
            <button type="button" className="rounded border px-4 py-2" onClick={() => setSent(false)}>Change number</button>
          </div>
        </form>
      )}
      <ErrorText error={error} />
    </Card>
  );
}

// ---------------- Search ----------------

function Search({ onBook }: { onBook: (j: JourneyView, c: ClassView) => void }) {
  const [from, setFrom] = useState('NDLS');
  const [to, setTo] = useState('MMCT');
  const [date, setDate] = useState(istTomorrow());
  const [journeys, setJourneys] = useState<JourneyView[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function search(e?: FormEvent) {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ from, to, date });
      setJourneys((await api<{ journeys: JourneyView[] }>(`/trains/search?${qs}`)).journeys);
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <Card>
        <form onSubmit={search} className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <input className={input} value={from} onChange={(e) => setFrom(e.target.value.toUpperCase())} placeholder="From (NDLS)" />
          <input className={input} value={to} onChange={(e) => setTo(e.target.value.toUpperCase())} placeholder="To (MMCT)" />
          <input className={input} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          <button className={button} disabled={busy}>Search</button>
        </form>
        <p className="mt-2 text-xs text-slate-400">Seeded routes: NDLS→MMCT, NDLS→HWH, MMCT→SBC, SBC→MAS (tomorrow and the day after)</p>
        <ErrorText error={error} />
      </Card>

      {journeys?.length === 0 && <p className="text-center text-slate-500">No trains on this route and date.</p>}
      {journeys?.map((j) => (
        <Card key={j.id}>
          <div className="mb-3 flex items-baseline justify-between">
            <h3 className="font-semibold">
              {j.trainNo} {j.trainName}
            </h3>
            <span className="text-sm text-slate-500">
              {j.from} → {j.to} · departs {istTime(j.departsAt)}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {j.classes.map((c) => {
              const canBook = c.isTatkalOpen && c.availability.status !== 'REGRET';
              const colour =
                c.availability.status === 'AVAILABLE' ? 'text-green-700' : c.availability.status === 'REGRET' ? 'text-red-600' : 'text-amber-600';
              return (
                <div key={c.code} className="rounded-lg border p-3 text-sm">
                  <div className="flex justify-between font-semibold">
                    <span>{c.code}</span>
                    <span>₹{c.fare}</span>
                  </div>
                  <div className={`my-1 font-medium ${colour}`}>{c.label}</div>
                  {canBook ? (
                    <button className={`${button} w-full py-1 text-sm`} onClick={() => onBook(j, c)}>Book</button>
                  ) : (
                    <div className="text-xs text-slate-500">
                      {c.isTatkalOpen ? 'Not available' : `Opens ${istTime(c.tatkalOpenAt)}`}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </Card>
      ))}
    </div>
  );
}

// ---------------- Book ----------------

type PassengerForm = { name: string; age: string; pref: string };
const emptyPassenger = (): PassengerForm => ({ name: '', age: '', pref: '' });

function Book({ journey, cls, onBooked }: { journey: JourneyView; cls: ClassView; onBooked: (b: BookingView) => void }) {
  const [passengers, setPassengers] = useState<PassengerForm[]>([emptyPassenger()]);
  // ONE idempotency key per booking attempt, created once. If the user double-clicks or the
  // network retries, the API sees the same key and returns the same booking instead of a 2nd one.
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (i: number, field: keyof PassengerForm, value: string) =>
    setPassengers((ps) => ps.map((p, j) => (j === i ? { ...p, [field]: value } : p)));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const booking = await api<BookingView>('/bookings', {
        method: 'POST',
        headers: { 'idempotency-key': idempotencyKey },
        body: {
          journeyId: journey.id,
          class: cls.code,
          passengers: passengers.map((p) => ({ name: p.name, age: Number(p.age), pref: p.pref || null })),
        },
      });
      onBooked(booking);
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <h2 className="text-lg font-semibold">
        {journey.trainNo} {journey.trainName} · {cls.code}
      </h2>
      <p className="mb-4 text-sm text-slate-500">
        {journey.from} → {journey.to} · {istTime(journey.departsAt)} · {cls.label}
      </p>
      <form onSubmit={submit} className="space-y-3">
        {passengers.map((p, i) => (
          <div key={i} className="grid grid-cols-6 gap-2">
            <input className={`${input} col-span-3`} placeholder={`Passenger ${i + 1} name`} value={p.name} onChange={(e) => update(i, 'name', e.target.value)} />
            <input className={`${input} col-span-1`} placeholder="Age" inputMode="numeric" value={p.age} onChange={(e) => update(i, 'age', e.target.value)} />
            <select className={`${input} col-span-2`} value={p.pref} onChange={(e) => update(i, 'pref', e.target.value)}>
              <option value="">No preference</option>
              <option value="LB">Lower</option>
              <option value="MB">Middle</option>
              <option value="UB">Upper</option>
              <option value="SL">Side lower</option>
              <option value="SU">Side upper</option>
            </select>
          </div>
        ))}
        <div className="flex items-center justify-between">
          <button
            type="button"
            className="text-sm text-indigo-600 disabled:opacity-40"
            disabled={passengers.length >= 4}
            onClick={() => setPassengers((ps) => [...ps, emptyPassenger()])}
          >
            + Add passenger (max 4)
          </button>
          <span className="font-semibold">Total ₹{cls.fare * passengers.length}</span>
        </div>
        <button className={`${button} w-full`} disabled={busy}>{busy ? 'Booking…' : 'Book now'}</button>
      </form>
      <ErrorText error={error} />
    </Card>
  );
}

// ---------------- Booking result ----------------

function useCountdown(until: string) {
  const [left, setLeft] = useState(() => new Date(until).getTime() - Date.now());
  useEffect(() => {
    const t = setInterval(() => setLeft(new Date(until).getTime() - Date.now()), 1000);
    return () => clearInterval(t);
  }, [until]);
  return Math.max(0, Math.floor(left / 1000));
}

function BookingCard({ booking }: { booking: BookingView }) {
  const secs = useCountdown(booking.expiresAt);
  return (
    <Card>
      <div className="mb-4 flex items-baseline justify-between">
        <h2 className="text-lg font-semibold">
          PNR <span className="font-mono">{booking.pnr}</span>
        </h2>
        <span className="rounded bg-slate-100 px-2 py-1 text-sm font-medium">{booking.status}</span>
      </div>
      <table className="mb-4 w-full text-sm">
        <thead className="text-left text-slate-500">
          <tr>
            <th>Passenger</th>
            <th>Age</th>
            <th>Status</th>
            <th>Berth</th>
          </tr>
        </thead>
        <tbody>
          {booking.passengers.map((p, i) => (
            <tr key={i} className="border-t">
              <td className="py-1">{p.name}</td>
              <td>{p.age}</td>
              <td>{p.seatStatus}</td>
              <td>{p.berth ? `${p.berth.coach} / ${p.berth.berthNo} / ${p.berth.type}` : '-'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="font-semibold">Amount ₹{booking.amount}</p>
      {booking.status === 'PENDING_PAYMENT' && (
        <p className="mt-3 rounded bg-amber-50 p-2 text-sm text-amber-800">
          {secs > 0
            ? `Berths held for you. Pay within ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')} (payment arrives in Week 2).`
            : 'Time is up: the berths are being released.'}
        </p>
      )}
    </Card>
  );
}

// ---------------- My bookings ----------------

function MyBookings({ onOpen }: { onOpen: (b: BookingView) => void }) {
  const [list, setList] = useState<BookingView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<BookingView[]>('/bookings').then(setList).catch((e) => setError(message(e)));
  }, []);
  return (
    <Card>
      <h2 className="mb-3 text-lg font-semibold">My bookings</h2>
      {list?.length === 0 && <p className="text-slate-500">No bookings yet.</p>}
      <ul className="divide-y">
        {list?.map((b) => (
          <li key={b.id}>
            <button className="flex w-full justify-between py-2 text-left hover:bg-slate-50" onClick={() => onOpen(b)}>
              <span className="font-mono">{b.pnr}</span>
              <span>{b.class} · {b.passengers.length} pax · ₹{b.amount}</span>
              <span className="text-sm">{b.status}</span>
            </button>
          </li>
        ))}
      </ul>
      <ErrorText error={error} />
    </Card>
  );
}
