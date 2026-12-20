import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { z } from 'zod';
import { RazorpaySignature } from '../../common/csrf';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { PaymentsController } from './payments';

const event = z.object({
  event: z.enum(['payment.captured', 'order.paid', 'refund.processed', 'refund.failed']),
  payload: z.object({
    payment: z.object({ entity: z.object({ order_id: z.string().nullish() }) }).optional(),
    order: z.object({ entity: z.object({ id: z.string() }) }).optional(),
    refund: z.object({ entity: z.object({ payment_id: z.string() }) }).optional(),
  }),
});
@Controller('webhooks')
export class WebhooksController {
  constructor(
    private db: PrismaService,
    private modules: ModuleRef,
  ) {}
  @Post('razorpay')
  @HttpCode(200)
  @RazorpaySignature()
  async receive(@Body() input: unknown) {
    const result = event.safeParse(input);
    if (!result.success) return { accepted: false };
    const { payload } = result.data;
    const gatewayOrder = payload.payment?.entity.order_id ?? payload.order?.entity.id;
    const paymentId = payload.refund?.entity.payment_id;
    if (!gatewayOrder && !paymentId) return { accepted: false };
    const b = await this.db.booking.findUnique({
      where: gatewayOrder ? { gatewayOrder } : { paymentId: paymentId! },
      select: { reference: true, status: true, user: { select: { email: true, id: true } } },
    });
    // A webhook is a prompt to query the gateway, never proof of payment.
    // The recurring poller recovers from a missed notification or process restart.
    if (b && ['PENDING', 'REFUND_PENDING'].includes(b.status)) {
      const payments = this.modules.get(PaymentsController);
      void payments
        .sync(b.reference, { user: b.user })
        .catch(() => console.warn('Payment webhook deferred to reconciliation'));
    }
    return { accepted: true };
  }
}
