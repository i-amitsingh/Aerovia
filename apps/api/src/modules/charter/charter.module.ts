import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Module,
  NotFoundException,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Prisma, Aircraft, Charter } from '@prisma/client';
import { AuthModule } from '../auth/auth.module';
import { JwtAuthGuard } from '../auth/jwt.strategy';
import { Roles, RolesGuard } from '../auth/roles.guard';
import { PrismaService } from '../../infrastructure/database/prisma.service';

type Actor = { user: { id: string; firstName: string; lastName: string } };
type Tx = Prisma.TransactionClient;
const when = z.iso.datetime().transform((v) => new Date(v));
const text = z.string().trim().min(1).max(80);
const price = z.number().int().min(1000).max(100000000);
function parse<T>(schema: z.ZodType<T>, value: unknown) {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new BadRequestException('Check all fields, dates and amounts.');
  return parsed.data;
}
const active = { status: { in: ['PENDING', 'PAID'] } };
async function lockPlane(tx: Tx, id: string, owner?: string) {
  await tx.$queryRaw`SELECT id FROM "Aircraft" WHERE id=${id} FOR UPDATE`;
  const plane = await tx.aircraft.findFirst({ where: { id, owner } });
  if (!plane) throw new NotFoundException();
  return plane;
}
async function lockRequest(tx: Tx, id: string, customer?: string) {
  parse(z.uuid(), id);
  await tx.$queryRaw`SELECT id FROM "Charter" WHERE id=${id}::uuid FOR UPDATE`;
  const request = await tx.charter.findFirst({ where: { id, customer } });
  if (!request) throw new NotFoundException();
  if (request.closed || request.start <= new Date())
    throw new ConflictException('This request is no longer open.');
  return request;
}
async function free(tx: Tx, planeId: string, start: Date, end: Date) {
  const overlap = { start: { lt: end }, end: { gt: start } };
  return (
    !(await tx.grounding.findFirst({ where: { planeId, ...overlap } })) &&
    !(await tx.quote.findFirst({ where: { planeId, deposit: active, request: overlap } }))
  );
}
async function eligible(tx: Tx, p: Aircraft, r: Charter) {
  return (
    p.active &&
    !!(await tx.user.findFirst({ where: { id: p.owner, suspended: false, role: 'OPERATOR' } })) &&
    p.seats >= r.guests &&
    p.owner !== r.customer &&
    (await free(tx, p.id, r.start, r.end))
  );
}
function expires(r: Charter) {
  return new Date(Math.min(+r.start, Date.now() + 86400000));
}
function bill(plane: Aircraft, r: Charter, total: number, part: string, user: Actor['user']) {
  const date = new Date(+r.start + 19800000).toISOString();
  const reverse = new Date(+r.end - 10800000 + 19800000).toISOString();
  return {
    reference: 'CH-' + randomUUID().slice(0, 12).toUpperCase(),
    userId: user.id,
    searchId: randomUUID(),
    total,
    passengers: [{ name: user.firstName + ' ' + user.lastName }],
    itinerary: {
      trip: {
        origin: r.origin,
        destination: r.destination,
        cabin: 'Charter ' + part + ' · ' + plane.model + ' · ' + r.guests + ' guests',
      },
      flights: [
        {
          from: r.origin,
          to: r.destination,
          date: date.slice(0, 10),
          start: Number(date.slice(11, 13)) * 60 + Number(date.slice(14, 16)),
          minutes: 180,
          number: plane.model,
          airline: plane.operator,
          total: r.returning ? Math.ceil(total / 2) : total,
          tax: 0,
          refundable: false,
          via: null,
        },
        ...(r.returning
          ? [
              {
                from: r.destination,
                to: r.origin,
                date: reverse.slice(0, 10),
                start: Number(reverse.slice(11, 13)) * 60 + Number(reverse.slice(14, 16)),
                minutes: 180,
                number: plane.model,
                airline: plane.operator,
                total: Math.floor(total / 2),
                tax: 0,
                refundable: false,
                via: null,
              },
            ]
          : []),
      ],
    },
  };
}
@ApiTags('Charters')
@Controller('charter')
class CharterController {
  constructor(private db: PrismaService) {}
  @Get('aircraft')
  async fleet() {
    const planes = await this.db.aircraft.findMany({
      where: { active: true, manager: { suspended: false, role: 'OPERATOR' } },
      omit: { owner: true },
      include: {
        blocks: { select: { start: true, end: true } },
        quotes: {
          where: { deposit: active },
          select: { request: { select: { start: true, end: true } } },
        },
      },
      orderBy: { rate: 'asc' },
    });
    return planes.map(({ blocks, quotes, ...p }) => ({
      ...p,
      busy: [...blocks, ...quotes.map((q) => q.request)],
    }));
  }
  @UseGuards(JwtAuthGuard)
  @Get('requests')
  mine(@Req() a: Actor) {
    return this.db.charter.findMany({
      where: { customer: a.user.id },
      orderBy: { createdAt: 'desc' },
      include: {
        quotes: {
          orderBy: { price: 'asc' },
          include: { plane: { omit: { owner: true } }, deposit: true, balance: true },
        },
      },
    });
  }
  @UseGuards(JwtAuthGuard)
  @Post('requests')
  async request(@Req() a: Actor, @Body() input: unknown) {
    const data = parse(
      z.strictObject({
        origin: text,
        destination: text,
        start: when,
        end: when,
        returning: z.boolean(),
        guests: z.number().int().min(1).max(19),
        notes: z.string().max(500),
        preferred: text.nullable(),
        instant: z.boolean(),
      }),
      input,
    );
    const { instant, ...fields } = data;
    if (
      data.start <= new Date() ||
      +data.end - +data.start < 10800000 ||
      (!data.returning && +data.end - +data.start !== 10800000) ||
      (data.returning && +data.end - +data.start < 25200000) ||
      (await this.db.airport.count({
        where: { iataCode: { in: [data.origin, data.destination] } },
      })) !== 2
    )
      throw new BadRequestException(
        'Choose different airports and future times. Allow four hours before returning.',
      );
    return this.db.$transaction(async (tx) => {
      const r = await tx.charter.create({ data: { ...fields, customer: a.user.id } });
      // Filter the whole fleet in one query. Reservation still checks under a row lock.
      const overlap = { start: { lt: r.end }, end: { gt: r.start } };
      const planes = await tx.aircraft.findMany({
        where: {
          active: true,
          owner: { not: r.customer },
          manager: { suspended: false, role: 'OPERATOR' },
          seats: { gte: r.guests },
          blocks: { none: overlap },
          quotes: { none: { deposit: active, request: overlap } },
        },
        select: { id: true, rate: true },
      });
      if (!planes.some((p) => !data.preferred || p.id === data.preferred))
        throw new ConflictException('No matching aircraft available for this time.');
      const demo = planes.filter((p) => p.id.startsWith('demo-'));
      if (instant && demo.length)
        await tx.quote.createMany({
          data: demo.map((p) => ({
            requestId: r.id,
            planeId: p.id,
            price: p.rate * (r.returning ? 6 : 3),
            terms: 'Demo quote · crew, handling and catering included',
            expires: expires(r),
          })),
        });
      return r;
    });
  }
  @UseGuards(JwtAuthGuard)
  @Post('requests/:id/close')
  close(@Req() a: Actor, @Param('id') id: string) {
    return this.db.$transaction(async (tx) => {
      await lockRequest(tx, id, a.user.id);
      return tx.charter.update({ where: { id }, data: { closed: true } });
    });
  }
  @UseGuards(JwtAuthGuard)
  @Post('quotes/:id/reserve')
  reserve(@Req() a: Actor, @Param('id') id: string) {
    return this.db.$transaction(async (tx) => {
      const q = await tx.quote.findUnique({ where: { id } });
      if (!q) throw new NotFoundException();
      const r = await lockRequest(tx, q.requestId, a.user.id);
      const p = await lockPlane(tx, q.planeId);
      const latest = await tx.quote.findUnique({ where: { id } });
      if (!latest) throw new ConflictException('Quote revised. Refresh to compare.');
      if (latest.expires <= new Date() || !(await eligible(tx, p, r)))
        throw new ConflictException('Quote expired or aircraft unavailable.');
      await tx.charter.update({ where: { id: r.id }, data: { closed: true } });
      return tx.quote.update({
        where: { id },
        data: { deposit: { create: bill(p, r, Math.ceil(latest.price / 4), 'advance', a.user) } },
      });
    });
  }
  @UseGuards(JwtAuthGuard)
  @Post('quotes/:id/balance')
  balance(@Req() a: Actor, @Param('id') id: string) {
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Quote" WHERE id=${id} FOR UPDATE`;
      const q = await tx.quote.findFirst({
        where: { id, request: { customer: a.user.id } },
        include: { deposit: true, plane: true, request: true },
      });
      if (!q || q.deposit?.status !== 'PAID' || q.request.start <= new Date())
        throw new ConflictException('A confirmed advance is required.');
      if (q.balanceRef) return { id };
      return tx.quote.update({
        where: { id },
        data: {
          balance: {
            create: bill(q.plane, q.request, q.price - q.deposit.total, 'balance', a.user),
          },
        },
      });
    });
  }
}
@ApiTags('Charter operators')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('OPERATOR')
@Controller('operator')
class OperatorController {
  constructor(private db: PrismaService) {}
  @Get()
  async dashboard(@Req() a: Actor) {
    const owner = a.user.id;
    const fleet = await this.db.aircraft.findMany({
      where: { owner, active: true },
      include: { blocks: true },
    });
    const status = { select: { reference: true, status: true, total: true } };
    const requests = await this.db.charter.findMany({
      where: {
        OR: [
          { closed: false, start: { gt: new Date() }, customer: { not: owner } },
          { quotes: { some: { plane: { owner }, depositRef: { not: null } } } },
        ],
      },
      omit: { customer: true },
      include: {
        quotes: {
          where: { plane: { owner } },
          include: { plane: true, deposit: status, balance: status },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    return { fleet, requests };
  }
  @Post('aircraft')
  async add(@Req() a: Actor, @Body() input: unknown) {
    const data = parse(
      z.strictObject({
        operator: text,
        model: text,
        category: text,
        seats: z.number().int().min(1).max(19),
        base: text,
        range: z.number().int().positive().max(30000),
        rate: price,
        amenities: text,
      }),
      input,
    );
    if (!(await this.db.airport.findUnique({ where: { iataCode: data.base } })))
      throw new BadRequestException('Unknown base airport.');
    const owner = await this.db.user.findUniqueOrThrow({
      where: { id: a.user.id },
      select: { company: true },
    });
    return this.db.aircraft.create({
      data: { ...data, operator: owner.company ?? data.operator, owner: a.user.id },
    });
  }
  @Post('aircraft/:id/remove')
  removeAircraft(@Req() a: Actor, @Param('id') id: string) {
    return this.db.$transaction(async (tx) => {
      await lockPlane(tx, id, a.user.id);
      const reservation = await tx.quote.findFirst({
        where: { planeId: id, deposit: active, request: { end: { gt: new Date() } } },
      });
      if (reservation)
        throw new ConflictException(
          'This aircraft has an active reservation. Complete or cancel it before deleting.',
        );
      await tx.aircraft.update({ where: { id }, data: { active: false } });
      return { removed: true };
    });
  }
  @Post('aircraft/:id/blocks')
  block(@Req() a: Actor, @Param('id') id: string, @Body() input: unknown) {
    const { start, end } = parse(z.strictObject({ start: when, end: when }), input);
    return this.db.$transaction(async (tx) => {
      await lockPlane(tx, id, a.user.id);
      if (start >= end || end <= new Date() || !(await free(tx, id, start, end)))
        throw new ConflictException('Invalid period or overlapping reservation.');
      return tx.grounding.create({ data: { planeId: id, start, end } });
    });
  }
  @Post('blocks/:id/remove')
  remove(@Req() a: Actor, @Param('id') id: string) {
    return this.db.grounding.deleteMany({ where: { id, plane: { owner: a.user.id } } });
  }
  @Post('quotes')
  quote(@Req() a: Actor, @Body() input: unknown) {
    const data = parse(
      z.strictObject({
        planeId: text,
        requestId: z.uuid(),
        price,
        terms: z.string().trim().min(1).max(500),
      }),
      input,
    );
    return this.db.$transaction(async (tx) => {
      const r = await lockRequest(tx, data.requestId);
      const p = await lockPlane(tx, data.planeId, a.user.id);
      if (!(await eligible(tx, p, r)))
        throw new ConflictException('Aircraft unavailable or too small.');
      await tx.quote.deleteMany({ where: { requestId: r.id, planeId: p.id, depositRef: null } });
      return tx.quote.create({ data: { ...data, expires: expires(r) } });
    });
  }
}
@Module({ imports: [AuthModule], controllers: [CharterController, OperatorController] })
export class CharterModule {}
