import { Outbox } from '@yc/kafka-kit';
import { AuditService } from '../../src/modules/audit/audit.service';
import { DisputeService } from '../../src/modules/dispute/dispute.service';
import { admin, ctxOf, fakePrisma, superAdmin } from './fakes';

const CUSTOMER = { id: '22222222-2222-2222-2222-222222222222', role: 'CUSTOMER', orgId: null, jti: 'j' } as any;
const DRIVER = { id: '33333333-3333-3333-3333-333333333333', role: 'DRIVER', orgId: null, jti: 'j' } as any;
const ORDER_ID = '44444444-4444-4444-4444-444444444444';
const TRIP_ID = '55555555-5555-5555-5555-555555555555';

function build(order: any, trip: any = { id: TRIP_ID, orderId: ORDER_ID, driverId: DRIVER.id }) {
  const prisma = fakePrisma();
  const outbox = new Outbox('admin-service');
  const audit = new AuditService(prisma, outbox);
  const clients: any = {
    internal: (target: string) => ({
      get: async (path: string) => {
        if (target === 'order-service') return order;
        if (target === 'trip-service' && path.includes('by-order')) return trip;
        if (target === 'trip-service') return trip;
        throw new Error(`unexpected ${target} ${path}`);
      },
    }),
  };
  const storage: any = { verifyUploaded: async () => ({ sizeBytes: 10, contentType: 'image/jpeg' }), presignDownload: async () => 'https://signed' };
  return { prisma, svc: new DisputeService(prisma, outbox, audit, clients, storage) };
}

const order = (status: string, extra: any = {}) => ({ id: ORDER_ID, customerId: CUSTOMER.id, driverId: DRIVER.id, tripId: TRIP_ID, status, quote: { totalSantim: 1_000_000, subtotalSantim: 800_000 }, ...extra });

describe('DisputeService.open', () => {
  it('opens a dispute for the customer and publishes admin.dispute_opened', async () => {
    const { prisma, svc } = build(order('IN_TRANSIT'));
    const d = await svc.open(CUSTOMER, { orderId: ORDER_ID, reason: 'damage', note: 'box broken' });
    expect(d.openedByRole).toBe('CUSTOMER');
    expect(d.tripId).toBe(TRIP_ID);
    expect(prisma.db.outbox).toHaveLength(1);
    expect(prisma.db.outbox[0]).toMatchObject({ eventType: 'admin.dispute_opened', aggregateId: ORDER_ID, topic: 'yc.admin.events' });
    expect(prisma.db.outbox[0].payload.payload).toEqual({ disputeId: d.id, orderId: ORDER_ID, openedBy: CUSTOMER.id, tripId: TRIP_ID });
  });

  it('accepts the old tripId-only body', async () => {
    const { svc } = build(order('PICKED_UP'));
    const d = await svc.open(DRIVER, { tripId: TRIP_ID, reason: 'payment' });
    expect(d.orderId).toBe(ORDER_ID);
    expect(d.openedByRole).toBe('DRIVER');
  });

  it('blocks a second open dispute by the same opener', async () => {
    const { svc } = build(order('IN_TRANSIT'));
    await svc.open(CUSTOMER, { orderId: ORDER_ID, reason: 'damage' });
    await expect(svc.open(CUSTOMER, { orderId: ORDER_ID, reason: 'service' })).rejects.toMatchObject({ status: 409 });
  });

  it('rejects a delivered order after 48 h', async () => {
    const old = new Date(Date.now() - 49 * 3_600_000).toISOString();
    const { svc } = build(order('DELIVERED'), { id: TRIP_ID, orderId: ORDER_ID, driverId: DRIVER.id, deliveredAt: old });
    await expect(svc.open(CUSTOMER, { orderId: ORDER_ID, reason: 'damage' })).rejects.toMatchObject({ status: 410 });
  });

  it('rejects evidence from another prefix', async () => {
    const { svc } = build(order('IN_TRANSIT'));
    await expect(svc.open(CUSTOMER, { orderId: ORDER_ID, reason: 'damage', evidenceFileIds: ['kyc/x/y.jpg'] })).rejects.toMatchObject({ code: 'INVALID_EVIDENCE_FILE' });
  });
});

describe('DisputeService.resolve', () => {
  async function opened(status = 'IN_TRANSIT') {
    const b = build(order(status));
    const d = await b.svc.open(CUSTOMER, { orderId: ORDER_ID, reason: 'damage' });
    b.prisma.db.outbox.length = 0;
    return { ...b, d };
  }

  it('publishes admin.dispute_resolved with the design payload and writes audit', async () => {
    const { prisma, svc, d } = await opened();
    const r = await svc.resolve(ctxOf(admin), d.id, { decision: 'PARTIAL', refundSantim: 300_000, driverAdjustmentSantim: -200_000, notes: 'half' });
    expect(r.status).toBe('RESOLVED');
    const ev = prisma.db.outbox.find((o: any) => o.eventType === 'admin.dispute_resolved');
    expect(ev.aggregateId).toBe(ORDER_ID);
    expect(ev.payload.payload).toEqual({
      disputeId: d.id,
      orderId: ORDER_ID,
      decision: 'PARTIAL',
      refundSantim: 300_000,
      driverAdjustmentSantim: -200_000,
      tripId: TRIP_ID,
      resolvedBy: admin.id,
    });
    expect(prisma.db.audit.some((a: any) => a.action === 'DISPUTE_RESOLVED' && a.actorId === admin.id && a.requestId === 'req_1')).toBe(true);
    expect(prisma.db.outbox.some((o: any) => o.eventType === 'admin.action_performed')).toBe(true);
  });

  it('CLOSE ends the dispute as CLOSED with no refund', async () => {
    const { prisma, svc, d } = await opened();
    const r = await svc.resolve(ctxOf(admin), d.id, { decision: 'CLOSE' });
    expect(r.status).toBe('CLOSED');
    expect(prisma.db.outbox.find((o: any) => o.eventType === 'admin.dispute_resolved').payload.payload.refundSantim).toBe(0);
  });

  it('cannot resolve twice', async () => {
    const { svc, d } = await opened();
    await svc.resolve(ctxOf(admin), d.id, { decision: 'PAY_DRIVER' });
    await expect(svc.resolve(ctxOf(admin), d.id, { decision: 'PAY_DRIVER' })).rejects.toMatchObject({ status: 409 });
  });

  it('escalated disputes need a Super Admin', async () => {
    const { svc, d } = await opened();
    await svc.escalate(ctxOf(admin), d.id, 'big refund');
    await expect(svc.resolve(ctxOf(admin), d.id, { decision: 'REFUND_CUSTOMER' })).rejects.toMatchObject({ status: 403 });
    const r = await svc.resolve(ctxOf(superAdmin), d.id, { decision: 'REFUND_CUSTOMER' });
    expect(r.resolution).toMatchObject({ refundSantim: 1_000_000, driverAdjustmentSantim: -800_000 });
  });

  it('old PATCH status=investigating assigns to the caller', async () => {
    const { svc, d } = await opened();
    const r = await svc.legacyUpdate(ctxOf(admin), d.id, 'investigating');
    expect(r.status).toBe('ASSIGNED');
    expect(r.assignedToId).toBe(admin.id);
  });
});
