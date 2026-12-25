import { Outbox } from '@yc/kafka-kit';
import { createEnvelope } from '@yc/events';
import { MemoryPresenceStore } from '../../src/common/presence.store';
import { PresenceService } from '../../src/modules/driver/presence.service';
import { DriverService } from '../../src/modules/driver/driver.service';
import { EligibilityService } from '../../src/modules/driver/eligibility.service';
import { SupplyEventHandlers } from '../../src/events/consumers/supply.consumer';
import { createFakePrisma } from './fake-prisma';

function build() {
  const prisma = createFakePrisma();
  const store = new MemoryPresenceStore();
  const outbox = new Outbox('supply-service');
  const presence = new PresenceService(prisma, outbox, store);
  const clients: any = { getUser: async (id: string) => ({ id, fullName: 'From Identity' }), notify: async () => undefined };
  const docs: any = { view: async (d: any) => d };
  const storage: any = { downloadUrl: async (k: string) => `signed://${k}` };
  const drivers = new DriverService(prisma, outbox, new EligibilityService(prisma), docs, presence, clients, storage);
  const agents: any = { ensureAgent: async (id: string, n: string) => prisma.agent.create({ data: { id, fullName: n } }) };
  const handlers = new SupplyEventHandlers(prisma, drivers, agents, presence, {} as any).handlers();
  return { prisma, store, presence, drivers, handlers };
}

const env = (type: any, payload: any) => createEnvelope(type, payload, { producer: 'x', aggregateId: 'a', aggregateType: 't' });

async function eligibleDriver(prisma: any, id: string, over: any = {}) {
  await prisma.driver.create({ data: { id, approvalStatus: 'VERIFIED', activeVehicleId: `v-${id}`, ...over } });
  await prisma.vehicle.create({ data: { id: `v-${id}`, ownerDriverId: id, plateNumber: id, vehicleType: 'PICKUP', capacityKg: 1000, verificationStatus: 'VERIFIED' } });
  for (const [type, vehicleId] of [['NATIONAL_ID', null], ['DRIVER_LICENSE', null], ['VEHICLE_REGISTRATION', `v-${id}`], ['VEHICLE_INSURANCE', `v-${id}`]] as const) {
    await prisma.driverDocument.create({ data: { driverId: id, type, vehicleId, status: 'APPROVED', fileKey: 'k', slot: `${id}${type}` } });
  }
}

describe('supply event handlers', () => {
  it('creates the driver row on identity.user.registered and publishes supply.driver_registered', async () => {
    const { prisma, handlers } = build();
    await handlers['identity.user.registered']!(env('identity.user.registered', { userId: 'u1', role: 'DRIVER', phone: '09****44', fullName: 'Kebede' }) as any);
    expect((await prisma.driver.findUnique({ where: { id: 'u1' } })).fullName).toBe('Kebede');
    expect(prisma.tables.outboxEvent[0].eventType).toBe('supply.driver_registered');
    await handlers['identity.user.registered']!(env('identity.user.registered', { userId: 'a1', role: 'AGENT', phone: 'x', fullName: 'Agent' }) as any);
    expect(prisma.tables.agent).toHaveLength(1);
  });

  it('tracks the active trip and trip counters', async () => {
    const { prisma, handlers } = build();
    await prisma.driver.create({ data: { id: 'd1' } });
    await handlers['order.assigned']!(env('order.assigned', { orderId: 'o1', driverId: 'd1', tripId: 't1' }) as any);
    expect((await prisma.driver.findUnique({ where: { id: 'd1' } })).activeTripId).toBe('t1');
    await handlers['trip.delivered']!(env('trip.delivered', { tripId: 't1', orderId: 'o1', driverId: 'd1', proofIds: [] }) as any);
    let d = await prisma.driver.findUnique({ where: { id: 'd1' } });
    expect(d.activeTripId).toBeNull();
    expect(d.completedTrips).toBe(1);
    await handlers['order.assigned']!(env('order.assigned', { orderId: 'o2', driverId: 'd1', tripId: 't2' }) as any);
    await handlers['trip.cancelled']!(env('trip.cancelled', { tripId: 't2', orderId: 'o2', driverId: 'd1', cancelledBy: 'DRIVER' }) as any);
    d = await prisma.driver.findUnique({ where: { id: 'd1' } });
    expect(d.activeTripId).toBeNull();
    expect(d.cancelledTrips).toBe(1);
  });

  it('keeps the rating cache (incremental, then authoritative overwrite)', async () => {
    const { prisma, handlers } = build();
    await prisma.driver.create({ data: { id: 'd1' } });
    await handlers['review.created']!(env('review.created', { reviewId: 'r', tripId: 't', driverId: 'd1', rating: 4 }) as any);
    expect((await prisma.driver.findUnique({ where: { id: 'd1' } })).ratingAvg).toBe(4);
    await handlers['rating.updated']!(env('rating.updated', { driverId: 'd1', rating: 4.5, ratingCount: 2 }) as any);
    expect((await prisma.driver.findUnique({ where: { id: 'd1' } })).ratingAvg).toBe(4.5);
  });

  it('suspension forces the driver offline', async () => {
    const { prisma, handlers, presence } = build();
    await prisma.driver.create({ data: { id: 'd1' } });
    await presence.goOnline('d1', { lat: 9, lng: 38 });
    await handlers['identity.user.suspended']!(env('identity.user.suspended', { userId: 'd1' }) as any);
    expect((await prisma.driver.findUnique({ where: { id: 'd1' } })).approvalStatus).toBe('SUSPENDED');
    expect(await presence.isOnline('d1')).toBe(false);
  });
});

describe('ensureDriver race', () => {
  it('returns the row written by a concurrent creator instead of failing with a unique error', async () => {
    const { prisma, drivers } = build();
    const real = prisma.$transaction.bind(prisma);
    prisma.$transaction = async () => {
      // the identity.user.registered consumer wins the race and writes the row first
      await prisma.driver.create({ data: { id: 'race-1', fullName: 'Consumer wrote me' } });
      throw Object.assign(new Error('Unique constraint failed on the fields: (`id`)'), { code: 'P2002' });
    };
    const row = await drivers.ensureDriver('race-1');
    expect(row.fullName).toBe('Consumer wrote me');
    prisma.$transaction = real;
  });

  it('still throws other errors', async () => {
    const { prisma, drivers } = build();
    prisma.$transaction = async () => { throw Object.assign(new Error('boom'), { code: 'P2010' }); };
    await expect(drivers.ensureDriver('race-2')).rejects.toThrow('boom');
  });
});

describe('GET /internal/drivers/eligible', () => {
  it('returns only online, unlocked, idle drivers whose vehicle fits', async () => {
    const { prisma, presence, drivers } = build();
    for (const id of ['ok', 'offline', 'locked', 'busy', 'heavy']) await eligibleDriver(prisma, id, id === 'busy' ? { activeTripId: 't9' } : {});
    for (const id of ['ok', 'locked', 'busy', 'heavy']) await presence.goOnline(id, { lat: 9, lng: 38 });
    await presence.lock('locked', 'o1');
    const res = await drivers.eligible(['ok', 'offline', 'locked', 'busy', 'heavy'], { weightKg: 500, vehicleCategory: 'PICKUP' });
    expect(res.map((d) => d.driverId)).toEqual(['ok', 'heavy']);
    const heavy = await drivers.eligible(['ok', 'heavy'], { weightKg: 2000 });
    expect(heavy).toEqual([]);
    expect(res[0].activeVehicle).toMatchObject({ verified: true, vehicleType: 'PICKUP' });
  });
});
