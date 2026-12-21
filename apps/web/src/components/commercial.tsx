import { FilterSelect } from './filter-select';
import Link from 'next/link';
import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Plane,
  ArrowLeft,
  CreditCard,
  ChevronDown,
  ArrowRight,
  Search as SearchIcon,
} from 'lucide-react';
import { airport, travellers, displayDate, type Trip } from '@/lib/trip';
import { currentUser, useSession } from '@/lib/auth';
import { usePanel } from '@/lib/panel';

type Flight = {
  inbound?: Flight;
  expires?: string;
  segments?: {
    from: string;
    to: string;
    depart: string;
    arrive: string;
    operator: string;
    number: string;
  }[];
  id: number;
  airline: string;
  number: string;
  date: string;
  from: string;
  to: string;
  start: number;
  minutes: number;
  via: string | null;
  base: number;
  tax: number;
  total: number;
  refundable: boolean;
};
type Search = { inventory?: string; searchId: string; legs: Flight[][] };
type Passenger = { family?: string; phone?: string; title?: string; name: string; dob: string };
export type Booking = {
  inventory?: string;
  pnr?: string;
  tickets?: string[];
  offerExpires?: string;
  status: string;
  mailStatus: string;
  paymentId?: string;
  refundAmount: number;
  refundId?: string;
  userId: string;
  reference: string;
  total: number;
  passengers: Passenger[];
  itinerary: { trip: Trip; flights: Flight[] };
};
const money = (value: number) => '₹' + value.toLocaleString('en-IN');
const time = (n: number) =>
  String(Math.floor(n / 60) % 24).padStart(2, '0') +
  ':' +
  String(n % 60).padStart(2, '0') +
  (n >= 1440 ? ' +1' : '');
