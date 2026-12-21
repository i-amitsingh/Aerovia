import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plane, ArrowLeft, Users, MapPin } from 'lucide-react';
import { usePanel } from '@/lib/panel';
import { useSession } from '@/lib/auth';
import { airport, airports, displayDate, type Trip } from '@/lib/trip';
import { api, Payment, type Booking } from './commercial';

type Period = { start: string; end: string };
type PlaneInfo = {
  id: string;
  model: string;
  category: string;
  operator: string;
  seats: number;
  range: number;
  rate: number;
  amenities: string;
  base: string;
  busy: Period[];
  blocks: (Period & { id: string })[];
};
type Quote = {
  id: string;
  plane: PlaneInfo;
  price: number;
  expires: string;
  terms: string;
  deposit: Booking | null;
  balance: Booking | null;
};
type Request = Period & {
  id: string;
  origin: string;
  destination: string;
  guests: number;
  notes: string;
  closed: boolean;
  preferred: string | null;
  returning: boolean;
  quotes: Quote[];
};
const cash = (v: number) => '₹' + v.toLocaleString('en-IN');
const stamp = (v: string) =>
  new Date(v).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
const iso = (s: string) => new Date(s + '+05:30').toISOString();
const state = (q: Quote) =>
  q.balance?.status === 'PAID'
    ? 'Fully paid'
    : q.deposit?.status === 'PAID'
      ? 'Confirmed · advance paid'
      : q.deposit?.status === 'PENDING'
        ? 'Reserved · awaiting advance'
        : 'Cancelled';
