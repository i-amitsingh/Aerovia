import { z } from 'zod';

export const airports = [
  { code: 'BLR', city: 'Bengaluru', name: 'Kempegowda International', alias: 'Bangalore' },
  { code: 'DEL', city: 'New Delhi', name: 'Indira Gandhi International' },
  {
    code: 'BOM',
    city: 'Mumbai',
    name: 'Chhatrapati Shivaji Maharaj International',
    alias: 'Bombay',
  },
  { code: 'GOI', city: 'Goa', name: 'Dabolim Airport' },
  { code: 'GOX', city: 'Goa', name: 'Manohar International', alias: 'Mopa' },
  { code: 'JAI', city: 'Jaipur', name: 'Jaipur International' },
  { code: 'HYD', city: 'Hyderabad', name: 'Rajiv Gandhi International' },
  { code: 'MAA', city: 'Chennai', name: 'Chennai International' },
  { code: 'CCU', city: 'Kolkata', name: 'Netaji Subhas Chandra Bose International' },
  { code: 'COK', city: 'Kochi', name: 'Cochin International' },
  { code: 'PNQ', city: 'Pune', name: 'Pune International' },
  { code: 'AMD', city: 'Ahmedabad', name: 'Sardar Vallabhbhai Patel International' },
  { code: 'DXB', country: 'UAE', city: 'Dubai', name: 'Dubai International' },
  { code: 'BKK', country: 'Thailand', city: 'Bangkok', name: 'Suvarnabhumi Airport' },
  { code: 'SIN', country: 'Singapore', city: 'Singapore', name: 'Changi Airport' },
  { code: 'LHR', country: 'UK', city: 'London', name: 'Heathrow Airport' },
  { code: 'JFK', country: 'USA', city: 'New York', name: 'John F. Kennedy International' },
];

export const destinations = [
  { code: 'GOI', country: 'India', focus: 55 },
  { code: 'JAI', country: 'India', focus: 12 },
  { code: 'DXB', country: 'United Arab Emirates', focus: 48 },
  { code: 'BKK', country: 'Thailand', focus: 10 },
];

export function airport(code: string) {
  const result = airports.find((item) => item.code === code);
  if (!result) throw new Error('Unknown airport');
  return result;
}

export function matchingAirports(query: string) {
  const value = query.trim().toLowerCase();
  return airports.filter((item) =>
    [item.city, item.name, item.code, item.alias].some((field) =>
      field?.toLowerCase().includes(value),
    ),
  );
}

export function indiaToday() {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date());
}

// Keep travel dates as calendar dates. UTC conversion would shift midnight for some travellers.
export const localDate = (day: string) => new Date(day + 'T12:00:00');

export function dayString(date: Date) {
  return new Intl.DateTimeFormat('sv-SE').format(date);
}

export function addDays(day: string, amount: number) {
  const date = localDate(day);
  date.setDate(date.getDate() + amount);
  return dayString(date);
}

export function displayDate(day: string) {
  return localDate(day).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export const cabins = ['Economy', 'Premium economy', 'Business', 'First class'] as const;

const airportCode = z.string().refine((code) => airports.some((item) => item.code === code));
const tripSchema = z
  .object({
    mode: z.enum(['flight', 'charter']),
    origin: airportCode,
    destination: airportCode,
    departure: z.iso.date(),
    returning: z.iso.date().nullable(),
    adults: z.number().int().min(1).max(19),
    children: z.number().int().min(0).max(8),
    infants: z.number().int().min(0).max(9),
    cabin: z.enum(cabins),
  })
  .refine(
    (trip) =>
      trip.origin !== trip.destination &&
      (!trip.returning || trip.returning >= trip.departure) &&
      trip.infants <= trip.adults &&
      (trip.mode === 'charter'
        ? trip.children + trip.infants === 0
        : trip.adults + trip.children + trip.infants <= 9),
  );

export type Trip = z.infer<typeof tripSchema>;

export function defaultTrip(today: string): Trip {
  return {
    mode: 'flight',
    origin: 'BLR',
    destination: 'DEL',
    departure: addDays(today, 7),
    returning: null,
    adults: 1,
    children: 0,
    infants: 0,
    cabin: 'Economy',
  };
}

export function travellers(trip: Trip) {
  const count = trip.adults + trip.children + trip.infants;
  return count + (count === 1 ? ' Traveller' : ' Travellers');
}

export function selectAirport(trip: Trip, side: 'origin' | 'destination', code: string): Trip {
  const other = side === 'origin' ? 'destination' : 'origin';
  return code === trip[other]
    ? { ...trip, origin: trip.destination, destination: trip.origin }
    : { ...trip, [side]: code };
}

export function changeDeparture(trip: Trip, departure: string): Trip {
  const returning = trip.returning && trip.returning < departure ? departure : trip.returning;
  return { ...trip, departure, returning };
}

export function readTrips(json: string | null): Trip[] {
  try {
    const parsed = z
      .array(tripSchema)
      .max(20)
      .safeParse(JSON.parse(json ?? '[]'));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}
