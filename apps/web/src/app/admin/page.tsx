'use client';
import { System } from './system';
import { useState } from 'react';
import Link from 'next/link';
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import {
  ChartColumn,
  Users,
  Plane,
  Ticket,
  Wallet,
  History,
  Activity,
  RefreshCw,
  ArrowLeft,
} from 'lucide-react';
import { useSession, type User } from '@/lib/auth';
import { api } from '@/components/commercial';
import './admin.css';

const sections = [
  'Revenue',
  'Users',
  'Operators',
  'Bookings',
  'Payments',
  'Activity',
  'System',
] as const;
type Section = (typeof sections)[number];
const icons = [ChartColumn, Users, Plane, Ticket, Wallet, History, Activity];
const money = (n: number) => '₹' + n.toLocaleString('en-IN');
const date = (v: string) =>
  new Date(v).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
type Point = { day: string; kind: string; gross: number; refund: number; count: number };
type Stats = {
  live: boolean;
  asOf: number;
  series: Point[];
  pending: number;
  refunds: number;
  users: number;
  bookings: number;
};
type Person = User & {
  company: string;
  certificate: string;
  verification: string;
  decision: string;
  suspended: boolean;
  createdAt: string;
  _count: { bookings: number; fleet: number };
};
type Bill = {
  inventory: string;
  pnr?: string;
  supplierOrder?: string;
  tickets: string[];
  reference: string;
  status: string;
  createdAt: string;
  paidAt: string;
  user: { email: string };
  total: number;
  paymentId: string;
  gatewayOrder: string;
  refundAmount: number;
  refundId: string;
  mailStatus: string;
  itinerary: {
    trip?: { origin: string; destination: string; cabin: string };
    flights?: { number: string; date: string }[];
  };
};
type Entry = {
  actor: string;
  target: string;
  action: string;
  detail: string;
  createdAt: string;
  id: string;
};
type Change = { path: string; action: string; label: string; target: string };

