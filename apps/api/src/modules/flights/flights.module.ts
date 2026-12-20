import { mode, person, reprice, searchAir, type Option } from './duffel';
import { WebhooksController } from './webhook';
import { PaymentsController } from './payments';
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Module,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiTags, ApiCookieAuth } from '@nestjs/swagger';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { AuthModule } from '../auth/auth.module';
import { JwtAuthGuard } from '../auth/jwt.strategy';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { RedisService } from '../../infrastructure/redis/redis.service';

const count = z.number().int().min(0).max(9);
const tripSchema = z.strictObject({
  ages: z.array(z.number().int().min(0).max(11)).max(8).optional(),
  mode: z.literal('flight'),
  origin: z.string().regex(/^[A-Z]{3}$/),
  destination: z.string().regex(/^[A-Z]{3}$/),
  departure: z.iso.date(),
  returning: z.iso.date().nullable(),
  adults: count.min(1),
  children: count,
  infants: count,
  cabin: z.enum(['Economy', 'Premium economy', 'Business', 'First class']),
});
const order = z.strictObject({
  searchId: z.uuid(),
  choices: z.array(z.number().int().min(0).max(49)).min(1).max(2),
  passengers: z
    .array(
      z.strictObject({
        name: z
          .string()
          .trim()
          .min(2)
          .max(100)
          .regex(/^[\p{L}][\p{L}\p{M} .'-]+$/u),
        dob: z.iso.date(),
        family: z.string().max(80).optional(),
        phone: z.string().max(16).optional(),
        title: z.string().max(10).optional(),
      }),
    )
    .min(1)
    .max(9),
});
type Trip = z.infer<typeof tripSchema>;
type Account = { user: { id: string } };
const today = () =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date());

export function mockLeg(t: Trip, date: string, from: string, to: string, international: boolean) {
  const seed = [...(from + to + date)].reduce((a, c) => a + c.charCodeAt(0), 0);
  const factor = { Economy: 1, 'Premium economy': 1.45, Business: 2.6, 'First class': 4 }[t.cabin];
  return ['IndiGo', 'Air India', 'Akasa Air', 'SpiceJet', 'IndiGo', 'Air India'].map(
    (airline, id) => {
      const via =
        id % 3 === 2
          ? (['BOM', 'DEL', 'HYD'].find((code) => code !== from && code !== to) ?? null)
          : null;
      const minutes = (international ? 360 : 95) + ((seed + id * 17) % 12) * 5 + (via ? 125 : 0);
      const start = 360 + id * 155 + (seed % 6) * 5;
      const unit = Math.round(
        ((international ? 14000 : 3200) +
          (seed % 15) * 90 +
          (id % 2) * 580 +
          id * 90 -
          (via ? 950 : 0)) *
          factor,
      );
      const base = Math.round(unit * (t.adults + t.children * 0.75 + t.infants * 0.1));
      const tax = Math.round(base * 0.12);
      return {
        id,
        airline,
        number: ['6E', 'AI', 'QP', 'SG', '6E', 'AI'][id] + ' ' + (seed + id * 23),
        date,
        from,
        to,
        start,
        minutes,
        via,
        base,
        tax,
        total: base + tax,
        refundable: id % 2 === 1,
      };
    },
  );
}
type Offers = { trip: Trip; legs: ReturnType<typeof mockLeg>[] };
@ApiTags('Commercial flights')
@Controller()
class FlightsController {
  constructor(
    private db: PrismaService,
    private cache: RedisService,
  ) {}
  @Get('flights/mode')
  inventory() {
    return { inventory: mode() };
  }
  @Post('flights/search')
  async search(@Body() input: unknown) {
    const parsed = tripSchema.safeParse(input);
    if (!parsed.success)
      throw new BadRequestException('Check your airports, dates and travellers.');
    const t = parsed.data;
    if (
      t.origin === t.destination ||
      t.departure < today() ||
      (t.returning && t.returning < t.departure) ||
      t.infants > t.adults ||
      t.adults + t.children + t.infants > 9
    )
      throw new BadRequestException('Invalid route, travel dates or passenger counts.');
    if (mode() !== 'mock') {
      const inventory = mode(),
        searchId = randomUUID();
      const options = await searchAir(t);
      await this.cache.client.set(
        'offers:' + searchId,
        JSON.stringify({ trip: t, inventory, options }),
        'EX',
        900,
      );
      return {
        inventory,
        searchId,
        legs: [
          options.map((o) => ({
            ...o.flights[0]!,
            inbound: o.flights[1],
            expires: o.offerExpires,
          })),
        ],
      };
    }
    // Only public airport metadata is shared. Recompute offers and expiry for each search.
    const key = 'aerovia:route:v1:' + [t.origin, t.destination].sort().join(':');
    const cached = await this.cache.client.get(key);
    let international = cached === 'international';
    if (cached === null) {
      const airports = await this.db.airport.findMany({
        where: { iataCode: { in: [t.origin, t.destination] } },
        select: { countryCode: true },
      });
      if (airports.length !== 2) throw new BadRequestException('Airport unavailable.');
      international = airports[0]?.countryCode !== airports[1]?.countryCode;
      await this.cache.client.set(key, international ? 'international' : 'domestic', 'EX', 300);
    }
    const legs = [mockLeg(t, t.departure, t.origin, t.destination, international)];
    if (t.returning) legs.push(mockLeg(t, t.returning, t.destination, t.origin, international));
    const now = new Date();
    const minutes = (now.getUTCHours() * 60 + now.getUTCMinutes() + 330) % 1440;
    const results = legs.map((list) => list.filter((f) => f.date !== today() || f.start > minutes));
    const searchId = randomUUID();
    await this.cache.client.set(
      'offers:' + searchId,
      JSON.stringify({ trip: t, legs: results }),
      'EX',
      900,
    );
    return { searchId, legs: results };
  }

  @Get('bookings')
  @ApiCookieAuth('access_token')
  @UseGuards(JwtAuthGuard)
  history(@Req() req: Account) {
    return this.db.booking.findMany({
      where: { userId: req.user.id, depositFor: null, balanceFor: null },
      orderBy: { createdAt: 'desc' },
    });
  }

  @Post('bookings')
  @ApiCookieAuth('access_token')
  @UseGuards(JwtAuthGuard)
  async book(@Req() req: Account, @Body() input: unknown) {
    const parsed = order.safeParse(input);
    if (!parsed.success)
      throw new BadRequestException('Enter valid passenger names and birth dates.');
    const { searchId, choices, passengers } = parsed.data;
    const userId = req.user.id;
    const where = { userId_searchId: { userId, searchId } };
    const previous = await this.db.booking.findUnique({ where });
    if (previous) return previous;
    const raw = await this.cache.client.get('offers:' + searchId);
    if (!raw) throw new ConflictException('Fare expired. Please search again.');
    const {
      trip: t,
      legs,
      inventory = 'mock',
      options,
    }: Offers & { inventory?: string; options?: Option[] } = JSON.parse(raw);
    if (inventory !== mode())
      throw new ConflictException('Search again in the current inventory mode.');
    if (options) {
      const selected = options[choices[0]!];
      if (
        !selected ||
        choices.length !== 1 ||
        passengers.length !== t.adults + t.children + t.infants
      )
        throw new BadRequestException('Invalid flight selection.');
      if (!person.array().safeParse(passengers).success)
        throw new BadRequestException(
          'Enter given and family names in Latin letters, title and international phone number.',
        );
      for (const [i, p] of passengers.entries()) {
        const age =
          Number(t.departure.slice(0, 4)) -
          Number(p.dob.slice(0, 4)) -
          Number(t.departure.slice(5) < p.dob.slice(5));
        if (p.dob > today() || (i < t.adults ? age < 12 : age !== t.ages?.[i - t.adults]))
          throw new BadRequestException('Check the age of passenger ' + (i + 1) + ' on departure.');
      }
      const { flights, offerId, offerDigest, offerExpires, total } = selected;
      const latest = await reprice({ ...selected, inventory });
      return this.db.booking.upsert({
        where,
        update: {},
        create: {
          reference: 'AV-' + randomUUID().slice(0, 13).toUpperCase(),
          searchId,
          userId,
          inventory,
          offerId,
          offerDigest,
          offerExpires: new Date(Math.min(Date.parse(offerExpires), Date.parse(latest.expires_at))),
          total,
          itinerary: { trip: t, flights },
          passengers,
        },
      });
    }
    if (legs.length !== choices.length || passengers.length !== t.adults + t.children + t.infants)
      throw new BadRequestException('Your trip details changed.');
    const flights = legs.map((list, i) => {
      const flight = list.find((f) => f.id === choices[i]);
      if (!flight) throw new BadRequestException('Select a valid flight.');
      return flight;
    });
    if (Date.parse(t.departure + 'T00:00:00+05:30') + flights[0]!.start * 60000 <= Date.now())
      throw new ConflictException('Flight departed. Search again.');
    if (
      t.returning === t.departure &&
      flights[1]!.start < flights[0]!.start + flights[0]!.minutes + 60
    )
      throw new BadRequestException('Allow one hour before returning.');
    passengers.forEach(({ dob }, i) => {
      const age =
        Number(t.departure.slice(0, 4)) -
        Number(dob.slice(0, 4)) -
        Number(t.departure.slice(5) < dob.slice(5));
      if (
        dob > today() ||
        (i < t.adults ? age < 12 : i < t.adults + t.children ? age < 2 || age >= 12 : age >= 2)
      )
        throw new BadRequestException('Check the age of passenger ' + (i + 1) + ' on departure.');
    });
    return this.db.booking.upsert({
      where,
      update: {},
      create: {
        reference: 'AV-' + randomUUID().slice(0, 8).toUpperCase(),
        searchId,
        userId,
        itinerary: { trip: t, flights },
        passengers,
        total: flights.reduce((sum, f) => sum + f.total, 0),
      },
    });
  }
}
@Module({
  imports: [AuthModule],
  controllers: [FlightsController, PaymentsController, WebhooksController],
})
export class FlightsModule {}
