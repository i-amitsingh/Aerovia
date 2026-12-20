import { checkMode, issue, mode, recover, reprice } from './duffel';
import { RedisService } from '../../infrastructure/redis/redis.service';
import { Metrics } from '../../common/metrics';
import { Roles, RolesGuard } from '../auth/roles.guard';
import {
  Controller,
  Get,
  Post,
  Req,
  UseGuards,
  Res,
  Param,
  Body,
  ConflictException,
  NotFoundException,
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import type { Response } from 'express';
import type { Booking } from '@prisma/client';
import { JwtAuthGuard } from '../auth/jwt.strategy';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { confirmation, documentPdf, itinerary } from './documents';
type Account = { user: { id: string; email: string } };
type Entity = {
  id: string;
  order_id: string;
  payment_id: string;
  amount: number;
  amount_refunded?: number;
  status: string;
  currency: string;
  items: Entity[];
};
function keys() {
  const id = process.env.RAZORPAY_KEY_ID,
    secret = process.env.RAZORPAY_KEY_SECRET;
  if (!id && !secret && process.env.NODE_ENV !== 'production') return null;
  if (
    !id?.startsWith(mode() === 'live' ? 'rzp_live_' : 'rzp_test_') ||
    !secret ||
    (mode() === 'live' &&
      (process.env.NODE_ENV !== 'production' || process.env.ENABLE_LIVE_BOOKINGS !== 'yes'))
  )
    throw new ServiceUnavailableException('Configure matching Razorpay credentials.');
  return { id, secret };
}
async function gateway(path: string, body?: object) {
  const k = keys();
  if (!k) throw new ServiceUnavailableException('Original Razorpay keys required.');
  const response = await fetch('https://api.razorpay.com/v1/' + path, {
    method: body ? 'POST' : 'GET',
    signal: AbortSignal.timeout(10000),
    headers: {
      Authorization: 'Basic ' + Buffer.from(k.id + ':' + k.secret).toString('base64'),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  }).catch(() => null);
  if (!response?.ok)
    throw new ServiceUnavailableException('Razorpay unavailable. Check status before retrying.');
  return (await response.json()) as Entity;
}
const local = (b: Booking) => b.gatewayOrder?.startsWith('demo_');
function beforeDeparture(b: Booking) {
  const f = itinerary(b).flights[0]!;
  if (Date.parse(f.date + 'T00:00:00+05:30') + f.start * 60000 <= Date.now())
    throw new ConflictException('Departure has passed.');
}
@ApiTags('Payments')
@ApiCookieAuth('access_token')
@UseGuards(JwtAuthGuard)
@Controller('bookings/:ref')
export class PaymentsController {
  constructor(
    private db: PrismaService,
    private redis: RedisService,
    private metrics: Metrics,
  ) {}
  // Recover captures after a closed checkout tab and follow asynchronous refunds.
  private timer?: NodeJS.Timeout;

  private running = false;
  onModuleInit() {
    if (process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void this.poll(), 60000);
    this.timer.unref();
  }
  onModuleDestroy() {
    clearInterval(this.timer);
  }
  async poll() {
    if (this.running) return;
    this.running = true;
    try {
      // A shared, expiring lease elects one worker per sweep. An old owner cannot
      // renew another worker's lease or move its cursor after a long pause.
      const client = this.redis.client;
      const lease = 'aerovia:poll:lease',
        cursorKey = 'aerovia:poll:cursor',
        owner = randomUUID();
      if (!(await client.set(lease, owner, 'EX', 55, 'NX'))) return;
      // Never release a hold while Razorpay can still capture its order.
      await this.db.booking.updateMany({
        where: {
          status: 'PENDING',
          depositFor: { isNot: null },
          createdAt: { lt: new Date(Date.now() - 900000) },
          OR: [{ gatewayOrder: null }, { gatewayOrder: { startsWith: 'demo_' } }],
        },
        data: { status: 'CANCELLED' },
      });
      if (!process.env.RAZORPAY_KEY_ID) return;
      const batch = await this.db.booking.findMany({
        where: {
          reference: { gt: (await client.get(cursorKey)) ?? '' },
          gatewayOrder: { startsWith: 'order_' },
          status: { in: ['PENDING', 'REFUND_PENDING'] },
        },
        include: { user: { select: { id: true, email: true } } },
        orderBy: { reference: 'asc' },
        take: 10,
      });
      for (const b of batch) {
        if (
          !(await client.eval(
            "if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('EXPIRE',KEYS[1],55) end return 0",
            1,
            lease,
            owner,
          ))
        )
          return;
        await this.reconcile(b, { user: b.user }).catch(() => {
          this.metrics.pollFailures++;
          console.warn('Gateway check deferred');
        });
      }
      await client.eval(
        "if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('SET',KEYS[2],ARGV[2],'EX',86400) end",
        2,
        lease,
        cursorKey,
        owner,
        batch.length < 10 ? '' : batch.at(-1)!.reference,
      );
    } catch {
      this.metrics.pollFailures++;
      console.warn('Payment reconciliation deferred');
    } finally {
      this.running = false;
    }
  }
  private async owned(reference: string, req: Account) {
    const b = await this.db.booking.findFirst({ where: { reference, userId: req.user.id } });
    if (!b) throw new NotFoundException();
    if (
      b.status === 'PENDING' &&
      reference.startsWith('CH-') &&
      (!b.gatewayOrder || local(b)) &&
      Date.now() - b.createdAt.getTime() >= 900000
    ) {
      await this.db.booking.updateMany({
        where: {
          reference,
          status: 'PENDING',
          gatewayOrder: b.gatewayOrder,
          depositFor: { isNot: null },
        },
        data: { status: 'CANCELLED' },
      });
      return this.db.booking.findUniqueOrThrow({ where: { reference } });
    }
    return b;
  }
  private async notice(b: Booking, email: string) {
    if (!b.paymentId) return b;
    let mailStatus = 'PREVIEW';
    if (process.env.SMTP_URL) {
      try {
        await confirmation(b, email, true);
        mailStatus = 'SENT';
      } catch {
        mailStatus = 'FAILED';
      }
    }
    await this.db.booking.updateMany({
      where: { reference: b.reference, status: b.status },
      data: { mailStatus },
    });
    return { ...b, mailStatus };
  }
  @Post('admin/:action')
  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  async manage(
    @Param('ref') ref: string,
    @Param('action') action: string,
    @Req() req: Account,
    @Body('reason') reason: unknown,
  ) {
    if (
      !['sync', 'cancel', 'email'].includes(action) ||
      typeof reason !== 'string' ||
      reason.trim().length < 3 ||
      reason.length > 300
    )
      throw new BadRequestException('Enter a reason for this action.');
    const b = await this.db.booking.findUnique({
      where: { reference: ref },
      include: { user: { select: { id: true, email: true } } },
    });
    if (!b) throw new NotFoundException();
    const audit = { actor: req.user.id, target: ref, action };
    await this.db.adminEvent.create({ data: { ...audit, detail: 'Requested · ' + reason.trim() } });
    try {
      const owner = { user: b.user };
      const result =
        action === 'cancel'
          ? await this.cancel(ref, owner)
          : action === 'email'
            ? await this.resend(ref, owner)
            : await this.sync(ref, owner);
      const detail =
        action === 'sync'
          ? await this.checkPayment(result)
          : result.status + ' · Email ' + result.mailStatus;
      return await this.db.adminEvent.create({ data: { ...audit, detail } });
    } catch (error) {
      await this.db.adminEvent.create({
        data: { ...audit, detail: 'Action failed. Review current status before retrying.' },
      });
      throw error;
    }
  }
  private async checkPayment(b: Booking) {
    if (!b.gatewayOrder) return 'No payment order';
    if (local(b)) {
      const valid =
        b.gatewayOrder === 'demo_' + b.reference &&
        (!b.paymentId
          ? ['CANCELLED', 'PENDING'].includes(b.status)
          : b.paymentId === 'demo_pay_' + b.reference) &&
        (b.status !== 'REFUNDED' || b.refundId === 'demo_ref_' + b.reference);
      return 'Simulator · ' + (valid ? b.status : 'ID mismatch');
    }
    if (!b.paymentId) return 'Review required · No matching capture recorded';
    const payment = await gateway('payments/' + b.paymentId);
    if (
      payment.id !== b.paymentId ||
      payment.order_id !== b.gatewayOrder ||
      payment.amount !== b.total * 100 ||
      payment.currency !== 'INR'
    )
      return 'Payment mismatch';
    if (b.status === 'REFUNDED' && b.refundId) {
      const refund = await gateway('refunds/' + b.refundId);
      return refund.id === b.refundId &&
        refund.status === 'processed' &&
        refund.payment_id === b.paymentId &&
        refund.amount === b.refundAmount * 100 &&
        payment.amount_refunded === refund.amount
        ? 'Refund matched'
        : 'Refund mismatch';
    }
    if (b.status.startsWith('REFUND')) return 'Review required · ' + b.status;
    return payment.status === 'captured' && !payment.amount_refunded
      ? 'Capture matched'
      : 'Payment mismatch';
  }
  @Post('order')
  async order(@Param('ref') ref: string, @Req() req: Account) {
    let b = await this.owned(ref, req);
    if (b.status !== 'PENDING')
      throw new ConflictException('Check My trips for the latest status.');
    if (b.inventory === 'mock') {
      if (mode() === 'live')
        throw new ConflictException('Live checkout is unavailable for simulated inventory.');
      beforeDeparture(b);
    } else await reprice(b);
    const k = keys(),
      amount = b.total * 100;
    if (!b.gatewayOrder) {
      const id = k
        ? (await gateway('orders', { amount, currency: 'INR', receipt: ref })).id
        : 'demo_' + ref;
      await this.db.booking.updateMany({
        where: { reference: ref, status: 'PENDING', gatewayOrder: null },
        data: { gatewayOrder: id },
      });
      b = await this.owned(ref, req);
    }
    if (!b.gatewayOrder || b.status !== 'PENDING' || !!local(b) === !!k)
      throw new ConflictException('Payment mode changed. Start a new booking.');
    return { key: k?.id, order_id: b.gatewayOrder, amount };
  }
  @Post('verify')
  async verify(
    @Param('ref') ref: string,
    @Req() req: Account,
    @Body() body: Record<string, string>,
  ) {
    const b = await this.owned(ref, req);
    if (b.status !== 'PENDING') return b;
    if (!b.gatewayOrder) throw new BadRequestException('Start checkout first.');
    if (b.inventory !== 'mock') checkMode(b.inventory);
    if (local(b)) {
      if (keys() || body?.result !== 'success')
        throw new BadRequestException('Demo payment declined. Try again.');
      if (b.inventory === 'mock') beforeDeparture(b);
      return this.paid(b, 'demo_pay_' + ref, req.user.email);
    }
    const k = keys(),
      id = body?.razorpay_payment_id;
    if (!k || !id || !/^pay_[a-zA-Z0-9]+$/.test(id) || body.razorpay_order_id !== b.gatewayOrder)
      throw new BadRequestException('Invalid checkout.');
    const signature = createHmac('sha256', k.secret)
      .update(b.gatewayOrder + '|' + id)
      .digest();
    const received = Buffer.from(String(body.razorpay_signature), 'hex');
    if (received.length !== signature.length || !timingSafeEqual(received, signature))
      throw new BadRequestException('Invalid signature.');
    return this.reconcile(b, req, id);
  }
  private async paid(b: Booking, paymentId: string, email: string) {
    if (b.inventory !== 'mock') {
      const claimed = await this.db.booking.updateMany({
        where: { reference: b.reference, status: 'PENDING', paymentId: null },
        data: { status: 'ISSUING', paidAt: new Date(), paymentId },
      });
      const where = { reference: b.reference };
      if (!claimed.count) return this.db.booking.findUniqueOrThrow({ where });
      // Only the winner may place a supplier order. Failures before submission
      // are safe to refund. Unknown outcomes after submission require lookup.
      let current;
      try {
        current = await reprice(b);
      } catch {
        const status = local(b) ? 'REFUNDED' : 'REFUND_PENDING';
        const failed = await this.db.booking.update({
          where,
          data: {
            status,
            refundAmount: b.total,
            refundId: local(b) ? 'demo_ref_' + b.reference : null,
          },
        });
        if (local(b)) return this.notice(failed, email);
        const refund = await gateway('payments/' + paymentId + '/refund', {
          amount: b.total * 100,
          receipt: b.reference,
        });
        return this.db.booking.update({ where, data: { refundId: refund.id } });
      }
      try {
        const result = await issue(b, email, current);
        return await this.confirmAir(b, result, email);
      } catch {
        await this.db.booking.updateMany({
          where: { ...where, status: 'ISSUING' },
          data: { status: 'REVIEW' },
        });
        return this.db.booking.findUniqueOrThrow({ where });
      }
    }
    const updated = await this.db.booking.updateMany({
      where: { reference: b.reference, status: 'PENDING' },
      data: { status: 'PAID', paymentId, paidAt: new Date(), mailStatus: 'QUEUED' },
    });
    const fresh = await this.db.booking.findUniqueOrThrow({ where: { reference: b.reference } });
    return updated.count ? this.notice(fresh, email) : fresh;
  }
  private async confirmAir(b: Booking, result: Awaited<ReturnType<typeof issue>>, email: string) {
    const updated = await this.db.booking.updateMany({
      where: { reference: b.reference, status: { in: ['ISSUING', 'REVIEW'] } },
      data: { ...result, status: 'PAID', mailStatus: 'QUEUED' },
    });
    const fresh = await this.db.booking.findUniqueOrThrow({ where: { reference: b.reference } });
    return updated.count ? this.notice(fresh, email) : fresh;
  }
  @Post('sync')
  async sync(@Param('ref') ref: string, @Req() req: Account) {
    const b = await this.owned(ref, req);
    return this.reconcile(b, req);
  }
  private async reconcile(b: Booking, req: Account, expectedId?: string) {
    const ref = b.reference;
    if (b.inventory !== 'mock') {
      checkMode(b.inventory);
      if (
        b.status === 'REVIEW' ||
        (b.status === 'ISSUING' && b.paidAt && Date.now() - b.paidAt.getTime() > 60000)
      )
        return this.confirmAir(b, await recover(b), req.user.email);
      if (b.status === 'PAID' && !b.tickets.length) {
        const result = await recover(b);
        if (result.tickets.length)
          return this.db.booking.update({ where: { reference: ref }, data: result });
      }
    } else if (mode() === 'live') return b;
    if (!b.gatewayOrder || local(b)) return b;
    if (b.status === 'PENDING') {
      const payments = await gateway('orders/' + b.gatewayOrder + '/payments');
      const match = payments.items.find(
        (p) =>
          (!expectedId || p.id === expectedId) &&
          p.order_id === b.gatewayOrder &&
          p.currency === 'INR' &&
          p.status === 'captured' &&
          p.amount === b.total * 100,
      );
      if (match) return this.paid(b, match.id, req.user.email);
    }
    if (b.status === 'REFUND_PENDING') {
      const refunds = await gateway('payments/' + b.paymentId + '/refunds');
      const refund = refunds.items.find(
        (r) =>
          (!b.refundId || r.id === b.refundId) &&
          r.payment_id === b.paymentId &&
          r.amount === b.refundAmount * 100,
      );
      if (refund && ['processed', 'failed'].includes(refund.status)) {
        const result = await this.db.booking.updateMany({
          where: { reference: ref, status: 'REFUND_PENDING' },
          data: {
            refundId: refund.id,
            status: refund.status === 'processed' ? 'REFUNDED' : 'REFUND_FAILED',
          },
        });
        const fresh = await this.owned(ref, req);
        return result.count ? this.notice(fresh, req.user.email) : fresh;
      }
    }
    return b;
  }
  @Post('cancel')
  async cancel(@Param('ref') ref: string, @Req() req: Account) {
    const b = await this.owned(ref, req);
    if (!['PENDING', 'PAID'].includes(b.status)) return b;
    if (
      ref.startsWith('CH-') &&
      (b.paymentId || (await this.db.quote.findFirst({ where: { balanceRef: ref } })))
    )
      throw new ConflictException('Charter advances are binding. Contact the operator.');
    if (b.inventory !== 'mock' && b.paymentId)
      throw new ConflictException(
        'Airline cancellations require supplier review. Contact support.',
      );
    if (b.inventory === 'mock') {
      if (mode() === 'live' && b.paymentId) throw new ConflictException('Payment mode changed.');
      beforeDeparture(b);
    }
    if (b.status === 'PENDING' && b.gatewayOrder && !local(b))
      throw new ConflictException('An open Razorpay order must be reconciled before cancellation.');
    const refundAmount = b.paymentId
      ? itinerary(b).flights.reduce((sum, f) => sum + (f.refundable ? f.total : 0), 0)
      : 0;
    const status = !refundAmount ? 'CANCELLED' : local(b) ? 'REFUNDED' : 'REFUND_PENDING';
    const changed = await this.db.booking.updateMany({
      where: { reference: ref, status: b.status, gatewayOrder: b.gatewayOrder },
      data: { status, refundAmount, refundId: status === 'REFUNDED' ? 'demo_ref_' + ref : null },
    });
    if (!changed.count) return this.owned(ref, req);
    if (status === 'REFUND_PENDING') {
      const refund = await gateway('payments/' + b.paymentId + '/refund', {
        amount: refundAmount * 100,
        receipt: ref,
      });
      await this.db.booking.updateMany({
        where: { reference: ref, status },
        data: { refundId: refund.id },
      });
      return this.sync(ref, req);
    }
    return this.notice(await this.owned(ref, req), req.user.email);
  }
  @Post('email')
  async resend(@Param('ref') ref: string, @Req() req: Account) {
    const b = await this.owned(ref, req);
    if (!b.paymentId || !['FAILED', 'QUEUED'].includes(b.mailStatus)) throw new ConflictException();
    return this.notice(b, req.user.email);
  }
  @Get('documents/:kind')
  async download(
    @Param('ref') ref: string,
    @Param('kind') kind: string,
    @Req() req: Account,
    @Res() res: Response,
  ) {
    const b = await this.owned(ref, req);
    if (
      !b.paymentId ||
      !['invoice', 'ticket', 'email'].includes(kind) ||
      ['ISSUING', 'REVIEW'].includes(b.status) ||
      (kind === 'ticket' && (b.status !== 'PAID' || (b.inventory !== 'mock' && !b.tickets.length)))
    )
      throw new NotFoundException();
    const email = kind === 'email';
    const file = email
      ? await confirmation(b, req.user.email)
      : await documentPdf(b, kind === 'invoice');
    res.attachment(ref + '-' + kind + (email ? '.eml' : '.pdf')).send(file);
  }
}