export default function Page() {
  const [client] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  );
  return (
    <QueryClientProvider client={client}>
      <Dashboard />
    </QueryClientProvider>
  );
}
function Dashboard() {
  const session = useSession();
  const client = useQueryClient();
  const [section, set] = useState<Section>('Revenue');
  if (session.data?.role !== 'ADMIN')
    return (
      <main className="p-10 text-center">
        <p>
          {session.isLoading
            ? 'Checking access…'
            : 'Sign in with an administrator account to continue.'}
        </p>
        <Link className="text-blue-700" href="/">
          Return to AeroVia
        </Link>
      </main>
    );
  return (
    <main className="ops">
      <div className="ops-inner">
        <header className="flex flex-wrap gap-4 justify-between items-center">
          <Link className="flex gap-2 items-center font-bold" href="/">
            <ArrowLeft size={17} /> AeroVia
          </Link>
          <span>{session.data.email}</span>
        </header>
        <div className="flex justify-between items-center my-7">
          <h1 className="text-3xl font-bold">Admin dashboard</h1>
          <button onClick={() => client.invalidateQueries()}>
            <RefreshCw size={15} /> Refresh
          </button>
        </div>
        <nav aria-label="Administration">
          {sections.map((name, i) => {
            const Icon = icons[i]!;
            return (
              <button
                key={name}
                aria-current={section === name ? 'page' : undefined}
                onClick={() => set(name)}
              >
                <Icon size={17} />
                {name}
              </button>
            );
          })}
        </nav>
        {section === 'System' ? (
          <System />
        ) : section === 'Revenue' ? (
          <Revenue />
        ) : (
          <Directory key={section} section={section} />
        )}
      </div>
    </main>
  );
}
function Revenue() {
  const [days, set] = useState('30');
  const { data, error } = useQuery({
    queryKey: ['analytics', days],
    queryFn: () => api<Stats>('admin/analytics?days=' + days),
  });
  const points = data?.series ?? [];
  const sum = (field: 'gross' | 'refund' | 'count', list = points) =>
    list.reduce((n, x) => n + x[field], 0);
  const net = (list: Point[]) => sum('gross', list) - sum('refund', list);
  const daily = Array.from({ length: Number(days) }, (_, i) => {
    const day = new Date((data?.asOf ?? 0) + 19800000 - (Number(days) - 1 - i) * 86400000)
      .toISOString()
      .slice(0, 10);
    return { day, value: net(points.filter((x) => x.day === day)) };
  });
  const max = Math.max(1, ...daily.map((x) => x.value));
  return (
    <>
      <div className="flex justify-between items-center mb-4">
        <h2>Collections · INR</h2>
        <select aria-label="Reporting period" value={days} onChange={(e) => set(e.target.value)}>
          {[7, 30, 90].map((n) => (
            <option key={n} value={n}>
              Last {n} days
            </option>
          ))}
        </select>
      </div>
      {!data ? (
        <p>{error?.message ?? 'Loading totals…'}</p>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              ['Net collected', money(net(points))],
              ['Gross payments', money(sum('gross'))],
              ['Completed refunds', money(sum('refund'))],
              ['Payments received', sum('count')],
            ].map(([k, v]) => (
              <article key={k}>
                <small>{k}</small>
                <strong className="block text-2xl mt-2">{v}</strong>
              </article>
            ))}
          </div>
          <div className="grid lg:grid-cols-3 gap-4 my-4">
            <article className="lg:col-span-2">
              <h2>Daily net collections</h2>
              <div className="flex gap-0.5 items-end h-44 mt-4 border-b border-slate-200">
                {daily.map((p) => (
                  <div
                    key={p.day}
                    title={p.day + ' · ' + money(p.value)}
                    className="flex-1 rounded-t bg-blue-600 hover:bg-blue-400"
                    style={{ height: (p.value / max) * 100 + '%' }}
                  />
                ))}
              </div>
              <div className="flex justify-between">
                <small>{daily[0]?.day}</small>
                <small>{daily.at(-1)?.day}</small>
              </div>
              <details className="mt-4">
                <summary>Daily amounts</summary>
                {daily.map((x) => (
                  <p key={x.day}>
                    {x.day} · {money(x.value)}
                  </p>
                ))}
              </details>
            </article>
            <article>
              <h2>Net by service</h2>
              {['Commercial', 'Charter'].map((k) => (
                <p key={k}>
                  {k} <b>{money(net(points.filter((x) => x.kind === k)))}</b>
                </p>
              ))}
              <hr className="my-5 border-slate-200" />
              <h2>Operations</h2>
              <p>{data.bookings} booking records in period</p>
              <p>{data.users} accounts overall</p>
              <p>{data.pending} applications awaiting review</p>
              <p>{data.refunds} pending or failed refunds</p>
            </article>
          </div>
          <small>
            {data.live ? 'Live payments' : 'Test and simulator payments'} grouped by capture day in
            IST. Completed refunds reduce the original day’s collections. Charter advances and
            balances count separately.
          </small>
        </>
      )}
    </>
  );
}
function Directory({ section }: { section: Section }) {
  const people = section === 'Users' || section === 'Operators';
  const [page, setPage] = useState(1);
  const [q, search] = useState('');
  const [status, filter] = useState(section === 'Operators' ? 'PENDING' : '');
  const [change, choose] = useState<Change | null>(null);
  const [message, show] = useState('');
  const client = useQueryClient();
  const route = people ? 'users' : section === 'Activity' ? 'events' : 'bookings';
  const params = new URLSearchParams({ q, status, page: String(page) });
  if (section === 'Payments') params.set('payments', 'yes');
  const { data, error } = useQuery({
    queryKey: [section, q, status, page],
    queryFn: () =>
      api<{ total: number; rows: (Person | Bill | Entry)[] }>('admin/' + route + '?' + params),
  });
  const mutation = useMutation({
    mutationFn: ({ item, reason }: { item: Change; reason: string }) =>
      api<Entry>(item.path, { action: item.action, reason }),
    onSuccess: async (result) => {
      choose(null);
      show('Recorded · ' + result.action + ' · ' + result.detail);
      await client.invalidateQueries();
    },
    onError: () => client.invalidateQueries(),
  });
  const options =
    section === 'Operators'
      ? ['PENDING', 'APPROVED', 'REJECTED', 'APPLICATIONS']
      : people
        ? ['', 'CUSTOMER', 'SUPPORT', 'OPERATOR', 'ADMIN', 'SUSPENDED']
        : [
            '',
            'PENDING',
            'PAID',
            'ISSUING',
            'REVIEW',
            'CANCELLED',
            'REFUND_PENDING',
            'REFUND_FAILED',
            'REFUNDED',
            'LEGACY',
          ];
  function action(row: Person | Bill, key: string, label: string) {
    const item =
      'email' in row
        ? { target: row.email, path: 'admin/users/' + row.id }
        : { target: row.reference, path: 'bookings/' + row.reference + '/admin/' + key };
    return (
      <button
        onClick={() => {
          mutation.reset();
          show('');
          choose({ ...item, action: key, label });
        }}
      >
        {label}
      </button>
    );
  }
  return (
    <>
      <form
        className="flex flex-wrap gap-2 mb-5"
        onSubmit={(e) => {
          e.preventDefault();
          search(String(new FormData(e.currentTarget).get('search')).trim());
          setPage(1);
        }}
      >
        <input
          name="search"
          aria-label="Search"
          maxLength={120}
          className="flex-1"
          placeholder={
            people
              ? 'Name, email, company or certificate'
              : section === 'Activity'
                ? 'Actor, target, action or note'
                : 'Booking reference, email or transaction ID'
          }
        />
        {section !== 'Activity' && (
          <select
            aria-label="Filter status"
            value={status}
            onChange={(e) => {
              filter(e.target.value);
              setPage(1);
            }}
          >
            {options.map((o) => (
              <option value={o} key={o}>
                {o.replaceAll('_', ' ') || 'All records'}
              </option>
            ))}
          </select>
        )}
        <button>Search</button>
      </form>
      {message && <article role="status">{message}</article>}
      {error && <p role="alert">{error.message}</p>}
      {!data && !error && <p>Loading records…</p>}
      {data && (
        <>
          <p className="mb-3">
            {data.total} records · Page {page}
          </p>
          <div className="grid gap-3">
            {data.rows.map((r) => {
              if ('actor' in r)
                return (
                  <article key={r.id}>
                    <small>
                      {date(r.createdAt)} IST · Admin {r.actor}
                    </small>
                    <p>
                      <b>{r.action}</b> · {r.target}
                    </p>
                    {r.detail}
                  </article>
                );
              if ('email' in r)
                return (
                  <article key={r.id}>
                    <small>
                      {r.role} · {r.suspended ? 'Suspended' : 'Active'} · Joined {date(r.createdAt)}{' '}
                      IST
                    </small>
                    <h2>
                      {r.firstName} {r.lastName}
                    </h2>
                    <p>
                      {r.email} · {r._count.bookings} bookings · {r._count.fleet} aircraft
                    </p>
                    <small>{r.id}</small>
                    {r.verification !== 'NONE' && (
                      <p>
                        {r.verification} · {r.company ?? 'Existing operator'} · Certificate{' '}
                        {r.certificate ?? '—'} {r.decision && ' · ' + r.decision}
                      </p>
                    )}
                    {r.role !== 'ADMIN' && (
                      <div className="ops-actions">
                        {r.suspended ? (
                          action(r, 'restore', 'Restore access')
                        ) : (
                          <>
                            {r.verification === 'PENDING' ? (
                              <>
                                {action(r, 'approve', 'Approve operator')}
                                {action(r, 'reject', 'Reject')}
                              </>
                            ) : r.role === 'CUSTOMER' ? (
                              action(r, 'support', 'Make support')
                            ) : r.role === 'SUPPORT' ? (
                              action(r, 'customer', 'Make customer')
                            ) : null}
                            {action(r, 'revoke', 'End sessions')}
                            {action(r, 'suspend', 'Suspend')}
                          </>
                        )}
                      </div>
                    )}
                  </article>
                );
              const trip = r.itinerary?.trip;
              return (
                <article key={r.reference}>
                  <small>
                    {r.reference} · {date(r.createdAt)} IST · {r.user.email}
                  </small>
                  <h2>
                    {trip && trip.origin + ' → ' + trip.destination + ' · '}
                    {money(r.total)} · {r.status}
                  </h2>
                  <p>
                    {trip?.cabin}{' '}
                    {r.itinerary?.flights?.map((f) => f.number + ' · ' + f.date).join(' / ')}
                  </p>
                  <p>
                    {r.inventory !== 'mock' && (
                      <span>
                        Duffel {r.inventory} · PNR {r.pnr ?? 'Pending'} · {r.supplierOrder} ·{' '}
                        {r.tickets.join(', ')}{' '}
                      </span>
                    )}
                    {r.gatewayOrder?.startsWith('demo_')
                      ? 'Simulator'
                      : r.gatewayOrder
                        ? r.inventory === 'live'
                          ? 'Razorpay live'
                          : 'Razorpay test'
                        : 'No order'}{' '}
                    · Email {r.mailStatus}
                  </p>
                  <small>
                    Order {r.gatewayOrder ?? '—'} · Payment {r.paymentId ?? '—'}{' '}
                    {r.paidAt && date(r.paidAt) + ' IST'} · Refund {money(r.refundAmount)}{' '}
                    {r.refundId}
                  </small>
                  <div className="ops-actions">
                    {r.gatewayOrder && action(r, 'sync', 'Reconcile')}
                    {section === 'Bookings' && (
                      <>
                        {r.paymentId &&
                          ['FAILED', 'QUEUED'].includes(r.mailStatus) &&
                          action(r, 'email', 'Retry email')}
                        {!(r.inventory !== 'mock' && r.paymentId) &&
                          ['PENDING', 'PAID'].includes(r.status) &&
                          !(
                            r.reference.startsWith('CH-') &&
                            (r.paymentId || trip?.cabin.includes('balance'))
                          ) &&
                          action(r, 'cancel', 'Cancel booking')}
                      </>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
          <div className="ops-actions">
            <button disabled={page === 1} onClick={() => setPage(page - 1)}>
              Previous
            </button>
            <button disabled={page * 15 >= data.total} onClick={() => setPage(page + 1)}>
              Next
            </button>
          </div>
        </>
      )}
      {change && (
        <dialog
          ref={(el) => {
            if (el && !el.open) el.showModal();
          }}
          onCancel={(e) => {
            e.preventDefault();
            if (!mutation.isPending) choose(null);
          }}
        >
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              mutation.mutate({
                item: change,
                reason: String(new FormData(e.currentTarget).get('reason')),
              });
            }}
          >
            <h2>{change.label}</h2>
            <p>{change.target}</p>
            {change.action === 'cancel' && (
              <p>
                This cancels the booking and initiates any eligible refund. Non-refundable fares are
                retained.
              </p>
            )}
            {['approve', 'reject'].includes(change.action) && (
              <p>
                Manually check the company and certificate. The applicant may see this decision.
              </p>
            )}
            <input
              name="reason"
              aria-label="Reason"
              required
              minLength={3}
              maxLength={300}
              placeholder="Reason for this action"
            />
            {mutation.error && <p role="alert">{mutation.error.message}</p>}
            <div className="flex gap-3">
              <button disabled={mutation.isPending}>Confirm</button>
              <button type="button" disabled={mutation.isPending} onClick={() => choose(null)}>
                Back
              </button>
            </div>
          </form>
        </dialog>
      )}
    </>
  );
}
