import { createHmac } from 'crypto';
import { from, lastValueFrom } from 'rxjs';
import { IdempotencyInterceptor, prismaIdempotencyStore } from '@yc/contracts';
import { newTxRef } from '../../src/modules/payments/payments.service';
import { CUSTOMER, ORDER, QUOTE, build, events, paidOrder } from '../helpers/fixtures';

const sign = (body: string, secret = 'test-webhook-secret') => createHmac('sha256', secret).update(body).digest('hex');

describe('PaymentsService', () => {
  it('builds tx_ref as yc-{orderId}-{random}, unique per attempt', () => {
    const a = newTxRef(ORDER);
    expect(a).toMatch(new RegExp(`^yc-${ORDER}-[0-9a-f]{6}$`));
    expect(newTxRef(ORDER)).not.toBe(a);
    expect(a.length).toBeLessThanOrEqual(50);
  });

  describe('checkout', () => {
    it('creates one payment with a snapshot and publishes payment.initiated', async () => {
      const ctx = build();
      const co = await ctx.payments.checkout({ orderId: ORDER, customerId: CUSTOMER, ...QUOTE });
      expect(co.checkoutUrl).toContain(co.txRef);
      expect(co.amountSantim).toBe(120000);
      const p = ctx.prisma.tables.payment[0];
      expect(p).toMatchObject({ status: 'PENDING', amountSantim: 120000, subtotalSantim: 100000, vatSantim: 15000 });
      expect(events(ctx.prisma, 'payment.initiated')).toHaveLength(1);
    });

    it('returns the same open attempt for a repeated checkout (no second Chapa call)', async () => {
      const ctx = build();
      const a = await ctx.payments.checkout({ orderId: ORDER, customerId: CUSTOMER, ...QUOTE });
      const b = await ctx.payments.checkout({ orderId: ORDER, customerId: CUSTOMER, ...QUOTE });
      expect(b.txRef).toBe(a.txRef);
      expect(ctx.chapa.calls.init).toBe(1);
      expect(ctx.prisma.tables.payment).toHaveLength(1);
    });

    it('duplicate checkout with the same Idempotency-Key creates one payment (acceptance 2)', async () => {
      const ctx = build();
      const store = prismaIdempotencyStore(ctx.prisma.idempotencyKey);
      const reflector = { getAllAndOverride: () => ({ required: true }) } as any;
      const interceptor = new IdempotencyInterceptor(reflector, store);
      const res: any = { statusCode: 201, status(c: number) { this.statusCode = c; return this; }, setHeader: jest.fn() };
      const req = { method: 'POST', route: { path: '/payments/checkout' }, path: '/payments/checkout', headers: { 'idempotency-key': 'k-1' }, params: {}, body: { orderId: ORDER }, user: { id: CUSTOMER } };
      const context: any = { getHandler: () => null, getClass: () => null, switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }) };
      let handlerCalls = 0;
      const handler = { handle: () => { handlerCalls += 1; return from(ctx.payments.checkout({ orderId: ORDER, customerId: CUSTOMER, ...QUOTE })); } };
      const first: any = await lastValueFrom(interceptor.intercept(context, handler as any));
      await new Promise((r) => setImmediate(r));
      const second: any = await lastValueFrom(interceptor.intercept(context, handler as any));
      expect(handlerCalls).toBe(1);
      expect(second).toEqual(expect.objectContaining({ paymentId: first.paymentId, txRef: first.txRef }));
      expect(ctx.prisma.tables.payment).toHaveLength(1);
      expect(res.setHeader).toHaveBeenCalledWith('Idempotent-Replayed', 'true');
    });

    it('rejects paying an order twice', async () => {
      const ctx = build();
      await paidOrder(ctx);
      await expect(ctx.payments.checkout({ orderId: ORDER, customerId: CUSTOMER, ...QUOTE })).rejects.toMatchObject({ status: 409, code: 'PAYMENT_ALREADY_SUCCEEDED' });
    });

    it('validates amounts', async () => {
      const ctx = build();
      await expect(ctx.payments.checkout({ orderId: ORDER, customerId: CUSTOMER, ...QUOTE, amountSantim: 100.5 })).rejects.toThrow();
      await expect(ctx.payments.checkout({ orderId: ORDER, customerId: CUSTOMER, ...QUOTE, amountSantim: 0 })).rejects.toMatchObject({ status: 400 });
      await expect(ctx.payments.checkout({ orderId: ORDER, customerId: CUSTOMER, ...QUOTE, currency: 'USD' })).rejects.toMatchObject({ code: 'CURRENCY_NOT_SUPPORTED' });
    });

    it('customer checkout takes the amount from the order snapshot and checks ownership', async () => {
      const ctx = build();
      const co = await ctx.payments.checkoutForCustomer(ORDER, CUSTOMER);
      expect(co.amountSantim).toBe(115000);
      await expect(ctx.payments.checkoutForCustomer(ORDER, '99999999-9999-4999-8999-999999999999')).rejects.toMatchObject({ status: 403 });
    });

    it('marks the attempt failed and answers 502 when Chapa init fails', async () => {
      const ctx = build();
      ctx.chapa.initialize = async () => { throw new Error('down'); };
      await expect(ctx.payments.checkout({ orderId: ORDER, customerId: CUSTOMER, ...QUOTE })).rejects.toMatchObject({ status: 502 });
      expect(ctx.prisma.tables.paymentAttempt[0].status).toBe('FAILED');
    });
  });

  describe('settle (verify / redirect / webhook)', () => {
    it('marks SUCCEEDED only after verify matches amount and currency, with capture posting and event', async () => {
      const ctx = build();
      await paidOrder(ctx);
      const p = ctx.prisma.tables.payment[0];
      expect(p.status).toBe('SUCCEEDED');
      expect(ctx.prisma.tables.ledgerTransaction.map((t: any) => t.reference)).toEqual([`capture:${p.id}`]);
      expect(events(ctx.prisma, 'payment.succeeded')).toHaveLength(1);
      expect(events(ctx.prisma, 'payment.succeeded')[0].payload.payload).toMatchObject({ orderId: ORDER, amountSantim: 120000, currency: 'ETB' });
    });

    it('redirect and webhook in either order settle exactly once', async () => {
      const ctx = build();
      const co = await paidOrder(ctx);
      expect(await ctx.payments.settle(co.txRef, 'webhook')).toBe('ALREADY_FINAL');
      expect(events(ctx.prisma, 'payment.succeeded')).toHaveLength(1);
      expect(ctx.prisma.tables.ledgerEntry).toHaveLength(2);
    });

    it('rejects a real callback with the wrong amount (acceptance 3)', async () => {
      const ctx = build();
      const co = await ctx.payments.checkout({ orderId: ORDER, customerId: CUSTOMER, ...QUOTE });
      ctx.chapa.verifyResult = () => ({ status: 'success', amount: '1.00', currency: 'ETB', raw: {} });
      expect(await ctx.payments.settle(co.txRef, 'webhook')).toBe('FAILED');
      expect(ctx.prisma.tables.payment[0]).toMatchObject({ status: 'FAILED', failureReason: 'AMOUNT_MISMATCH' });
      expect(ctx.prisma.tables.ledgerEntry ?? []).toHaveLength(0);
      expect(events(ctx.prisma, 'payment.succeeded')).toHaveLength(0);
      expect(events(ctx.prisma, 'payment.failed')).toHaveLength(1);
    });

    it('rejects the wrong currency', async () => {
      const ctx = build();
      const co = await ctx.payments.checkout({ orderId: ORDER, customerId: CUSTOMER, ...QUOTE });
      ctx.chapa.verifyResult = () => ({ status: 'success', amount: '1200.00', currency: 'USD', raw: {} });
      expect(await ctx.payments.settle(co.txRef, 'verify')).toBe('FAILED');
    });

    it('keeps PENDING while Chapa says pending or is unreachable', async () => {
      const ctx = build();
      const co = await ctx.payments.checkout({ orderId: ORDER, customerId: CUSTOMER, ...QUOTE });
      ctx.chapa.verifyResult = () => ({ status: 'pending', amount: null, currency: null, raw: {} });
      expect(await ctx.payments.settle(co.txRef, 'webhook')).toBe('PENDING');
      ctx.chapa.verify = async () => { throw new Error('timeout'); };
      expect(await ctx.payments.settle(co.txRef, 'webhook')).toBe('PENDING');
      await expect(ctx.payments.settle(co.txRef, 'verify')).rejects.toMatchObject({ status: 502 });
      expect(ctx.prisma.tables.payment[0].status).toBe('PENDING');
    });

    it('fails a tx_ref Chapa does not know, then allows a new checkout attempt', async () => {
      const ctx = build();
      const co = await ctx.payments.checkout({ orderId: ORDER, customerId: CUSTOMER, ...QUOTE });
      ctx.chapa.verifyResult = () => null;
      expect(await ctx.payments.settle(co.txRef, 'verify')).toBe('FAILED');
      const retry = await ctx.payments.checkout({ orderId: ORDER, customerId: CUSTOMER, ...QUOTE });
      expect(retry.txRef).not.toBe(co.txRef);
      expect(ctx.prisma.tables.payment[0].status).toBe('PENDING');
    });

    it('verifyById / verifyByTxRef enforce ownership', async () => {
      const ctx = build();
      const co = await ctx.payments.checkout({ orderId: ORDER, customerId: CUSTOMER, ...QUOTE });
      ctx.chapa.verifyResult = () => ({ status: 'success', amount: '1200', currency: 'ETB', raw: {} });
      await expect(ctx.payments.verifyById(co.paymentId, { id: 'someone-else', role: 'CUSTOMER' })).rejects.toMatchObject({ status: 403 });
      const r = await ctx.payments.verifyByTxRef(co.txRef, { id: CUSTOMER, role: 'CUSTOMER' });
      expect(r.status).toBe('SUCCEEDED');
      expect((await ctx.payments.verifyById(co.paymentId, { id: 'admin', role: 'ADMIN' })).status).toBe('SUCCEEDED');
    });
  });

  describe('webhook', () => {
    it('rejects a forged signature and stores the raw body first (acceptance 3)', async () => {
      const ctx = build();
      const co = await ctx.payments.checkout({ orderId: ORDER, customerId: CUSTOMER, ...QUOTE });
      const body = JSON.stringify({ tx_ref: co.txRef, status: 'success' });
      await expect(ctx.payments.handleWebhook(body, { 'x-chapa-signature': sign(body, 'wrong-secret') })).rejects.toMatchObject({ status: 401, code: 'INVALID_SIGNATURE' });
      expect(ctx.prisma.tables.webhookEvent[0]).toMatchObject({ rawBody: body, signatureOk: false, outcome: 'REJECTED' });
      expect(ctx.prisma.tables.payment[0].status).toBe('PENDING');
      await expect(ctx.payments.handleWebhook('{"tx_ref":"x"}', {})).rejects.toMatchObject({ status: 401 });
    });

    it('processes a signed callback once and ignores repeats', async () => {
      const ctx = build();
      const co = await ctx.payments.checkout({ orderId: ORDER, customerId: CUSTOMER, ...QUOTE });
      ctx.chapa.verifyResult = () => ({ status: 'success', amount: '1200.00', currency: 'ETB', raw: {} });
      const body = JSON.stringify({ tx_ref: co.txRef, status: 'success' });
      expect(await ctx.payments.handleWebhook(body, { 'chapa-signature': sign(body) })).toEqual({ outcome: 'SUCCEEDED' });
      expect(await ctx.payments.handleWebhook(body, { 'chapa-signature': sign(body) })).toEqual({ outcome: 'DUPLICATE' });
      expect(ctx.chapa.calls.verify).toBe(1);
      expect(events(ctx.prisma, 'payment.succeeded')).toHaveLength(1);
    });

    it('ignores unknown tx_ref and requires tx_ref', async () => {
      const ctx = build();
      const unknown = JSON.stringify({ tx_ref: 'yc-nope', status: 'success' });
      expect(await ctx.payments.handleWebhook(unknown, { 'x-chapa-signature': sign(unknown) })).toEqual({ outcome: 'IGNORED' });
      const missing = JSON.stringify({ status: 'success' });
      await expect(ctx.payments.handleWebhook(missing, { 'x-chapa-signature': sign(missing) })).rejects.toMatchObject({ status: 400 });
    });
  });

  describe('refunds', () => {
    it('full refund before delivery returns money from clearing, once per source', async () => {
      const ctx = build();
      const co = await paidOrder(ctx);
      const r1 = await ctx.payments.refund(co.paymentId, { source: 'ORDER_CANCELLED', reason: 'cancel' });
      expect(r1.payment.status).toBe('REFUNDED');
      const r2 = await ctx.payments.refund(co.paymentId, { source: 'ORDER_CANCELLED', reason: 'cancel' });
      expect(r2.duplicate).toBe(true);
      expect(ctx.chapa.calls.refund).toBe(1);
      expect(events(ctx.prisma, 'payment.refunded')).toHaveLength(1);
      expect((await ctx.ledger.trialBalance()).balanced).toBe(true);
      const clearing = (await ctx.ledger.trialBalance()).accounts.find((a) => a.code === 'PLATFORM_CLEARING')!;
      expect(clearing.netSantim).toBe(0);
    });

    it('partial refunds cannot exceed the payment', async () => {
      const ctx = build();
      const co = await paidOrder(ctx);
      const r = await ctx.payments.refund(co.paymentId, { source: 'ADMIN:a', amountSantim: 20000 });
      expect(r.payment).toMatchObject({ status: 'PARTIALLY_REFUNDED', refundedSantim: 20000 });
      await expect(ctx.payments.refund(co.paymentId, { source: 'ADMIN:b', amountSantim: 100001 })).rejects.toMatchObject({ status: 422, code: 'REFUND_EXCEEDS_PAYMENT' });
      await ctx.payments.refund(co.paymentId, { source: 'ADMIN:c', amountSantim: 100000 });
      expect(ctx.prisma.tables.payment[0].status).toBe('REFUNDED');
    });

    it('refuses to refund an unpaid payment', async () => {
      const ctx = build();
      const co = await ctx.payments.checkout({ orderId: ORDER, customerId: CUSTOMER, ...QUOTE });
      await expect(ctx.payments.refund(co.paymentId, { source: 'ADMIN:x' })).rejects.toMatchObject({ status: 422 });
    });

    it('a provider failure rolls the payment back and reconciliation retries it', async () => {
      const ctx = build();
      const co = await paidOrder(ctx);
      ctx.chapa.refundFails = true;
      await expect(ctx.payments.refund(co.paymentId, { source: 'ORDER_CANCELLED' })).rejects.toMatchObject({ code: 'REFUND_PROVIDER_FAILED' });
      expect(ctx.prisma.tables.payment[0].status).toBe('SUCCEEDED');
      expect(ctx.prisma.tables.refund[0].status).toBe('FAILED');
      ctx.chapa.refundFails = false;
      expect(await ctx.recon.reconcileRefunds()).toBe(1);
      expect(ctx.prisma.tables.payment[0].status).toBe('REFUNDED');
      expect(ctx.prisma.tables.reconciliationRun[0]).toMatchObject({ kind: 'REFUNDS', status: 'COMPLETED' });
    });

    it('money that settles after the order was cancelled is refunded at once (old auto-refund)', async () => {
      const ctx = build();
      const co = await ctx.payments.checkout({ orderId: ORDER, customerId: CUSTOMER, ...QUOTE });
      await ctx.settlement.onOrderCancelled({ orderId: ORDER, paid: false, refundNeeded: false });
      expect(ctx.chapa.calls.refund).toBe(0);
      ctx.chapa.verifyResult = () => ({ status: 'success', amount: '1200', currency: 'ETB', raw: {} });
      await ctx.payments.settle(co.txRef, 'webhook');
      expect(ctx.prisma.tables.payment[0].status).toBe('REFUNDED');
      expect(events(ctx.prisma, 'payment.refunded')).toHaveLength(1);
    });
  });

  it('pending count, byOrder and sync', async () => {
    const ctx = build();
    const co = await ctx.payments.checkout({ orderId: ORDER, customerId: CUSTOMER, ...QUOTE });
    expect(await ctx.payments.pendingCount(CUSTOMER)).toBe(1);
    expect((await ctx.payments.byOrder(ORDER))!.id).toBe(co.paymentId);
    expect(await ctx.payments.byOrder('00000000-0000-4000-8000-000000000000')).toBeNull();
    ctx.chapa.verifyResult = () => ({ status: 'success', amount: '1200', currency: 'ETB', raw: {} });
    expect((await ctx.payments.sync(co.paymentId)).status).toBe('SUCCEEDED');
    expect(await ctx.payments.pendingCount(CUSTOMER)).toBe(0);
  });
});

describe('webhook replay protection', () => {
  it('a forged copy sent first does not block the genuine signed callback', async () => {
    const ctx = build();
    const co = await ctx.payments.checkout({ orderId: ORDER, customerId: CUSTOMER, ...QUOTE });
    ctx.chapa.verifyResult = () => ({ status: 'success', amount: '1200.00', currency: 'ETB', raw: {} });
    const body = JSON.stringify({ tx_ref: co.txRef, status: 'success' });
    await expect(ctx.payments.handleWebhook(body, { 'x-chapa-signature': 'deadbeef' })).rejects.toMatchObject({ status: 401 });
    await expect(ctx.payments.handleWebhook(body, { 'x-chapa-signature': 'deadbeef' })).rejects.toMatchObject({ status: 401 });
    expect(await ctx.payments.handleWebhook(body, { 'x-chapa-signature': sign(body) })).toEqual({ outcome: 'SUCCEEDED' });
    expect(ctx.prisma.tables.webhookEvent).toHaveLength(3);
  });
});