function useAction() {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: ({ path, data = {} }: { path: string; data?: object }) => api(path, data),
    onSuccess: () => cache.invalidateQueries({ queryKey: ['charter'] }),
  });
}
function Summary({ r }: { r: Request }) {
  return (
    <div>
      <b>
        {r.origin} {r.returning ? '↔' : '→'} {r.destination} · {r.guests} guests
      </b>
      <p>{stamp(r.start)} IST</p>
      {r.returning && (
        <p>Return {stamp(new Date(Date.parse(r.end) - 10800000).toISOString())} IST</p>
      )}
      <p className="break-words">{r.notes}</p>
    </div>
  );
}
function Comparison({ r, now }: { r: Request; now: number }) {
  const action = useAction();

  const [pick, setPick] = useState('');
  const selected = r.quotes.find((q) => q.deposit);
  const run = (path: string) => action.mutate({ path: 'charter/' + path });
  return (
    <div className="grid gap-3 py-4">
      {!selected && !r.closed && (
        <>
          <p>
            Compare all-inclusive test quotes. The 25% advance is binding and non-refundable once
            paid. Unpaid holds last 15 minutes before gateway checkout. Pay the balance before
            departure.
          </p>
          {!r.quotes.length && <p>Waiting for operators to respond.</p>}
          {r.quotes.map((q) => (
            <article className="quote-box" key={q.id}>
              <strong>
                {q.plane.model} · {cash(q.price)}
              </strong>
              <p>
                {q.plane.operator} · {q.plane.seats} seats
              </p>
              <p>{q.terms}</p>
              <small>
                Advance {cash(Math.ceil(q.price / 4))} · Balance{' '}
                {cash(q.price - Math.ceil(q.price / 4))}
              </small>
              <small>Valid until {stamp(q.expires)} IST</small>
              {Date.parse(q.expires) > now ? (
                <button className="secondary-btn" onClick={() => setPick(q.id)}>
                  Choose {q.plane.model}
                </button>
              ) : (
                <b>Expired</b>
              )}
              {pick === q.id && Date.parse(q.expires) > now && (
                <button
                  className="primary-btn"
                  disabled={action.isPending}
                  onClick={() => run('quotes/' + q.id + '/reserve')}
                >
                  Reserve · {cash(Math.ceil(q.price / 4))} advance
                </button>
              )}
            </article>
          ))}
          <button onClick={() => run('requests/' + r.id + '/close')}>Withdraw request</button>
        </>
      )}
      {selected?.deposit && (
        <>
          <strong>
            {selected.plane.model} · {selected.plane.operator}
          </strong>
          <p>
            {state(selected)} · {cash(selected.price)} total
          </p>
          <b>
            Advance {cash(selected.deposit.total)} · {selected.deposit.reference}
          </b>
          <Payment booking={selected.deposit} charter="advance" />
          {selected.deposit.status === 'PAID' && (
            <>
              <b>Balance {cash(selected.price - selected.deposit.total)}</b>
              {selected.balance ? (
                <Payment booking={selected.balance} charter="balance" />
              ) : (
                <button
                  className="primary-btn"
                  disabled={action.isPending}
                  onClick={() => run('quotes/' + selected.id + '/balance')}
                >
                  Pay remaining balance
                </button>
              )}
            </>
          )}
        </>
      )}
      {action.error && <p role="alert">{action.error.message}</p>}
    </div>
  );
}
export function Requests({ expand = false }: { expand?: boolean }) {
  const { data: user } = useSession();
  const result = useQuery({
    queryKey: ['charter', 'mine', user?.id],
    queryFn: () => api<Request[]>('charter/requests'),
    enabled: !!user,
    refetchInterval: 15000,
  });
  if (!user) return null;
  return (
    <div className="charter my-5">
      {expand && <h3>My charters</h3>}
      {result.isPending && <p role="status">Loading charters…</p>}
      {result.error && (
        <p role="alert">
          {result.error.message} <button onClick={() => result.refetch()}>Retry</button>
        </p>
      )}
      {result.data?.length === 0 && (
        <div className="trip-empty">
          <span className="travel-icon">
            <Plane />
          </span>
          <h3>No charter requests yet.</h3>
          <p>Compare aircraft and request a quote for your next trip.</p>
          <Link href="/?mode=charter#plan" className="primary-btn">
            Plan a charter
          </Link>
        </div>
      )}
      {result.data?.map((r, i) => (
        <details key={r.id} open={expand && i === 0} className="py-3 border-b border-slate-200">
          <summary>
            {r.origin} → {r.destination} ·{' '}
            {r.closed
              ? r.quotes.some((q) => q.deposit)
                ? 'Reservation'
                : 'Withdrawn'
              : r.quotes.length + ' quotes'}
          </summary>
          <Summary r={r} />
          <Comparison r={r} now={result.dataUpdatedAt} />
        </details>
      ))}
    </div>
  );
}
function Operator() {
  const [deleting, setDeleting] = useState<string | null>(null);
  const { data: user } = useSession();
  const query = useQuery({
    queryKey: ['charter', 'operator', user?.id],
    queryFn: () => api<{ fleet: PlaneInfo[]; requests: Request[] }>('operator'),
    enabled: user?.role === 'OPERATOR',
    refetchInterval: 15000,
  });
  const action = useAction();
  function submit(e: FormEvent<HTMLFormElement>, path: string) {
    e.preventDefault();
    const form = e.currentTarget;
    const fields = Object.fromEntries(new FormData(form));
    const data = Object.fromEntries(
      Object.entries(fields).map(([k, v]) => [
        k,
        ['start', 'end'].includes(k)
          ? iso(String(v))
          : ['range', 'seats', 'rate', 'price'].includes(k)
            ? Number(v)
            : v,
      ]),
    );
    action.mutate({ path: 'operator/' + path, data }, { onSuccess: () => form.reset() });
  }
  if (!query.data) return <p>{query.error?.message || 'Loading dashboard…'}</p>;
  const { fleet, requests } = query.data;
  return (
    <>
      <h2>Operator dashboard</h2>
      <p>Manage aircraft, maintenance and quotes · All times IST</p>
      <div role="status" className="sticky top-0 bg-white text-blue-800 z-10">
        {action.error?.message || (action.isSuccess ? 'Saved' : action.isPending ? 'Saving…' : '')}
      </div>
      <div className="charter-grid mt-6">
        <section>
          <h3>Requests & reservations</h3>
          {!requests.length && <p>No open requests.</p>}
          {requests.map((r) => (
            <article key={r.id} className="ticket">
              <Summary r={r} />
              {r.quotes.map((q) => (
                <div className="my-3" key={q.id}>
                  <b>
                    {q.plane.model} · {cash(q.price)}
                  </b>
                  <p>{q.terms}</p>
                  {q.deposit && (
                    <p>
                      {q.deposit.reference} · {state(q)} · Advance {cash(q.deposit.total)} · Balance{' '}
                      {cash(q.price - q.deposit.total)}
                    </p>
                  )}
                </div>
              ))}
              {!r.closed && (
                <form onSubmit={(e) => submit(e, 'quotes')}>
                  <input type="hidden" name="requestId" value={r.id} />
                  <select aria-label="Aircraft" name="planeId" required>
                    {fleet
                      .filter((p) => p.seats >= r.guests)
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.model}
                          {r.preferred === p.id ? ' · Preferred' : ''}
                        </option>
                      ))}
                  </select>
                  <input
                    aria-label="Quote amount"
                    type="number"
                    name="price"
                    min="1000"
                    required
                    placeholder="All-inclusive INR"
                  />
                  <input name="terms" required maxLength={500} placeholder="Inclusions and terms" />
                  <button disabled={action.isPending} className="primary-btn">
                    Submit or revise quote
                  </button>
                </form>
              )}
            </article>
          ))}
        </section>
        <section>
          <h3>Fleet & availability</h3>
          <details className="ticket">
            <summary>Add aircraft</summary>
            <form onSubmit={(e) => submit(e, 'aircraft')}>
              {['operator', 'model', 'category', 'seats', 'range', 'rate', 'amenities'].map(
                (name, i) => (
                  <label key={name}>
                    {
                      [
                        'Operator',
                        'Model',
                        'Category',
                        'Seats',
                        'Range (km)',
                        'Hourly rate (INR)',
                        'Amenities',
                      ][i]
                    }
                    <input required name={name} type={i >= 3 && i <= 5 ? 'number' : 'text'} />
                  </label>
                ),
              )}
              <select aria-label="Home airport" name="base">
                {airports.map((p) => (
                  <option key={p.code}>{p.code}</option>
                ))}
              </select>
              <button className="primary-btn" disabled={action.isPending}>
                Add to fleet
              </button>
            </form>
          </details>
          {fleet.map((p) => (
            <details key={p.id} className="ticket">
              <summary>
                {p.model} · {p.base} · {p.seats} seats
              </summary>
              {requests
                .filter((r) =>
                  r.quotes.some(
                    (q) =>
                      q.plane.id === p.id &&
                      q.deposit &&
                      ['PAID', 'PENDING'].includes(q.deposit.status),
                  ),
                )
                .map((r) => (
                  <p key={r.id}>
                    Reserved {stamp(r.start)} – {stamp(r.end)}
                  </p>
                ))}
              {deleting === p.id ? (
                <div
                  className="my-4 rounded-xl border border-red-200 bg-red-50 p-4"
                  role="group"
                  aria-label="Confirm aircraft deletion"
                >
                  <p>
                    Delete {p.model} from your fleet? It will be removed from the catalogue. Booking
                    history will be kept.
                  </p>
                  <div className="flex gap-3 mt-3">
                    <button
                      className="secondary-btn text-red-700"
                      disabled={action.isPending}
                      onClick={() =>
                        action.mutate(
                          { path: 'operator/aircraft/' + p.id + '/remove' },
                          { onSuccess: () => setDeleting(null) },
                        )
                      }
                    >
                      {action.isPending ? 'Deleting…' : 'Confirm delete'}
                    </button>
                    <button
                      className="secondary-btn"
                      disabled={action.isPending}
                      onClick={() => setDeleting(null)}
                    >
                      Keep aircraft
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  className="text-red-700 my-4"
                  onClick={() => {
                    action.reset();
                    setDeleting(p.id);
                  }}
                >
                  Delete aircraft
                </button>
              )}
              {p.blocks.map((b) => (
                <p key={b.id}>
                  {stamp(b.start)} – {stamp(b.end)}{' '}
                  <button
                    className="text-blue-700"
                    onClick={() => action.mutate({ path: 'operator/blocks/' + b.id + '/remove' })}
                  >
                    Unblock
                  </button>
                </p>
              ))}
              <form onSubmit={(e) => submit(e, 'aircraft/' + p.id + '/blocks')}>
                <label>
                  Block from
                  <input name="start" type="datetime-local" required />
                </label>
                <label>
                  Until
                  <input name="end" type="datetime-local" required />
                </label>
                <button className="secondary-btn">Block availability</button>
              </form>
            </details>
          ))}
        </section>
      </div>
    </>
  );
}
export function Charter({
  trip,
  edit,
  operator,
}: {
  trip: Trip;
  edit: () => void;
  operator: boolean;
}) {
  const { data: user } = useSession();
  const show = usePanel((s) => s.show);
  const fleet = useQuery({
    queryKey: ['charter', 'fleet'],
    queryFn: () => api<PlaneInfo[]>('charter/aircraft'),
    refetchInterval: 15000,
  });
  const [time, setTime] = useState('10:00'),
    [back, setBack] = useState('18:00'),
    [preferred, setPreferred] = useState<string | null>(null),
    [notes, setNotes] = useState(''),
    [instant, setInstant] = useState(true);
  const action = useAction();
  const start = iso(trip.departure + 'T' + time);
  const end = new Date(
    Date.parse(trip.returning ? iso(trip.returning + 'T' + back) : start) + 10800000,
  ).toISOString();
  const planes = fleet.data?.filter((p) => p.seats >= trip.adults);
  return (
    <main className="market charter">
      <div className="wrap">
        <button className="flex gap-2 mb-4" onClick={edit}>
          <ArrowLeft /> Back to planner
        </button>
        {operator ? (
          <Operator />
        ) : (
          <>
            <h2>
              {airport(trip.origin).city} {trip.returning ? '↔' : '→'}{' '}
              {airport(trip.destination).city}
            </h2>
            <p>
              Private charter · {displayDate(trip.departure)} · {trip.adults} guests · Simulated
              aircraft and fares
            </p>
            <div className="charter-grid mt-6">
              <section>
                <h3>Aircraft catalogue</h3>
                {fleet.error?.message}
                {planes?.length === 0 && <p>No aircraft with enough seats.</p>}
                {planes?.map((p) => {
                  const busy = p.busy.some((b) => b.start < end && b.end > start);
                  return (
                    <article className="ticket" key={p.id}>
                      <div className="flex justify-between gap-2">
                        <div>
                          <small>
                            {p.operator} · {p.category}
                          </small>
                          <h3>{p.model}</h3>
                        </div>
                        <Plane color="#115de7" size={34} />
                      </div>
                      <p className="flex gap-2 items-center">
                        <Users size={16} />
                        {p.seats} seats <MapPin size={16} />
                        {p.base} · {p.range.toLocaleString()} km range
                      </p>
                      <p>{p.amenities}</p>
                      <div className="flex flex-wrap gap-3 mt-4 items-center justify-between">
                        <b>From {cash(p.rate)}/hr</b>
                        <button
                          disabled={busy}
                          className={preferred === p.id ? 'primary-btn' : 'secondary-btn'}
                          onClick={() => setPreferred(preferred === p.id ? null : p.id)}
                        >
                          {busy
                            ? 'Unavailable'
                            : preferred === p.id
                              ? 'Preferred ✓'
                              : 'Set preference'}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </section>
              <section>
                <div className="ticket">
                  <h3>Request quotes</h3>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!user) return show('login');
                      action.mutate({
                        path: 'charter/requests',
                        data: {
                          origin: trip.origin,
                          destination: trip.destination,
                          start,
                          end,
                          returning: !!trip.returning,
                          guests: trip.adults,
                          notes,
                          preferred,
                          instant,
                        },
                      });
                    }}
                  >
                    <label>
                      Departure time · IST
                      <input
                        type="time"
                        value={time}
                        onChange={(e) => {
                          setTime(e.target.value || '10:00');
                          setPreferred(null);
                        }}
                      />
                    </label>
                    {trip.returning && (
                      <label>
                        Return · {displayDate(trip.returning)} IST
                        <input
                          type="time"
                          value={back}
                          onChange={(e) => {
                            setBack(e.target.value || '18:00');
                            setPreferred(null);
                          }}
                        />
                      </label>
                    )}
                    <label>
                      Special requirements
                      <textarea
                        maxLength={500}
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder="Catering, baggage, accessibility…"
                      />
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        checked={instant}
                        onChange={() => setInstant(!instant)}
                      />{' '}
                      Include instant demo quotes
                    </label>
                    <small>
                      Operators see your route and notes. Each leg takes 3 hours. Aircraft stay
                      reserved between legs.
                    </small>
                    <button className="primary-btn" disabled={action.isPending}>
                      {user ? 'Request quotations' : 'Log in to request quotes'}
                    </button>
                    {action.error && <p role="alert">{action.error.message}</p>}
                    {action.isSuccess && <p role="status">Request sent. Compare quotes below.</p>}
                  </form>
                </div>
                <div className="ticket">
                  <Requests expand />
                </div>
              </section>
            </div>
          </>
        )}
      </div>
    </main>
  );
}
