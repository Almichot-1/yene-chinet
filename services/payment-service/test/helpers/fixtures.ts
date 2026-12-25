import { Outbox } from '@yc/kafka-kit';
import { ChapaGateway, ChapaVerifyResult } from '../../src/modules/payments/chapa.gateway';
import { PaymentsService } from '../../src/modules/payments/payments.service';
import { ReconciliationService } from '../../src/modules/payments/reconciliation.service';
import { LedgerService } from '../../src/modules/wallet/ledger.service';
import { SettlementService } from '../../src/modules/wallet/settlement.service';
import { WalletService } from '../../src/modules/wallet/wallet.service';
import { FakePrisma } from './fake-prisma';

export const ORDER = '11111111-1111-4111-8111-111111111111';
export const CUSTOMER = '22222222-2222-4222-8222-222222222222';
export const DRIVER = '33333333-3333-4333-8333-333333333333';
export const AGENT = '44444444-4444-4444-8444-444444444444';

/** Controllable Chapa: verify answers what the test says; calls are recorded. */
export class FakeChapa implements ChapaGateway {
  readonly mode = 'mock' as const;
  verifyResult: (txRef: string) => ChapaVerifyResult | null = () => ({ status: 'success', amount: '1150.00', currency: 'ETB', raw: {} });
  refundFails = false;
  calls = { init: 0, verify: 0, refund: 0 };
  async initialize(i: any) {
    this.calls.init += 1;
    return { checkoutUrl: `https://checkout.test/${i.txRef}`, raw: {} };
  }
  async verify(txRef: string) {
    this.calls.verify += 1;
    return this.verifyResult(txRef);
  }
  async refund() {
    this.calls.refund += 1;
    if (this.refundFails) throw new Error('chapa down');
    return { status: 'success' as const, raw: {} };
  }
}

export const peers = () => ({
  getOrder: jest.fn(async (id: string) => ({
    id,
    customerId: CUSTOMER,
    status: 'QUOTED',
    driverId: DRIVER,
    tripId: 'trip-1',
    quote: { subtotalSantim: 100000, vatSantim: 15000, platformFeeSantim: 0, totalSantim: 115000, currency: 'ETB' },
  })),
  getContact: jest.fn(async () => ({ id: CUSTOMER, fullName: 'Abebe Kebede', phone: '+251911223344', email: null })),
  getDriver: jest.fn(async () => ({ driverId: DRIVER, approved: true })),
  getDriverTripStats: jest.fn(async () => null),
});

export function build() {
  const prisma = new FakePrisma();
  const chapa = new FakeChapa();
  const p = peers();
  const outbox = new Outbox('payment-service');
  const ledger = new LedgerService(prisma as any);
  const payments = new PaymentsService(prisma as any, outbox, ledger, p as any, chapa);
  const settlement = new SettlementService(prisma as any, ledger, outbox, payments, p as any);
  const wallet = new WalletService(prisma as any, ledger, outbox, p as any);
  const recon = new ReconciliationService(prisma as any, payments, ledger);
  return { prisma, chapa, peers: p, outbox, ledger, payments, settlement, wallet, recon };
}

/** Standard quote: 1000 ETB freight + 15% VAT + 5% fee = 1200 ETB. */
export const QUOTE = { amountSantim: 120000, subtotalSantim: 100000, vatSantim: 15000, platformFeeSantim: 5000 };

export const events = (prisma: FakePrisma, type?: string) =>
  (prisma.tables.outboxEvent ?? []).filter((e: any) => !type || e.eventType === type);

/** Checkout + successful verify → SUCCEEDED payment. */
export async function paidOrder(ctx: ReturnType<typeof build>, orderId = ORDER, quote = QUOTE) {
  const co = await ctx.payments.checkout({ orderId, customerId: CUSTOMER, ...quote });
  ctx.chapa.verifyResult = () => ({ status: 'success', amount: (quote.amountSantim / 100).toFixed(2), currency: 'ETB', raw: {} });
  await ctx.payments.settle(co.txRef, 'verify');
  return co;
}
