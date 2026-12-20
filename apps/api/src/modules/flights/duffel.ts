import {
  BadRequestException,
  ConflictException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Booking } from '@prisma/client';
import { z } from 'zod';

export const mode = () => process.env.FLIGHT_MODE ?? 'mock';
const carrier = z.object({ name: z.string(), iata_code: z.string().nullable() });
const airport = z.object({ iata_code: z.string() });
const segment = z.object({
  origin: airport,
  destination: airport,
  departing_at: z.string(),
  arriving_at: z.string(),
  marketing_carrier: carrier,
  operating_carrier: carrier,
  marketing_carrier_flight_number: z.string(),
});
const offer = z.object({
  id: z.string().regex(/^off_[\w-]+$/),
  live_mode: z.boolean(),
  expires_at: z.iso.datetime({ offset: true }),
  total_amount: z.string().regex(/^\d+(\.\d+)?$/),
  total_currency: z.string(),
  tax_amount: z.string().nullable().optional(),
  passenger_identity_documents_required: z.literal(false),
  passengers: z.array(z.object({ id: z.string() })).min(1),
  slices: z
    .array(z.object({ duration: z.string(), segments: z.array(segment).min(1) }))
    .min(1)
    .max(2),
});
type Offer = z.infer<typeof offer>;
type Trip = {
  origin: string;
  destination: string;
  departure: string;
  returning: string | null;
  cabin: string;
  adults: number;
  children: number;
  infants: number;
  ages?: number[];
};
export const person = z.object({
  name: z
    .string()
    .trim()
    .regex(/^[a-zA-Z][a-zA-Z '-]*$/),
  family: z
    .string()
    .trim()
    .regex(/^[a-zA-Z][a-zA-Z '-]*$/),
  dob: z.iso.date(),
  title: z.enum(['mr', 'ms', 'mrs', 'miss', 'mstr']),
  phone: z.string().regex(/^\+[1-9]\d{7,14}$/),
});
export function checkMode(inventory: string) {
  if (
    inventory !== mode() ||
    inventory === 'mock' ||
    !process.env.DUFFEL_TOKEN?.startsWith('duffel_' + inventory + '_')
  )
    throw new ConflictException('Inventory mode changed. Contact support.');
}
async function request(path: string, data?: unknown) {
  checkMode(mode());
  const response = await fetch('https://api.duffel.com/air/' + path, {
    method: data ? 'POST' : 'GET',
    redirect: 'error',
    signal: AbortSignal.timeout(18000),
    headers: {
      Authorization: 'Bearer ' + process.env.DUFFEL_TOKEN,
      'Duffel-Version': 'v2',
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'Accept-Encoding': 'gzip',
    },
    body: data ? JSON.stringify({ data }) : undefined,
  }).catch(() => null);
  if (!response?.ok)
    throw new ServiceUnavailableException(
      'Airline service unavailable. Check your booking before retrying.',
    );
  const result = await response.json().catch(() => null);
  if (!result?.data) throw new ServiceUnavailableException('Invalid airline response.');
  return result.data as unknown;
}
function rate(currency: string) {
  if (currency === 'INR') return 1;
  if (
    process.env.DUFFEL_FX_CURRENCY !== currency ||
    !(Date.parse(process.env.DUFFEL_FX_UNTIL ?? '') > Date.now())
  )
    return 0;
  return Number(process.env.DUFFEL_FX_INR);
}
const digest = (o: Offer) =>
  createHash('sha256')
    .update(JSON.stringify([o.id, o.total_currency, o.total_amount, o.slices, o.passengers]))
    .digest('hex');
const expired = () =>
  new ConflictException('The airline fare expired or changed. Search again before payment.');
function slice(s: Offer['slices'][number], id: number) {
  const first = s.segments[0]!,
    last = s.segments.at(-1)!;
  const parts = /^P(?:(\d+)D)?T(?:(\d+)H)?(?:(\d+)M)?(?:\d+S)?$/.exec(s.duration);
  const start =
    Number(first.departing_at.slice(11, 13)) * 60 + Number(first.departing_at.slice(14, 16));
  const segments = s.segments.map((x) => ({
    from: x.origin.iata_code,
    to: x.destination.iata_code,
    depart: x.departing_at,
    arrive: x.arriving_at,
    operator: x.operating_carrier.name,
    number: (x.marketing_carrier.iata_code ?? '') + x.marketing_carrier_flight_number,
  }));
  return {
    id,
    airline: first.marketing_carrier.name,
    number: segments.map((x) => x.number).join(' / '),
    start,
    date: first.departing_at.slice(0, 10),
    from: first.origin.iata_code,
    to: last.destination.iata_code,
    minutes:
      Number(parts?.[1] ?? 0) * 1440 + Number(parts?.[2] ?? 0) * 60 + Number(parts?.[3] ?? 0),
    via:
      segments
        .slice(1)
        .map((x) => x.from)
        .join(', ') || null,
    segments,
    base: 0,
    tax: 0,
    total: 0,
    refundable: false,
  };
}
export async function searchAir(t: Trip) {
  const ages = t.ages ?? [];
  if (
    ages.length !== t.children + t.infants ||
    ages.some((age, i) => (i < t.children ? age < 2 || age >= 12 : age >= 2))
  )
    throw new BadRequestException('Enter the age at departure for every child and infant.');
  const slices = [{ origin: t.origin, destination: t.destination, departure_date: t.departure }];
  if (t.returning)
    slices.push({ origin: t.destination, destination: t.origin, departure_date: t.returning });
  const data = await request('offer_requests?return_offers=true&supplier_timeout=10000', {
    slices,
    cabin_class: t.cabin === 'First class' ? 'first' : t.cabin.toLowerCase().replace(' ', '_'),
    passengers: [
      ...Array.from({ length: t.adults }, () => ({ type: 'adult' })),
      ...ages.map((age) => ({ age })),
    ],
  });
  const result = z.object({ offers: z.array(z.unknown()) }).safeParse(data);
  if (!result.success)
    throw new ServiceUnavailableException('The airline did not return an offer list.');
  const options = [];
  let missingRate = false;
  for (const raw of result.data.offers) {
    const parsed = offer.safeParse(raw);
    if (!parsed.success) continue;
    const o = parsed.data;
    if (
      o.live_mode !== (mode() === 'live') ||
      Date.parse(o.expires_at) < Date.now() + 60000 ||
      o.slices.length !== slices.length ||
      o.passengers.length !== t.adults + ages.length
    )
      continue;
    const fx = rate(o.total_currency);
    if (!fx) {
      missingRate = true;
      continue;
    }
    const total = Math.ceil(Number(o.total_amount) * fx);
    if (!Number.isSafeInteger(total) || total < 1 || total > 100000000) continue;
    const flights = o.slices.map((s) => slice(s, options.length));
    if (
      flights.some(
        (f, i) =>
          f.from !== slices[i]!.origin ||
          f.to !== slices[i]!.destination ||
          f.date !== slices[i]!.departure_date ||
          !f.minutes ||
          !Number.isFinite(f.start),
      )
    )
      continue;
    const tax = Math.min(total, Math.round(Number(o.tax_amount ?? 0) * fx));
    if (!Number.isFinite(tax) || tax < 0) continue;
    Object.assign(flights[0]!, { total, tax, base: total - tax });
    options.push({
      flights,
      offerId: o.id,
      offerDigest: digest(o),
      offerExpires: o.expires_at,
      total,
    });
  }
  if (!options.length && missingRate)
    throw new ServiceUnavailableException('No current INR conversion rate for these fares.');
  return options
    .sort((a, b) => a.total - b.total)
    .slice(0, 50)
    .map((o, id) => ({ ...o, flights: o.flights.map((f) => ({ ...f, id })) }));
}
export type Option = Awaited<ReturnType<typeof searchAir>>[number];
export async function reprice(b: {
  inventory: string;
  offerId: string | null;
  offerDigest: string | null;
  offerExpires: Date | string | null;
  total: number;
}) {
  checkMode(b.inventory);
  if (!b.offerId || !b.offerExpires || +new Date(b.offerExpires) <= Date.now()) throw expired();
  const result = offer.safeParse(await request('offers/' + encodeURIComponent(b.offerId)));
  if (!result.success) throw expired();
  const o = result.data;
  if (
    o.live_mode !== (b.inventory === 'live') ||
    digest(o) !== b.offerDigest ||
    Math.ceil(Number(o.total_amount) * rate(o.total_currency)) !== b.total ||
    Date.parse(o.expires_at) <= Date.now()
  )
    throw expired();
  return o;
}
export async function issue(b: Booking, email: string, o: Offer) {
  const people = person.array().parse(b.passengers);
  const { adults, children, infants } = (b.itinerary as unknown as { trip: Trip }).trip;
  const passengers = people.map((p, i) => ({
    id: o.passengers[i]!.id,
    given_name: p.name,
    family_name: p.family,
    born_on: p.dob,
    title: p.title,
    gender: ['mr', 'mstr'].includes(p.title) ? 'm' : 'f',
    email,
    phone_number: p.phone,
    ...(i < infants ? { infant_passenger_id: o.passengers[adults + children + i]!.id } : {}),
  }));
  return readOrder(
    await request('orders', {
      type: 'instant',
      selected_offers: [o.id],
      payments: [{ type: 'balance', amount: o.total_amount, currency: o.total_currency }],
      passengers,
      metadata: { aerovia: b.reference },
    }),
    b,
  );
}
const order = z.object({
  id: z.string().regex(/^ord_[\w-]+$/),
  booking_reference: z.string().min(1),
  live_mode: z.boolean(),
  metadata: z.object({ aerovia: z.string() }),
  payment_status: z.object({ awaiting_payment: z.literal(false) }),
  documents: z.array(z.object({ type: z.string(), unique_identifier: z.string() })).nullish(),
  cancelled_at: z.null().optional(),
});
function readOrder(data: unknown, b: Booking) {
  const result = order.safeParse(data);
  if (
    !result.success ||
    result.data.live_mode !== (b.inventory === 'live') ||
    result.data.metadata.aerovia !== b.reference
  )
    throw new ConflictException('Airline confirmation requires review.');
  const o = result.data;
  return {
    supplierOrder: o.id,
    pnr: o.booking_reference,
    tickets: (o.documents ?? [])
      .filter((d) => d.type === 'electronic_ticket')
      .map((d) => d.unique_identifier),
  };
}
export async function recover(b: Booking) {
  checkMode(b.inventory);
  if (b.supplierOrder)
    return readOrder(await request('orders/' + encodeURIComponent(b.supplierOrder)), b);
  const orders = z
    .array(z.unknown())
    .parse(await request('orders?offer_id=' + encodeURIComponent(b.offerId!)));
  const matches = orders.filter((o) => order.safeParse(o).data?.metadata.aerovia === b.reference);
  if (matches.length !== 1)
    throw new ConflictException('No unique confirmed order. Contact support before retrying.');
  return readOrder(matches[0], b);
}
