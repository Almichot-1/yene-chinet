import { createHash, randomBytes } from 'crypto';
import { Inject, Injectable } from '@nestjs/common';
import { ApiError, CURRENCY, PaymentStatus, assertSantim, etbToSantim } from '@yc/contracts';
import { Outbox } from '@yc/kafka-kit';
import { config } from '../../config';
import { PeerClients } from '../../infra/clients';
import { PrismaService, Tx } from '../../infra/prisma.service';
import { logger } from '../../infra/messaging.module';
import { LedgerService } from '../wallet/ledger.service';
import {
  PlatformAccounts,
  deliverySplit,
  paymentCapturePosting,
  proportionalDriverAdjustment,
  refundAfterDeliveryPosting,
  refundFromClearingPosting,
} from '../wallet/ledger.rules';
import { ChapaError, ChapaGateway, verifyChapaSignature, webhookSecret } from './chapa.gateway';

export const CHAPA_GATEWAY = Symbol('CHAPA_GATEWAY');

export interface CheckoutInput {
  orderId: string;
  customerId: string;
  amountSantim: number;
  subtotalSantim: number;
  vatSantim: number;
  platformFeeSantim: number;
  currency?: string;
  customer?: { fullName?: string | null; email?: string | null; phone?: string | null } | null;
}

export interface CheckoutResult {
  paymentId: string;
  orderId: string;
  checkoutUrl: string;
  txRef: string;
  status: string;
  amountSantim: number;
  currency: string;
}

export type SettleOutcome = 'SUCCEEDED' | 'FAILED' | 'PENDING' | 'ALREADY_FINAL';

export interface RefundRequest {
  /** Default: everything not yet refunded. */
  amountSantim?: number | null;
  reason?: string | null;
  /** ORDER_CANCELLED | DISPUTE:<id> | ADMIN:<key> — one refund per (payment, source). */
  source: string;
  /** Driver give-back when the delivery was already credited. Default depends on `fullReversal`. */
  driverAdjustmentSantim?: number | null;
  /** When the delivery was credited and no adjustment is given: true = take back the full earning. */
  fullReversal?: boolean;
}

const FINAL_PAID = [PaymentStatus.SUCCEEDED, PaymentStatus.PARTIALLY_REFUNDED, PaymentStatus.REFUND_PENDING, PaymentStatus.REFUNDED];

export const newTxRef = (orderId: string): string => `yc-${orderId}-${randomBytes(3).toString('hex')}`;

