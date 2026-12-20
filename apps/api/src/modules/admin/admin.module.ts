import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Module,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { Readiness } from '../health/health.controller';
import { HealthModule } from '../health/health.module';
import { Metrics } from '../../common/metrics';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { AuthModule } from '../auth/auth.module';
import { JwtAuthGuard } from '../auth/jwt.strategy';
import { Roles, RolesGuard } from '../auth/roles.guard';
import { userFields, type PublicUser } from '../auth/auth.types';

type Request = { user: PublicUser };
function read<T>(schema: z.ZodType<T>, value: unknown) {
  const result = schema.safeParse(value);
  if (!result.success) throw new BadRequestException('Check the fields and try again.');
  return result.data;
}
const review = { verification: true, company: true, certificate: true, decision: true } as const;
const label = z.string().trim().min(2).max(80);
const filters = z.strictObject({
  q: z.string().trim().max(120).default(''),
  status: z.string().max(24).default(''),
  page: z.coerce.number().int().min(1).max(100000).default(1),
});
const paging = (page: number) => ({ skip: (page - 1) * 15, take: 15 });
const unavailable = () =>
  new ConflictException('This action is unavailable. Refresh and check the current status.');

@Controller('operator-application')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('CUSTOMER', 'OPERATOR')
class Applications {
  constructor(private db: PrismaService) {}
  @Get()
  current(@Req() req: Request) {
    return this.db.user.findUniqueOrThrow({ where: { id: req.user.id }, select: review });
  }
  @Post()
  @Roles('CUSTOMER')
  async apply(@Req() req: Request, @Body() input: unknown) {
    const data = read(z.strictObject({ company: label, certificate: label }), input);
    const changed = await this.db.user.updateMany({
      where: {
        id: req.user.id,
        role: 'CUSTOMER',
        suspended: false,
        verification: { in: ['NONE', 'REJECTED'] },
      },
      data: { ...data, verification: 'PENDING', decision: null },
    });
    if (!changed.count) throw unavailable();
    return this.current(req);
  }
}