export async function api<T>(path: string, payload?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  if (payload) {
    const csrf = await fetch('/api/v1/auth/csrf').then((r) => r.json());
    if (!csrf.success) throw Error(csrf.message);
    headers['x-csrf-token'] = csrf.data.token;
    headers['Content-Type'] = 'application/json';
  }
  const response = await fetch('/api/v1/' + path, {
    signal: AbortSignal.timeout(45000),
    method: payload ? 'POST' : 'GET',
    headers,
    body: JSON.stringify(payload),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.success) {
    const id = response.headers.get('x-request-id');
    const msg =
      response.status === 429
        ? 'Too many requests. Please wait a minute.'
        : result?.message || 'Service unavailable. Check your booking status before retrying.';
    throw Error(msg + (id && response.status >= 500 ? ' Reference ' + id : ''));
  }
  return result.data;
}
function Route({ f }: { f: Flight }) {
  if (f.segments)
    return (
      <div className="grid gap-2 text-sm">
        {f.segments.map((s, i) => (
          <div key={i}>
            <b>
              {s.from} → {s.to} · {s.number}
            </b>
            <p>
              {s.depart.replace('T', ' ').slice(0, 16)} → {s.arrive.replace('T', ' ').slice(0, 16)}
            </p>
            <small>Operated by {s.operator}</small>
          </div>
        ))}
      </div>
    );
  return (
    <div className="flex items-center gap-4 justify-between">
      <strong>
        {time(f.start)}
        <small className="block">{f.from}</small>
      </strong>
      <div className="text-center text-xs text-slate-600">
        {Math.floor(f.minutes / 60)}h {f.minutes % 60}m
        <div className="border-t border-blue-300 my-1" />
        {f.via ? '1 stop · ' + f.via : 'Non-stop'}
      </div>
      <strong>
        {time(f.start + f.minutes)}
        <small className="block">{f.to}</small>
      </strong>
    </div>
  );
}
type Order = { key?: string; amount: number; order_id: string };
declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
  }
}
async function checkout(order: Order) {
  if (!window.Razorpay)
    await new Promise<void>((resolve, reject) => {
      const tag = document.createElement('script');
      tag.src = 'https://checkout.razorpay.com/v1/checkout.js';
      tag.onload = () => resolve();
      tag.onerror = () => reject(Error('Checkout unavailable. Try again.'));
      document.head.appendChild(tag);
    });
  return new Promise<object>((resolve, reject) => {
    const Razorpay = window.Razorpay!;
    new Razorpay({
      ...order,
      name: order.key?.startsWith('rzp_live_') ? 'AeroVia' : 'AeroVia · Test booking',
      currency: 'INR',
      handler: resolve,
      modal: {
        ondismiss: () => reject(Error('Checkout closed. Check payment status before retrying.')),
      },
    }).open();
  });
}
export function Payment({
  booking,
  charter,
}: {
  booking: Booking;
  charter?: 'advance' | 'balance';
}) {
  const cache = useQueryClient();
  const [demo, setDemo] = useState(false);
  const [cancel, setCancel] = useState(false);
  const path = 'bookings/' + booking.reference + '/';
  const detail = useQuery({
    queryKey: ['payment', booking.userId, booking.reference],
    initialData: booking,
    queryFn: () => api<Booking>(path + 'sync', {}),
    refetchOnMount: 'always',
    refetchInterval: (q) =>
      ['REFUND_PENDING', 'ISSUING'].includes(q.state.data?.status ?? '') ? 15000 : false,
    retry: false,
  });
  const b = detail.data;
  const mutation = useMutation({
    mutationFn: async (action: string) => {
      if (action === 'order') {
        const order = await api<Order>(path + 'order', {});
        if (!order.key) {
          setDemo(true);
          return;
        }
        return api<Booking>(path + 'verify', await checkout(order));
      }
      if (action === 'success' || action === 'failure')
        return api<Booking>(path + 'verify', { result: action });
      return api<Booking>(path + action, {});
    },
    onSuccess: async (data) => {
      if (!data) return;
      setDemo(false);
      setCancel(false);
      await cache.cancelQueries({ queryKey: ['payment', b.userId, b.reference] });
      cache.setQueryData(['payment', b.userId, b.reference], data);
      void cache.invalidateQueries({ queryKey: ['bookings'] });
      void cache.invalidateQueries({ queryKey: ['charter'] });
    },
  });
  const airline = !!b.inventory && b.inventory !== 'mock',
    live = b.inventory === 'live';
  const pending = b.status === 'PENDING',
    paid = b.status === 'PAID';
  const refund = paid
    ? b.itinerary.flights.reduce((n, f) => n + (f.refundable ? f.total : 0), 0)
    : 0;
  const labels: Record<string, string> = {
    PAID: airline
      ? live
        ? 'Airline reservation confirmed'
        : 'Test airline reservation confirmed'
      : 'Test payment confirmed',
    ISSUING: 'Payment received · Awaiting airline confirmation',
    REVIEW: 'Payment received · Airline confirmation needs review',
    PENDING: 'Awaiting payment',
    CANCELLED: 'Booking cancelled',
    REFUNDED: 'Booking cancelled · Refunded',
    REFUND_PENDING: 'Cancelled · Refund pending',
    REFUND_FAILED: 'Refund failed · Contact support',
    LEGACY: 'Legacy demo booking',
  };
  return (
    <fieldset
      disabled={mutation.isPending}
      className="grid gap-3 rounded-xl bg-slate-50 border border-slate-200 p-4 text-sm"
    >
      <strong className="text-lg">{labels[b.status]}</strong>
      {airline && (
        <div className="grid gap-1">
          {b.pnr && <strong className="text-xl">Airline PNR · {b.pnr}</strong>}
          {b.tickets?.length ? (
            <p>Ticket numbers · {b.tickets.join(', ')}</p>
          ) : paid ? (
            <p>Ticket numbers pending. Check status before travel.</p>
          ) : null}
          {pending && b.offerExpires && (
            <p>
              Fare expires by {new Date(b.offerExpires).toLocaleString('en-IN')}. Price and
              availability are checked again at checkout.
            </p>
          )}
          {['REVIEW', 'ISSUING'].includes(b.status) && (
            <p>Do not pay again. Check status or contact support with reference {b.reference}.</p>
          )}
          {paid && <p>Contact support for airline changes and cancellations.</p>}
        </div>
      )}
      {pending && !demo && (
        <button className="primary-btn" onClick={() => mutation.mutate('order')}>
          Pay {money(b.total)} · {live ? 'Live payment' : 'Test mode'}
        </button>
      )}
      {pending && demo && (
        <>
          <p>Local payment simulator · No money moves.</p>
          <button className="primary-btn" onClick={() => mutation.mutate('success')}>
            Simulate success
          </button>
          <button onClick={() => mutation.mutate('failure')}>Simulate decline</button>
        </>
      )}
      {b.paymentId && !['ISSUING', 'REVIEW'].includes(b.status) && (
        <>
          <p className="break-all">Payment · {b.paymentId}</p>
          {b.refundAmount > 0 && (
            <p>
              Refund · {money(b.refundAmount)} {b.refundId}
            </p>
          )}
          <div className="flex flex-wrap gap-4 text-blue-700 font-semibold">
            {paid && (!airline || !!b.tickets?.length) && (
              <a href={'/api/v1/' + path + 'documents/ticket'} download>
                E-ticket PDF
              </a>
            )}
            <a href={'/api/v1/' + path + 'documents/invoice'} download>
              Invoice PDF
            </a>
            <a href={'/api/v1/' + path + 'documents/email'} download>
              Download email
            </a>
          </div>
          <p>
            {b.mailStatus === 'SENT'
              ? 'Email submitted to mail server.'
              : b.mailStatus === 'PREVIEW'
                ? 'Email preview only · SMTP not configured.'
                : 'Email ' + b.mailStatus.toLowerCase()}
          </p>
          {['FAILED', 'QUEUED'].includes(b.mailStatus) && (
            <button onClick={() => mutation.mutate('email')}>Retry email</button>
          )}
        </>
      )}
      {(pending ||
        (airline && paid) ||
        ['ISSUING', 'REVIEW', 'REFUND_PENDING'].includes(b.status)) && (
        <button onClick={() => mutation.mutate('sync')}>Check status</button>
      )}
      {!(airline && paid) &&
        (!charter || (pending && charter === 'advance')) &&
        (paid || pending) &&
        (!cancel ? (
          <button className="text-red-700" onClick={() => setCancel(true)}>
            Cancel booking
          </button>
        ) : (
          <>
            <p>
              Cancel all flights? Refund: {money(refund)}. Only refundable legs qualify before
              departure.
            </p>
            <button
              className="secondary-btn text-red-700"
              onClick={() => mutation.mutate('cancel')}
            >
              Confirm cancellation
            </button>
            <button onClick={() => setCancel(false)}>Keep booking</button>
          </>
        ))}
      {mutation.isPending && <p>Processing…</p>}
      {(mutation.error || detail.error) && (
        <p role="alert" className="text-red-700">
          {(mutation.error || detail.error)?.message}
        </p>
      )}
    </fieldset>
  );
}

