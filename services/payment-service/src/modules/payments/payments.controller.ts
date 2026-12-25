import { Body, Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import { AuthUser, CurrentUser, InternalOr, Public, Roles } from '@yc/auth-kit';
import { ApiError, Idempotent, ok, zod } from '@yc/contracts';
import { z } from 'zod';
import { checkoutSchema, refundSchema } from './payments.dto';
import { PaymentsService } from './payments.service';

/** /api/v1/payments/* (design 5.10). Static paths come before `:id`. */
@Controller('payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Post('checkout')
  @Roles('CUSTOMER')
  @Idempotent()
  async checkout(@Body(zod(checkoutSchema)) body: z.infer<typeof checkoutSchema>, @CurrentUser() user: AuthUser) {
    return ok(await this.payments.checkoutForCustomer(body.orderId, user.id), 'Checkout started');
  }

  /** Chapa callback: public route, signature checked (design 8.2). */
  @Public()
  @Post('webhooks/chapa')
  @HttpCode(200)
  async webhook(@Req() req: any) {
    const raw = req.rawBody ? Buffer.from(req.rawBody).toString('utf8') : JSON.stringify(req.body ?? {});
    return ok(await this.payments.handleWebhook(raw, req.headers ?? {}));
  }

  /** Chapa browser redirect after checkout (old GET /payments/callback, kept public). */
  @Public()
  @Get('callback')
  @Header('Content-Type', 'text/html; charset=utf-8')
  async callback(@Query('tx_ref') txRef?: string) {
    if (!txRef) throw ApiError.badRequest('tx_ref is required', undefined, 'MISSING_TX_REF');
    let status = 'PENDING';
    try {
      status = (await this.payments.verifyByTxRef(txRef)).status;
    } catch {
      status = 'PENDING';
    }
    const text = status === 'SUCCEEDED' ? 'Payment received. You can return to the Yene-Chinet app.' : status === 'FAILED' ? 'Payment failed. Please return to the app and try again.' : 'We are confirming your payment. Please return to the app.';
    return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Yene-Chinet payment</title></head><body style="font-family:sans-serif;padding:24px"><h2>Yene-Chinet</h2><p>${text}</p><p data-status="${status}"></p></body></html>`;
  }

  /** Old GET /payments/verify?tx_ref= (kept for the apps). */
  @Get('verify')
  async verifyByTxRef(@Query('tx_ref') txRef: string, @CurrentUser() user: AuthUser) {
    if (!txRef) throw ApiError.badRequest('tx_ref is required', undefined, 'MISSING_TX_REF');
    return ok(await this.payments.verifyByTxRef(txRef, user));
  }

  /** Old feature: count of my unpaid checkouts. */
  @Get('pending-count')
  @Roles('CUSTOMER', 'ADMIN')
  async pendingCount(@CurrentUser() user: AuthUser) {
    return ok({ count: await this.payments.pendingCount(user.id) });
  }

  /** Old GET /payments/freight-request/:id. */
  @Get('by-order/:orderId')
  async byOrder(@Param('orderId', new ParseUUIDPipe()) orderId: string, @CurrentUser() user: AuthUser) {
    const p = await this.payments.byOrder(orderId);
    if (p) this.payments.assertOwnerOrAdmin(p, user);
    return ok(p);
  }

  @Get(':id')
  async get(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser() user: AuthUser) {
    return ok(this.payments.view(await this.payments.getForUser(id, user)));
  }

  @Post(':id/verify')
  @HttpCode(200)
  @Roles('CUSTOMER', 'ADMIN')
  async verify(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser() user: AuthUser) {
    return ok(await this.payments.verifyById(id, user));
  }

  /** Internal (Order, Admin): full or partial refund. */
  @Post(':id/refund')
  @InternalOr('ADMIN')
  @Idempotent()
  async refund(@Param('id', new ParseUUIDPipe()) id: string, @Body(zod(refundSchema)) body: z.infer<typeof refundSchema>, @Req() req: any) {
    const key = String(req.headers['idempotency-key']);
    const actor = req.user?.id ?? req.serviceCaller ?? 'service';
    const result = await this.payments.refund(id, {
      source: `ADMIN:${key}`,
      amountSantim: body.amountSantim ?? null,
      reason: `${body.reason} (by ${actor})`,
      driverAdjustmentSantim: body.driverAdjustmentSantim ?? null,
    });
    return ok(result, result.duplicate ? 'Refund already processed' : 'Refund completed');
  }
}