@Controller('admin')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
class AdminController {
  constructor(
    private db: PrismaService,
    private readiness: Readiness,
    private metrics: Metrics,
  ) {}
  @Get('system')
  async system() {
    return { ...this.metrics.summary(), checks: await this.readiness.check() };
  }
  @Get('users')
  async users(@Query() query: unknown) {
    const { q, status, page } = read(filters, query);
    const match = { contains: q, mode: 'insensitive' as const };
    const where: Prisma.UserWhereInput = {
      OR: [
        { email: match },
        { firstName: match },
        { lastName: match },
        { company: match },
        { certificate: match },
      ],
    };
    if (status === 'SUSPENDED') where.suspended = true;
    else if (status === 'APPLICATIONS') where.verification = { not: 'NONE' };
    else if (['PENDING', 'APPROVED', 'REJECTED'].includes(status)) where.verification = status;
    else if (status)
      where.role = read(z.enum(['CUSTOMER', 'SUPPORT', 'ADMIN', 'OPERATOR']), status);
    const [total, rows] = await this.db.$transaction([
      this.db.user.count({ where }),
      this.db.user.findMany({
        where,
        ...paging(page),
        orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
        select: {
          ...userFields,
          ...review,
          suspended: true,
          createdAt: true,
          _count: { select: { bookings: true, fleet: true } },
        },
      }),
    ]);
    return { total, rows };
  }
  @Post('users/:id')
  change(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    read(z.uuid(), id);
    const { action, reason } = read(
      z.strictObject({
        action: z.enum([
          'approve',
          'reject',
          'support',
          'customer',
          'suspend',
          'restore',
          'revoke',
        ]),
        reason: z.string().trim().min(3).max(300),
      }),
      body,
    );
    return this.db.$transaction(async (tx) => {
      const where: Prisma.UserWhereInput = { id, role: { not: 'ADMIN' } };
      const data: Prisma.UserUpdateManyMutationInput = { updatedAt: new Date() };
      if (action === 'approve' || action === 'reject') {
        Object.assign(where, { role: 'CUSTOMER', verification: 'PENDING', suspended: false });
        data.role = action === 'approve' ? 'OPERATOR' : 'CUSTOMER';
        data.verification = action === 'approve' ? 'APPROVED' : 'REJECTED';
        data.decision = reason;
      } else if (action === 'support' || action === 'customer') {
        where.role = action === 'support' ? 'CUSTOMER' : 'SUPPORT';
        where.verification = { not: 'PENDING' };
        where.suspended = false;
        data.role = action === 'support' ? 'SUPPORT' : 'CUSTOMER';
      } else if (action !== 'revoke') {
        where.suspended = action === 'restore';
        data.suspended = action === 'suspend';
      }
      if (id === req.user.id || !(await tx.user.updateMany({ where, data })).count)
        throw unavailable();
      if (['suspend', 'revoke', 'support', 'customer', 'approve'].includes(action))
        await tx.session.updateMany({
          where: { userId: id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      return tx.adminEvent.create({
        data: { actor: req.user.id, target: id, action, detail: reason },
      });
    });
  }
  @Get('bookings')
  async bookings(@Query() query: unknown) {
    const { q, status, page, payments } = read(
      filters.extend({ payments: z.enum(['yes', 'no']).default('no') }),
      query,
    );
    const match = { contains: q, mode: 'insensitive' as const };
    const where: Prisma.BookingWhereInput = {
      OR: [
        { reference: match },
        { pnr: match },
        { supplierOrder: match },
        { user: { email: match } },
        { paymentId: match },
        { gatewayOrder: match },
        { refundId: match },
      ],
      status: status || undefined,
    };
    if (payments === 'yes')
      where.AND = [{ OR: [{ gatewayOrder: { not: null } }, { paymentId: { not: null } }] }];
    const [total, rows] = await this.db.$transaction([
      this.db.booking.count({ where }),
      this.db.booking.findMany({
        where,
        ...paging(page),
        orderBy: [{ createdAt: 'desc' }, { reference: 'asc' }],
        select: {
          reference: true,
          inventory: true,
          pnr: true,
          supplierOrder: true,
          tickets: true,
          status: true,
          createdAt: true,
          paidAt: true,
          total: true,
          itinerary: true,
          user: { select: { email: true } },
          paymentId: true,
          gatewayOrder: true,
          refundId: true,
          refundAmount: true,
          mailStatus: true,
        },
      }),
    ]);
    return { total, rows };
  }
  @Get('events')
  async events(@Query() query: unknown) {
    const { q, page } = read(filters, query);
    const match = { contains: q, mode: 'insensitive' as const };
    const where = {
      OR: [{ actor: match }, { target: match }, { action: match }, { detail: match }],
    };
    const [total, rows] = await this.db.$transaction([
      this.db.adminEvent.count({ where }),
      this.db.adminEvent.findMany({
        where,
        ...paging(page),
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      }),
    ]);
    return { total, rows };
  }
  @Get('analytics')
  async analytics(@Query('days') value?: string) {
    const days = Number(read(z.enum(['7', '30', '90']), value ?? '30'));
    const now = new Date();
    const start = new Date(
      Math.floor((+now + 19800000) / 86400000) * 86400000 - 19800000 - (days - 1) * 86400000,
    );
    const [series, pending, refunds, users, bookings] = await this.db.$transaction([
      this.db.$queryRaw<
        { day: string; kind: string; gross: number; refund: number; count: number }[]
      >`
 SELECT to_char("paidAt"+interval '330 minutes','YYYY-MM-DD') AS day,
 CASE WHEN reference LIKE 'CH-%' THEN 'Charter' ELSE 'Commercial' END AS kind,
 sum(total)::float8 AS gross, sum(CASE WHEN status='REFUNDED' THEN "refundAmount" ELSE 0 END)::float8 AS refund,count(*)::int AS count
 FROM bookings WHERE (inventory='live') = ${process.env.FLIGHT_MODE === 'live'} AND "paymentId" IS NOT NULL AND "paidAt" BETWEEN ${start} AND ${now} GROUP BY 1,2 ORDER BY 1,2`,
      this.db.user.count({ where: { verification: 'PENDING' } }),
      this.db.booking.count({ where: { status: { in: ['REFUND_PENDING', 'REFUND_FAILED'] } } }),
      this.db.user.count(),
      this.db.booking.count({ where: { createdAt: { gte: start, lte: now } } }),
    ]);
    return {
      live: process.env.FLIGHT_MODE === 'live',
      asOf: +now,
      series,
      pending,
      refunds,
      users,
      bookings,
    };
  }
}
@Module({ imports: [AuthModule, HealthModule], controllers: [AdminController, Applications] })
export class AdminModule {}