@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: Outbox,
    private readonly ledger: LedgerService,
    private readonly peers: PeerClients,
    @Inject(CHAPA_GATEWAY) private readonly chapa: ChapaGateway,
  ) {}

  view(p: any) {
    return {
      id: p.id,
      orderId: p.orderId,
      customerId: p.customerId,
      provider: p.provider,
      status: p.status,
      amountSantim: p.amountSantim,
      subtotalSantim: p.subtotalSantim,
      vatSantim: p.vatSantim,
      platformFeeSantim: p.platformFeeSantim,
      refundedSantim: p.refundedSantim,
      currency: p.currency,
      txRef: p.txRef,
      disputeHold: p.disputeHold,
      failureReason: p.failureReason,
      succeededAt: p.succeededAt ? new Date(p.succeededAt).toISOString() : null,
      createdAt: new Date(p.createdAt).toISOString(),
      updatedAt: new Date(p.updatedAt).toISOString(),
    };
  }

  // ------------------------------------------------------------------ checkout

  /** Client path `POST /payments/checkout {orderId}`: the amount comes from the order snapshot, never the client. */
  async checkoutForCustomer(orderId: string, customerId: string): Promise<CheckoutResult> {
    const order = await this.peers.getOrder(orderId);
    if (!order) throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
    if (order.customerId !== customerId) throw ApiError.forbidden('You can only pay for your own orders');
    if (!['QUOTED', 'AWAITING_PAYMENT', 'DRAFT'].includes(order.status)) {
      throw ApiError.unprocessable(`Order cannot be paid in status ${order.status}`, 'INVALID_ORDER_STATE');
    }
    return this.checkout({
      orderId,
      customerId,
      amountSantim: order.quote.totalSantim,
      subtotalSantim: order.quote.subtotalSantim,
      vatSantim: order.quote.vatSantim,
      platformFeeSantim: order.quote.platformFeeSantim,
      currency: order.quote.currency ?? CURRENCY,
    });
  }

  async checkout(input: CheckoutInput): Promise<CheckoutResult> {
    for (const [k, v] of Object.entries({
      amountSantim: input.amountSantim,
      subtotalSantim: input.subtotalSantim,
      vatSantim: input.vatSantim,
      platformFeeSantim: input.platformFeeSantim,
    })) {
      assertSantim(v, k);
      if (v < 0) throw ApiError.badRequest(`${k} must not be negative`);
    }
    if (input.amountSantim <= 0) throw ApiError.badRequest('amountSantim must be greater than zero');
    // Ledger split must be possible (driver subtotal + VAT cannot exceed what is charged).
    deliverySplit({ totalSantim: input.amountSantim, subtotalSantim: input.subtotalSantim, vatSantim: input.vatSantim, platformFeeSantim: input.platformFeeSantim });
    const currency = input.currency ?? CURRENCY;
    if (currency !== CURRENCY) throw ApiError.badRequest('Only ETB is supported', undefined, 'CURRENCY_NOT_SUPPORTED');

    let payment = await this.prisma.payment.findUnique({ where: { orderId: input.orderId } });
    if (payment && FINAL_PAID.includes(payment.status as any)) {
      throw ApiError.conflict('This order has already been paid', 'PAYMENT_ALREADY_SUCCEEDED', { paymentId: payment.id });
    }
    if (payment && payment.customerId !== input.customerId) throw ApiError.forbidden('Payment belongs to another customer');

    // Reuse a fresh open attempt for the same amount (old behaviour: return the pending checkout).
    if (payment && payment.status === PaymentStatus.PENDING && payment.amountSantim === input.amountSantim) {
      const last = await this.prisma.paymentAttempt.findFirst({ where: { paymentId: payment.id }, orderBy: { createdAt: 'desc' } });
      const fresh = last && last.status === 'INITIATED' && last.checkoutUrl && Date.now() - new Date(last.createdAt).getTime() < config.CHECKOUT_REUSE_MINUTES * 60_000;
      if (fresh) return this.checkoutResult(payment, last!);
    }

    const txRef = newTxRef(input.orderId);
    const attempt = await this.prisma.$transaction(async (tx) => {
      if (!payment) {
        payment = await tx.payment.create({
          data: {
            orderId: input.orderId,
            customerId: input.customerId,
            amountSantim: input.amountSantim,
            subtotalSantim: input.subtotalSantim,
            vatSantim: input.vatSantim,
            platformFeeSantim: input.platformFeeSantim,
            currency,
            status: PaymentStatus.PENDING,
          },
        });
      } else {
        // A new quote (order edited) or a retry after a failure re-opens the payment.
        payment = await tx.payment.update({
          where: { id: payment.id },
          data: {
            status: PaymentStatus.PENDING,
            amountSantim: input.amountSantim,
            subtotalSantim: input.subtotalSantim,
            vatSantim: input.vatSantim,
            platformFeeSantim: input.platformFeeSantim,
            failureReason: null,
          },
        });
        await tx.paymentAttempt.updateMany({ where: { paymentId: payment.id, status: 'INITIATED' }, data: { status: 'ABANDONED' } });
      }
      return tx.paymentAttempt.create({ data: { paymentId: payment.id, txRef, status: 'INITIATED' } });
    });

    const contact = input.customer ?? (await this.peers.getContact(input.customerId));
    const [firstName, ...rest] = (contact?.fullName ?? 'Yene Chinet').trim().split(/\s+/);
    const base = config.PUBLIC_API_BASE_URL.replace(/\/$/, '');
    if (config.NODE_ENV === 'production' && (!base.startsWith('https://') || /localhost|127\.0\.0\.1/.test(base))) {
      // Old guard: Chapa cannot reach a non-public callback.
      throw ApiError.badGateway('Payment provider is currently unavailable. Please try again later.', 'PAYMENT_PROVIDER_UNAVAILABLE');
    }
    try {
      const init = await this.chapa.initialize({
        amountSantim: payment!.amountSantim,
        currency,
        txRef,
        returnUrl: `${base}/api/v1/payments/callback?tx_ref=${encodeURIComponent(txRef)}`,
        callbackUrl: `${base}/api/v1/payments/webhooks/chapa`,
        firstName: firstName || 'Yene',
        lastName: rest.join(' ') || 'Chinet',
        // Old fallback: Chapa needs an email; customers often have none.
        email: contact?.email || `customer_${input.customerId.replace(/-/g, '').slice(0, 20)}@yenechinet.app`,
        phone: contact?.phone ?? null,
      });
      const updated = await this.prisma.$transaction(async (tx) => {
        const a = await tx.paymentAttempt.update({
          where: { id: attempt.id },
          data: { checkoutUrl: init.checkoutUrl, providerResponse: init.raw as any },
        });
        await this.outbox.add(
          tx,
          'payment.initiated',
          { paymentId: payment!.id, orderId: input.orderId, amountSantim: payment!.amountSantim, txRef },
          { aggregateId: payment!.id, aggregateType: 'payment' },
        );
        return a;
      });
      return this.checkoutResult(payment!, updated);
    } catch (err) {
      await this.prisma.paymentAttempt.update({ where: { id: attempt.id }, data: { status: 'FAILED', providerResponse: { error: (err as Error).message } as any } });
      if (err instanceof ApiError) throw err;
      logger.error({ err: (err as Error).message, orderId: input.orderId }, 'Chapa initialization failed');
      throw ApiError.badGateway('Payment provider is currently unavailable. Please try again later.', 'PAYMENT_PROVIDER_UNAVAILABLE');
    }
  }

  private checkoutResult(payment: any, attempt: any): CheckoutResult {
    return {
      paymentId: payment.id,
      orderId: payment.orderId,
      checkoutUrl: attempt.checkoutUrl,
      txRef: attempt.txRef,
      status: payment.status,
      amountSantim: payment.amountSantim,
      currency: payment.currency,
    };
  }

  // ------------------------------------------------------------------ verify + settle

  async getForUser(paymentId: string, user: { id: string; role: string }) {
    const p = await this.prisma.payment.findUnique({ where: { id: paymentId } });
    if (!p) throw ApiError.notFound('Payment not found', 'PAYMENT_NOT_FOUND');
    this.assertOwnerOrAdmin(p, user);
    return p;
  }

  assertOwnerOrAdmin(p: { customerId: string }, user: { id: string; role: string }) {
    if (p.customerId !== user.id && user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN') {
      throw ApiError.forbidden('Access denied');
    }
  }

  async verifyById(paymentId: string, user: { id: string; role: string }) {
    const p = await this.getForUser(paymentId, user);
    if (p.status !== PaymentStatus.PENDING) return { status: p.status, payment: this.view(p) };
    const attempt = await this.prisma.paymentAttempt.findFirst({ where: { paymentId: p.id }, orderBy: { createdAt: 'desc' } });
    if (!attempt) throw ApiError.unprocessable('No checkout was started for this payment', 'NO_ATTEMPT');
    await this.settle(attempt.txRef, 'verify');
    const fresh = await this.prisma.payment.findUnique({ where: { id: p.id } });
    return { status: fresh!.status, payment: this.view(fresh) };
  }

  /** Old GET /payments/verify?tx_ref= */
  async verifyByTxRef(txRef: string, user?: { id: string; role: string }) {
    const attempt = await this.prisma.paymentAttempt.findUnique({ where: { txRef } });
    if (!attempt) throw ApiError.notFound('Payment not found', 'PAYMENT_NOT_FOUND');
    const p = await this.prisma.payment.findUnique({ where: { id: attempt.paymentId } });
    if (user) this.assertOwnerOrAdmin(p!, user);
    if (p!.status === PaymentStatus.PENDING) await this.settle(txRef, user ? 'verify' : 'redirect');
    const fresh = await this.prisma.payment.findUnique({ where: { id: p!.id } });
    return { status: fresh!.status, payment: this.view(fresh) };
  }

  /**
   * Shared by redirect, verify and webhook (they may arrive in any order).
   * A payment is SUCCEEDED only after Chapa verify confirms it AND the amount
   * and currency equal the stored snapshot (design 5.10, 9.3).
   */
  async settle(txRef: string, source: 'webhook' | 'redirect' | 'verify' | 'reconcile'): Promise<SettleOutcome> {
    const attempt = await this.prisma.paymentAttempt.findUnique({ where: { txRef } });
    if (!attempt) throw ApiError.notFound('Payment not found', 'PAYMENT_NOT_FOUND');
    const payment = await this.prisma.payment.findUnique({ where: { id: attempt.paymentId } });
    if (!payment) throw ApiError.notFound('Payment not found', 'PAYMENT_NOT_FOUND');
    if (FINAL_PAID.includes(payment.status as any)) return 'ALREADY_FINAL';

    let result;
    try {
      result = await this.chapa.verify(txRef);
    } catch (err) {
      logger.warn({ txRef, err: (err as Error).message, source }, 'Chapa verify unavailable — payment stays PENDING');
      if (source === 'verify') throw ApiError.badGateway('Could not confirm the payment right now. Please retry.', 'PAYMENT_PROVIDER_UNAVAILABLE');
      return 'PENDING';
    }
    if (!result) return this.markFailed(attempt.id, 'TRANSACTION_NOT_FOUND', { status: 'not_found' });
    if (result.status === 'success') {
      let paidSantim: number;
      try {
        paidSantim = etbToSantim(result.amount as any);
      } catch {
        paidSantim = -1;
      }
      const currencyOk = String(result.currency ?? '').toUpperCase() === payment.currency;
      if (paidSantim !== payment.amountSantim || !currencyOk) {
        logger.error({ txRef, expected: payment.amountSantim, paidSantim, currency: result.currency }, 'Chapa amount/currency mismatch — rejected');
        return this.markFailed(attempt.id, 'AMOUNT_MISMATCH', result.raw);
      }
      return this.markSucceeded(attempt.id, result.raw);
    }
    if (result.status === 'failed' || result.status === 'cancelled') return this.markFailed(attempt.id, 'PROVIDER_FAILED', result.raw);
    return 'PENDING';
  }

  /** One DB transaction: payment SUCCEEDED, attempt SUCCEEDED, capture posting, outbox event. */
  async markSucceeded(attemptId: string, providerResponse: Record<string, unknown>): Promise<SettleOutcome> {
    const outcome = await this.prisma.$transaction(async (tx) => {
      const attempt = await tx.paymentAttempt.findUnique({ where: { id: attemptId } });
      const claim = await tx.payment.updateMany({
        where: { id: attempt!.paymentId, status: { in: [PaymentStatus.PENDING, PaymentStatus.FAILED] } },
        data: { status: PaymentStatus.SUCCEEDED, txRef: attempt!.txRef, succeededAt: new Date(), failureReason: null },
      });
      if (claim.count === 0) return { outcome: 'ALREADY_FINAL' as const, payment: null };
      await tx.paymentAttempt.update({
        where: { id: attemptId },
        data: { status: 'SUCCEEDED', verifiedAt: new Date(), providerResponse: providerResponse as any },
      });
      const payment = await tx.payment.findUnique({ where: { id: attempt!.paymentId } });
      await this.ledger.post(tx, {
        kind: 'PAYMENT_CAPTURE',
        reference: `capture:${payment!.id}`,
        lines: paymentCapturePosting(payment!.amountSantim),
        orderId: payment!.orderId,
        paymentId: payment!.id,
        description: `Chapa payment ${attempt!.txRef}`,
      });
      await this.outbox.add(
        tx,
        'payment.succeeded',
        {
          paymentId: payment!.id,
          orderId: payment!.orderId,
          amountSantim: payment!.amountSantim,
          txRef: attempt!.txRef,
          currency: payment!.currency,
          customerId: payment!.customerId,
        },
        { aggregateId: payment!.orderId, aggregateType: 'payment' },
      );
      return { outcome: 'SUCCEEDED' as const, payment };
    });
    // Old auto-refund rule: money that settles after the order was cancelled goes straight back.
    if (outcome.payment?.orderCancelledAt) {
      await this.refund(outcome.payment.id, { source: 'ORDER_CANCELLED', reason: 'Order was cancelled before payment settled' }).catch((err) =>
        logger.error({ err: (err as Error).message, paymentId: outcome.payment!.id }, 'Auto-refund after late success failed; reconciliation will retry'),
      );
    }
    return outcome.outcome;
  }

  async markFailed(attemptId: string, reason: string, providerResponse: Record<string, unknown>): Promise<SettleOutcome> {
    return this.prisma.$transaction(async (tx) => {
      const attempt = await tx.paymentAttempt.findUnique({ where: { id: attemptId } });
      await tx.paymentAttempt.update({ where: { id: attemptId }, data: { status: 'FAILED', verifiedAt: new Date(), providerResponse: providerResponse as any } });
      const claim = await tx.payment.updateMany({
        where: { id: attempt!.paymentId, status: PaymentStatus.PENDING },
        data: { status: PaymentStatus.FAILED, failureReason: reason },
      });
      if (claim.count === 0) return 'ALREADY_FINAL' as const;
      const payment = await tx.payment.findUnique({ where: { id: attempt!.paymentId } });
      await this.outbox.add(
        tx,
        'payment.failed',
        { paymentId: payment!.id, orderId: payment!.orderId, reason },
        { aggregateId: payment!.orderId, aggregateType: 'payment' },
      );
      return 'FAILED' as const;
    });
  }

  // ------------------------------------------------------------------ webhook

  /**
   * Chapa callback: the raw body is stored first, then the signature is
   * checked, repeats are ignored, and the payment is re-verified with Chapa.
   */
  async handleWebhook(rawBody: string, headers: Record<string, unknown>): Promise<{ outcome: string }> {
    const signatureOk = verifyChapaSignature(rawBody, headers, webhookSecret());
    // Only correctly signed deliveries are de-duplicated by body hash; a forged copy of
    // the same body must never block the genuine callback. Rejected ones get a unique key.
    const bodyHash = createHash('sha256').update(rawBody || '').digest('hex');
    const eventKey = signatureOk ? bodyHash : `rejected:${bodyHash}:${randomBytes(8).toString('hex')}`;
    let parsed: any = null;
    try {
      parsed = rawBody ? JSON.parse(rawBody) : null;
    } catch {
      parsed = null;
    }
    const txRef: string | null = parsed?.tx_ref ?? parsed?.trx_ref ?? parsed?.data?.tx_ref ?? null;

    const existing = await this.prisma.webhookEvent.findUnique({ where: { eventKey } });
    if (existing) return { outcome: 'DUPLICATE' };
    let event;
    try {
      event = await this.prisma.webhookEvent.create({
        data: {
          eventKey,
          txRef,
          status: parsed?.status ? String(parsed.status) : null,
          signatureOk,
          rawBody: rawBody ?? '',
          headers: { 'x-chapa-signature': headers['x-chapa-signature'] ?? null, 'chapa-signature': headers['chapa-signature'] ?? null } as any,
        },
      });
    } catch (err: any) {
      if (err?.code === 'P2002') return { outcome: 'DUPLICATE' };
      throw err;
    }

    if (!signatureOk) {
      await this.prisma.webhookEvent.update({ where: { id: event.id }, data: { outcome: 'REJECTED', error: 'invalid signature', processedAt: new Date() } });
      throw ApiError.unauthorized('Invalid webhook signature', 'INVALID_SIGNATURE');
    }
    if (!txRef) {
      await this.prisma.webhookEvent.update({ where: { id: event.id }, data: { outcome: 'REJECTED', error: 'missing tx_ref', processedAt: new Date() } });
      throw ApiError.badRequest('Missing tx_ref', undefined, 'MISSING_TX_REF');
    }
    const attempt = await this.prisma.paymentAttempt.findUnique({ where: { txRef } });
    if (!attempt) {
      await this.prisma.webhookEvent.update({ where: { id: event.id }, data: { outcome: 'IGNORED', error: 'unknown tx_ref', processedAt: new Date() } });
      return { outcome: 'IGNORED' };
    }
    try {
      const outcome = await this.settle(txRef, 'webhook');
      await this.prisma.webhookEvent.update({ where: { id: event.id }, data: { outcome: 'PROCESSED', error: outcome, processedAt: new Date() } });
      return { outcome };
    } catch (err) {
      await this.prisma.webhookEvent.update({ where: { id: event.id }, data: { outcome: 'FAILED', error: (err as Error).message.slice(0, 500) } });
      throw err;
    }
  }

  // ------------------------------------------------------------------ refunds

  /**
   * Full or partial refund, idempotent per (payment, source). The Chapa call
   * happens outside any DB transaction; the ledger posting and the
   * payment.refunded event commit together after Chapa accepts.
   */
  async refund(paymentId: string, req: RefundRequest) {
    const payment = await this.prisma.payment.findUnique({ where: { id: paymentId } });
    if (!payment) throw ApiError.notFound('Payment not found', 'PAYMENT_NOT_FOUND');

    let refund = await this.prisma.refund.findUnique({ where: { paymentId_source: { paymentId, source: req.source } } });
    if (refund?.status === 'SUCCEEDED') return { refund, payment: this.view(payment), duplicate: true };

    if (!refund) {
      if (![PaymentStatus.SUCCEEDED, PaymentStatus.PARTIALLY_REFUNDED].includes(payment.status as any)) {
        throw ApiError.unprocessable(`Payment cannot be refunded in status ${payment.status}`, 'INVALID_PAYMENT_STATE');
      }
      const remaining = payment.amountSantim - payment.refundedSantim;
      const amount = req.amountSantim ?? remaining;
      assertSantim(amount, 'amountSantim');
      if (amount <= 0) throw ApiError.badRequest('Refund amount must be greater than zero');
      if (amount > remaining) {
        throw ApiError.unprocessable('Refund exceeds the amount still refundable', 'REFUND_EXCEEDS_PAYMENT', { remainingSantim: remaining });
      }
      const driverAdjustmentSantim = await this.resolveDriverAdjustment(payment, amount, req);
      try {
        refund = await this.prisma.refund.create({
          data: {
            paymentId,
            orderId: payment.orderId,
            amountSantim: amount,
            reason: req.reason ?? null,
            source: req.source,
            reference: `yc-rf-${createHash('sha256').update(`${paymentId}:${req.source}`).digest('hex').slice(0, 24)}`,
            driverAdjustmentSantim,
            status: 'PENDING',
          },
        });
      } catch (err: any) {
        if (err?.code !== 'P2002') throw err;
        refund = await this.prisma.refund.findUnique({ where: { paymentId_source: { paymentId, source: req.source } } });
        if (refund?.status === 'SUCCEEDED') return { refund, payment: this.view(payment), duplicate: true };
      }
    }
    return this.executeRefund(refund!.id);
  }

  /** Driver give-back when the delivery was already credited (dispute after delivery). */
  private async resolveDriverAdjustment(payment: any, amount: number, req: RefundRequest): Promise<number> {
    const delivery = await this.prisma.ledgerTransaction.findUnique({ where: { reference: `delivery:${payment.orderId}` } });
    if (!delivery) return 0;
    const lines = await this.ledger.linesOf(this.prisma, delivery.id);
    const driverCredit = lines.filter((l) => l.account.startsWith('WALLET:') && l.direction === 'CREDIT').reduce((a, l) => a + l.amountSantim, 0);
    const alreadyTaken = (await this.prisma.refund.findMany({ where: { paymentId: payment.id, status: 'SUCCEEDED' } })).reduce(
      (a: number, r: { driverAdjustmentSantim: number }) => a + r.driverAdjustmentSantim,
      0,
    );
    const left = Math.max(0, driverCredit - alreadyTaken);
    let adj: number;
    if (req.driverAdjustmentSantim != null) {
      assertSantim(req.driverAdjustmentSantim, 'driverAdjustmentSantim');
      adj = req.driverAdjustmentSantim;
    } else if (req.fullReversal) {
      adj = left;
    } else {
      adj = proportionalDriverAdjustment(amount, payment.amountSantim, driverCredit);
    }
    if (adj < 0) throw ApiError.badRequest('driverAdjustmentSantim must not be negative');
    return Math.min(adj, left);
  }

  /** Claims the payment, calls Chapa, then commits. Safe to re-run (reconciliation). */
  async executeRefund(refundId: string) {
    const refund = await this.prisma.refund.findUnique({ where: { id: refundId } });
    if (!refund) throw ApiError.notFound('Refund not found');
    if (refund.status === 'SUCCEEDED') {
      const p = await this.prisma.payment.findUnique({ where: { id: refund.paymentId } });
      return { refund, payment: this.view(p), duplicate: true };
    }
    const payment = await this.prisma.payment.findUnique({ where: { id: refund.paymentId } });
    const previousStatus = payment!.status === PaymentStatus.REFUND_PENDING ? (payment!.refundedSantim > 0 ? PaymentStatus.PARTIALLY_REFUNDED : PaymentStatus.SUCCEEDED) : payment!.status;
    await this.prisma.payment.updateMany({
      where: { id: payment!.id, status: { in: [PaymentStatus.SUCCEEDED, PaymentStatus.PARTIALLY_REFUNDED] } },
      data: { status: PaymentStatus.REFUND_PENDING },
    });

    let providerResponse: Record<string, unknown>;
    try {
      const r = await this.chapa.refund(payment!.txRef ?? '', { amountSantim: refund.amountSantim, reason: refund.reason ?? undefined, reference: refund.reference });
      providerResponse = r.raw;
      if (r.status === 'not_found') logger.info({ txRef: payment!.txRef }, 'Chapa reports transaction not found — treating refund as done (old rule)');
    } catch (err) {
      await this.prisma.refund.update({
        where: { id: refund.id },
        data: { status: 'FAILED', attempts: { increment: 1 }, lastError: (err as Error).message.slice(0, 500) },
      });
      await this.prisma.payment.updateMany({ where: { id: payment!.id, status: PaymentStatus.REFUND_PENDING }, data: { status: previousStatus } });
      logger.error({ err: (err as Error).message, refundId: refund.id }, 'Chapa refund failed; reconciliation will retry');
      const status = err instanceof ChapaError ? 502 : 500;
      throw new ApiError(status, 'REFUND_PROVIDER_FAILED', 'Refund could not be completed right now. It will be retried.', { refundId: refund.id });
    }

    return this.prisma.$transaction(async (tx) => {
      const claim = await tx.refund.updateMany({
        where: { id: refund.id, status: { in: ['PENDING', 'FAILED'] } },
        data: { status: 'SUCCEEDED', completedAt: new Date(), attempts: { increment: 1 }, providerResponse: providerResponse as any, lastError: null },
      });
      const p0 = await tx.payment.findUnique({ where: { id: payment!.id } });
      if (claim.count === 0) return { refund: await tx.refund.findUnique({ where: { id: refund.id } }), payment: this.view(p0), duplicate: true };
      const refundedSantim = p0!.refundedSantim + refund.amountSantim;
      const p = await tx.payment.update({
        where: { id: payment!.id },
        data: {
          refundedSantim,
          status: refundedSantim >= p0!.amountSantim ? PaymentStatus.REFUNDED : PaymentStatus.PARTIALLY_REFUNDED,
        },
      });
      await this.postRefundLedger(tx, p, refund);
      await this.outbox.add(
        tx,
        'payment.refunded',
        { paymentId: p.id, refundId: refund.id, amountSantim: refund.amountSantim, orderId: p.orderId },
        { aggregateId: p.orderId, aggregateType: 'payment' },
      );
      return { refund: await tx.refund.findUnique({ where: { id: refund.id } }), payment: this.view(p), duplicate: false };
    });
  }

  private async postRefundLedger(tx: Tx, payment: any, refund: any): Promise<void> {
    const delivery = await tx.ledgerTransaction.findUnique({ where: { reference: `delivery:${payment.orderId}` } });
    if (!delivery) {
      await this.ledger.post(tx, {
        kind: 'REFUND',
        reference: `refund:${refund.id}`,
        lines: refundFromClearingPosting(refund.amountSantim),
        orderId: payment.orderId,
        paymentId: payment.id,
        description: refund.reason ?? `Refund (${refund.source})`,
      });
      return;
    }
    const lines = await this.ledger.linesOf(tx, delivery.id);
    const driverLine = lines.find((l) => l.account.startsWith('WALLET:') && l.direction === 'CREDIT');
    const driverUserId = driverLine ? driverLine.account.slice('WALLET:'.length) : null;
    if (!driverUserId && refund.driverAdjustmentSantim > 0) throw new Error('Delivery posting has no driver wallet line');
    await this.ledger.post(tx, {
      kind: 'REFUND',
      reference: `refund:${refund.id}`,
      lines: refundAfterDeliveryPosting(refund.amountSantim, refund.driverAdjustmentSantim, driverUserId ?? PlatformAccounts.REFUNDS),
      orderId: payment.orderId,
      paymentId: payment.id,
      description: refund.reason ?? `Refund after delivery (${refund.source})`,
    });
  }

  // ------------------------------------------------------------------ queries

  async byOrder(orderId: string) {
    const p = await this.prisma.payment.findUnique({ where: { orderId } });
    return p ? this.view(p) : null;
  }

  async pendingCount(customerId: string): Promise<number> {
    return this.prisma.payment.count({ where: { customerId, status: PaymentStatus.PENDING } });
  }

  /** Re-verifies a payment with Chapa (old admin POST /admin/payments/:id/sync). */
  async sync(paymentId: string) {
    const p = await this.prisma.payment.findUnique({ where: { id: paymentId } });
    if (!p) throw ApiError.notFound('Payment not found', 'PAYMENT_NOT_FOUND');
    if (p.status === PaymentStatus.PENDING || p.status === PaymentStatus.FAILED) {
      const attempts = await this.prisma.paymentAttempt.findMany({ where: { paymentId }, orderBy: { createdAt: 'desc' } });
      for (const a of attempts) {
        if (a.status === 'ABANDONED' && attempts.length > 1) continue;
        const outcome = await this.settle(a.txRef, 'reconcile').catch(() => 'PENDING' as const);
        if (outcome === 'SUCCEEDED') break;
      }
    }
    const fresh = await this.prisma.payment.findUnique({ where: { id: paymentId } });
    return this.view(fresh);
  }
}