function Receipt({ booking: b }: { booking: Booking }) {
  return (
    <div className="grid gap-3 py-3">
      <strong>
        {b.inventory === 'live'
          ? 'AeroVia booking'
          : b.inventory === 'test'
            ? 'Duffel test booking'
            : 'Mock booking'}{' '}
        · {b.reference}
      </strong>
      {b.itinerary.flights.map((f) => (
        <div key={f.from}>
          <p className="text-sm mb-2">
            {displayDate(f.date)} · {f.airline} {f.number} · {f.segments ? 'Local times' : 'IST'}
          </p>
          <Route f={f} />
        </div>
      ))}
      <p>
        {b.passengers.map((p) => [p.name, p.family].filter(Boolean).join(' ')).join(', ')} ·{' '}
        {b.itinerary.trip.cabin}
      </p>
      <b>Total {money(b.total)}</b>
      <Payment booking={b} />
    </div>
  );
}
function HistoryRow({ booking: b }: { booking: Booking }) {
  const [open, setOpen] = useState(false);
  const { trip, flights } = b.itinerary;
  return (
    <details className="travel-card booking-card" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <span className="travel-icon">
          <Plane size={22} />
        </span>
        <span className="booking-route">
          <b>
            {airport(trip.origin).city} <ArrowRight size={17} /> {airport(trip.destination).city}
          </b>
          <small>
            {displayDate(trip.departure)}
            {trip.returning && ' – ' + displayDate(trip.returning)} · {flights[0]?.airline} ·{' '}
            {b.reference}
          </small>
        </span>
        <span className="travel-tag" data-status={b.status}>
          {b.status.replaceAll('_', ' ').toLowerCase()}
        </span>
        <b>{money(b.total)}</b>
        <ChevronDown size={19} className="expand-icon" />
      </summary>
      {open && <Receipt booking={b} />}
    </details>
  );
}
export function History() {
  const { data: user } = useSession();
  const [text, search] = useState('');
  const [status, filter] = useState('');
  const history = useQuery({
    queryKey: ['bookings', user?.id],
    queryFn: () => api<Booking[]>('bookings'),
    enabled: !!user,
    retry: false,
  });
  if (history.isPending) return <p role="status">Loading flights…</p>;
  if (history.error)
    return (
      <div className="trip-empty">
        <p role="alert">{history.error.message}</p>
        <button className="secondary-btn" onClick={() => history.refetch()}>
          Retry
        </button>
      </div>
    );
  if (!history.data.length)
    return (
      <div className="trip-empty">
        <span className="travel-icon">
          <Plane />
        </span>
        <h2>No flight bookings yet</h2>
        <p>When you book a flight, you’ll find the itinerary and payment details here.</p>
        <Link href="/#plan" className="primary-btn">
          Search flights
        </Link>
      </div>
    );
  const matches = history.data.filter((b) => {
    const t = b.itinerary.trip;
    return (
      (!status || b.status === status) &&
      [
        b.reference,
        b.pnr,
        t.origin,
        t.destination,
        airport(t.origin).city,
        airport(t.destination).city,
        ...b.itinerary.flights.map((f) => f.airline),
      ]
        .join(' ')
        .toLowerCase()
        .includes(text.trim().toLowerCase())
    );
  });
  return (
    <section>
      <div className="booking-tools">
        <label>
          <SearchIcon size={18} />
          <input
            type="search"
            aria-label="Search bookings"
            placeholder="City, airport, airline, reference or PNR"
            value={text}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        <select aria-label="Booking status" value={status} onChange={(e) => filter(e.target.value)}>
          <option value="">All statuses</option>
          {[...new Set(history.data.map((b) => b.status))].map((s) => (
            <option key={s} value={s}>
              {s.replaceAll('_', ' ').toLowerCase()}
            </option>
          ))}
        </select>
      </div>
      <div className="grid gap-4">
        {matches.map((b) => (
          <HistoryRow booking={b} key={b.reference} />
        ))}
      </div>
      {!matches.length && (
        <div className="trip-empty">
          <h2>No matching bookings</h2>
          <button
            className="secondary-btn"
            onClick={() => {
              search('');
              filter('');
            }}
          >
            Clear filters
          </button>
        </div>
      )}
    </section>
  );
}
export function Commercial({ trip, edit }: { trip: Trip; edit: () => void }) {
  const show = usePanel((s) => s.show);
  const { data: user } = useSession();
  const cache = useQueryClient();
  const config = useQuery({
    queryKey: ['flight-mode'],
    queryFn: () => api<{ inventory: string }>('flights/mode'),
    retry: false,
  });
  const [ages, setAges] = useState<number[]>();
  const askAges = config.data?.inventory !== 'mock' && trip.children + trip.infants > 0 && !ages;
  const search = useQuery({
    queryKey: ['flights', trip, ages, config.data?.inventory],
    enabled: !!config.data && !askAges,
    queryFn: () => api<Search>('flights/search', { ...trip, ages }),
    gcTime: 0,
    staleTime: Infinity,
    retry: false,
  });
  const [selected, setSelected] = useState<Flight[]>([]);
  const [review, setReview] = useState(false);
  const [airline, setAirline] = useState('');
  const [direct, setDirect] = useState(false);
  const [max, setMax] = useState('');
  const [period, setPeriod] = useState('');
  const [flex, setFlex] = useState(false);
  const [sort, setSort] = useState<'total' | 'minutes' | 'start'>('total');
  const [people, setPeople] = useState<Passenger[]>(() =>
    Array.from({ length: trip.adults + trip.children + trip.infants }, () => ({
      name: '',
      dob: '',
    })),
  );
  const booking = useMutation({
    mutationFn: async () => {
      const account = await currentUser(new AbortController().signal);
      if (!account || account.id !== user?.id) {
        cache.setQueryData(['session'], account);
        throw Error('Your account changed. Please sign in and review again.');
      }
      return api<Booking>('bookings', {
        searchId: search.data?.searchId,
        choices: selected.map((f) => f.id),
        passengers: people,
      });
    },
    onSuccess: () => cache.invalidateQueries({ queryKey: ['bookings'] }),
  });
  const provider = !!search.data?.inventory && search.data.inventory !== 'mock';
  const live = search.data?.inventory === 'live';
  const leg = search.data?.legs[selected.length];
  const offered = (leg ?? []).filter(
    (f) =>
      !selected.length ||
      trip.returning !== trip.departure ||
      f.start >= selected[0].start + selected[0].minutes + 60,
  );
  const list = offered
    .filter(
      (f) =>
        (!airline || airline === f.airline) &&
        (!direct || (!f.via && !f.inbound?.via)) &&
        (!flex || f.refundable) &&
        (!max || f.total <= Number(max)) &&
        (!period || Math.floor(f.start / 360) === Number(period)),
    )
    .sort((a, b) => a[sort] - b[sort]);
  const sum = (field: 'base' | 'tax' | 'total') =>
    money(selected.reduce((s, f) => s + f[field], 0));
  function back() {
    booking.reset();
    if (review) setReview(false);
    else if (selected.length) setSelected(selected.slice(0, -1));
    else edit();
  }
  if (config.error)
    return (
      <main className="wrap py-10">
        <p role="alert">{config.error.message}</p>
        <button onClick={() => config.refetch()}>Retry</button>
      </main>
    );
  if (config.data && askAges)
    return (
      <main className="wrap py-10">
        <form
          className="ticket grid gap-4 max-w-xl mx-auto"
          onSubmit={(e) => {
            e.preventDefault();
            setAges(Array.from(new FormData(e.currentTarget).values(), Number));
          }}
        >
          <h2>Ages on departure</h2>
          <p>The airline uses each child’s age to price this trip.</p>
          {Array.from({ length: trip.children + trip.infants }, (_, i) => (
            <label key={i}>
              {i < trip.children ? 'Child ' + (i + 1) : 'Infant ' + (i - trip.children + 1)}
              <input
                className="ml-3 border rounded p-2"
                name={'age' + i}
                type="number"
                min={i < trip.children ? 2 : 0}
                max={i < trip.children ? 11 : 1}
                required
              />
            </label>
          ))}
          <button className="primary-btn">Find flights</button>
          <button type="button" onClick={edit}>
            Edit search
          </button>
        </form>
      </main>
    );
  if (booking.data && user?.id === booking.data.userId)
    return (
      <main className="market">
        <section className="ticket max-w-xl mx-auto">
          <CreditCard size={42} className="text-green-600" />
          <h2>Booking details</h2>
          <p>
            {live
              ? 'Payment is required before airline confirmation.'
              : 'This simulation does not issue a travel ticket.'}
          </p>
          <Receipt booking={booking.data} />
          <button className="primary-btn" onClick={edit}>
            Plan another trip
          </button>
        </section>
      </main>
    );
  return (
    <main className="market">
      <div className="wrap">
        <div className="flex justify-between mb-5">
          <button disabled={booking.isPending} onClick={back} className="flex items-center gap-2">
            <ArrowLeft size={17} />
            {review ? 'Edit passengers' : selected.length ? 'Change flight' : 'Edit search'}
          </button>
          <button onClick={() => show('preview')}>Save trip</button>
        </div>
        <h2>
          {airport(trip.origin).city} {trip.returning ? '↔' : '→'} {airport(trip.destination).city}
        </h2>
        <p>
          {displayDate(trip.departure)} {trip.returning && ' – ' + displayDate(trip.returning)} ·{' '}
          {travellers(trip)} · {trip.cabin}
        </p>
        <p className="text-sm text-blue-700 mt-2 mb-6">
          {provider
            ? (live ? 'Live airline inventory' : 'Duffel test inventory') +
              ' · Local airport times · Total trip fare for all passengers'
            : search.data
              ? 'Simulated inventory · All times in IST · Fares for all travellers valid for 15 minutes'
              : 'Checking availability…'}
        </p>
        {search.isPending ? (
          <p>Finding flights…</p>
        ) : search.error ? (
          <p role="alert">
            {search.error.message} <button onClick={() => search.refetch()}>Retry</button>
          </p>
        ) : (
          <div className="market-grid">
            <section>
              {leg ? (
                <>
                  <h3>
                    {provider && trip.returning
                      ? 'Choose round trip'
                      : selected.length
                        ? 'Choose return'
                        : 'Choose departure'}{' '}
                    · {list.length} flights
                  </h3>
                  <div className="filters" role="group" aria-label="Flight filters">
                    <div className="filter-field">
                      <span>Departure</span>
                      <FilterSelect
                        label="Departure time"
                        value={period}
                        onChange={setPeriod}
                        options={[
                          { value: '', label: 'Any departure' },
                          { value: '1', label: 'Morning' },
                          { value: '2', label: 'Afternoon' },
                          { value: '3', label: 'Evening' },
                        ]}
                      />
                    </div>
                    <div className="filter-field">
                      <span>Maximum fare</span>
                      <input
                        className="fare-filter"
                        aria-label="Maximum price"
                        type="number"
                        min="0"
                        placeholder="Max fare (₹)"
                        value={max}
                        onChange={(e) => setMax(e.target.value)}
                      />
                    </div>
                    <div className="filter-field">
                      <span>Sort by</span>
                      <FilterSelect
                        label="Sort flights"
                        value={sort}
                        onChange={(value) => setSort(value as typeof sort)}
                        options={[
                          { value: 'total', label: 'Cheapest first' },
                          { value: 'minutes', label: 'Fastest first' },
                          { value: 'start', label: 'Earliest first' },
                        ]}
                      />
                    </div>
                    <div className="filter-field">
                      <span>Airline</span>
                      <FilterSelect
                        label="Airline"
                        value={airline}
                        onChange={setAirline}
                        options={[
                          { value: '', label: 'All airlines' },
                          ...[...new Set(leg.map((f) => f.airline))].map((a) => ({
                            value: a,
                            label: a,
                          })),
                        ]}
                      />
                    </div>
                    <label>
                      <input type="checkbox" checked={direct} onChange={() => setDirect(!direct)} />{' '}
                      Non-stop
                    </label>
                    {!provider && (
                      <label>
                        <input type="checkbox" checked={flex} onChange={() => setFlex(!flex)} />{' '}
                        Refundable
                      </label>
                    )}
                    {(period || max || airline || direct || flex || sort !== 'total') && (
                      <button
                        className="filter-reset"
                        onClick={() => {
                          setPeriod('');
                          setMax('');
                          setAirline('');
                          setDirect(false);
                          setFlex(false);
                          setSort('total');
                        }}
                      >
                        Reset filters
                      </button>
                    )}
                  </div>
                  {!list.length && <p>No matching flights. Change filters, times or dates.</p>}
                  {list.map((f) => (
                    <article className="ticket" key={f.id}>
                      <div className="flight-row">
                        <div>
                          <b>{f.airline}</b>
                          <small className="block">{f.number}</small>
                        </div>
                        <div>
                          <Route f={f} />
                          {f.inbound && (
                            <>
                              <hr className="my-2 border-slate-200" />
                              <Route f={f.inbound} />
                            </>
                          )}
                        </div>
                        <div>
                          <b>{money(f.total)}</b>
                          <small className="block">
                            {provider
                              ? 'Full itinerary'
                              : f.refundable
                                ? 'Refundable'
                                : 'Non-refundable'}
                          </small>
                        </div>
                        <button
                          className="primary-btn"
                          onClick={() => {
                            setSelected([...selected, f]);
                            setAirline('');
                            setFlex(false);
                            setMax('');
                            setPeriod('');
                            setDirect(false);
                            window.scrollTo(0, 0);
                          }}
                        >
                          Select
                        </button>
                      </div>
                      <details className="text-sm mt-4">
                        <summary>Fare details</summary>
                        {provider ? (
                          <p>
                            All segments included. Airline baggage and change rules apply. Check
                            with support before booking. Offer expires{' '}
                            {new Date(f.expires!).toLocaleString('en-IN')}.
                          </p>
                        ) : (
                          <>
                            Base {money(f.base)} + taxes {money(f.tax)} · 7 kg cabin and 15 kg
                            checked baggage per seated passenger.{' '}
                            {f.refundable
                              ? 'Refundable before departure.'
                              : 'No refund after confirmation.'}
                          </>
                        )}
                      </details>
                    </article>
                  ))}
                </>
              ) : (
                <form
                  className="ticket"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!review) setReview(true);
                    else if (user) booking.mutate();
                    else show('login');
                  }}
                >
                  <h3>{review ? 'Review booking' : 'Passenger details'}</h3>
                  <p className="text-sm my-3">
                    {live
                      ? 'Enter names exactly as on travel documents. Details will be shared with Duffel and the airline.'
                      : 'Use fictional details for this demo.'}{' '}
                    Ages at departure: adult 12+, child 2–11, infant under 2.
                  </p>
                  {people.map((p, i) => (
                    <fieldset key={i} className="mb-5">
                      <legend className="font-bold mb-2">
                        {i + 1}.{' '}
                        {i < trip.adults
                          ? 'Adult'
                          : i < trip.adults + trip.children
                            ? 'Child'
                            : 'Infant'}
                      </legend>
                      {review ? (
                        <p>
                          {p.title} {p.name} {p.family} · {p.dob} {p.phone}
                        </p>
                      ) : (
                        <div className="flex flex-wrap gap-3">
                          {provider && (
                            <label>
                              Title
                              <select
                                required
                                value={p.title ?? ''}
                                onChange={(e) =>
                                  setPeople(
                                    people.map((x, j) =>
                                      i === j ? { ...x, title: e.target.value } : x,
                                    ),
                                  )
                                }
                              >
                                <option value="">Choose</option>
                                {['mr', 'mrs', 'ms', 'miss', 'mstr'].map((v) => (
                                  <option key={v} value={v}>
                                    {v.toUpperCase()}
                                  </option>
                                ))}
                              </select>
                            </label>
                          )}
                          {(provider
                            ? (['name', 'family', 'dob', 'phone'] as const)
                            : (['name', 'dob'] as const)
                          ).map((k) => (
                            <label key={k}>
                              {k === 'phone'
                                ? 'Mobile with country code'
                                : k === 'family'
                                  ? 'Family name'
                                  : k === 'name'
                                    ? provider
                                      ? 'Given names'
                                      : 'Full name'
                                    : 'Date of birth'}
                              <input
                                required
                                minLength={2}
                                maxLength={100}
                                type={k === 'dob' ? 'date' : k === 'phone' ? 'tel' : 'text'}
                                placeholder={k === 'phone' ? '+919876543210' : undefined}
                                value={p[k] ?? ''}
                                onChange={(e) =>
                                  setPeople(
                                    people.map((x, j) =>
                                      i === j ? { ...x, [k]: e.target.value } : x,
                                    ),
                                  )
                                }
                              />
                            </label>
                          ))}
                        </div>
                      )}
                    </fieldset>
                  ))}
                  {review && user && <p className="mb-4">Account · {user.email}</p>}
                  {booking.error && (
                    <p role="alert" className="text-red-700 my-3">
                      {booking.error.message}{' '}
                      <button type="button" onClick={edit}>
                        Start over
                      </button>
                    </p>
                  )}
                  <button className="primary-btn" disabled={booking.isPending}>
                    {!review
                      ? 'Review booking'
                      : !user
                        ? 'Log in to confirm'
                        : booking.isPending
                          ? 'Confirming…'
                          : 'Continue to payment'}
                  </button>
                  {review && !user && (
                    <button className="ml-4" type="button" onClick={() => show('register')}>
                      Sign up
                    </button>
                  )}
                </form>
              )}
            </section>
            <aside className="ticket">
              <h3 className="flex gap-2 items-center">
                <Plane size={20} /> Your itinerary
              </h3>
              {!selected.length && (
                <p className="mt-4">Select a flight to see your fare breakdown.</p>
              )}
              {selected
                .flatMap((f) => (f.inbound ? [f, f.inbound] : [f]))
                .map((f) => (
                  <div className="my-5" key={f.from}>
                    <p className="text-sm mb-2">
                      {displayDate(f.date)} · {f.number}
                    </p>
                    <Route f={f} />
                    <small>
                      {f.airline} ·{' '}
                      {provider
                        ? 'Airline rules apply'
                        : f.refundable
                          ? 'Refundable'
                          : 'Non-refundable'}
                    </small>
                  </div>
                ))}
              <hr className="my-4 border-slate-200" />
              {!provider && (
                <>
                  Base fare <b className="float-right">{sum('base')}</b>
                  <br />
                  Taxes <b className="float-right">{sum('tax')}</b>
                </>
              )}
              <p className="text-xl mt-4">
                Total <b className="float-right">{sum('total')}</b>
              </p>
              <small>
                {live
                  ? 'Live payment. Confirmation depends on airline availability.'
                  : 'Test payments only. No real ticket.'}
              </small>
            </aside>
          </div>
        )}
      </div>
    </main>
  );
}
