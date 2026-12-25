import { Outbox } from '@yc/kafka-kit';
import { OrgContext } from '../../src/common/org-context';
import { FleetService } from '../../src/modules/orgs/fleet.service';
import { FleetConsumer } from '../../src/events/consumers/fleet.consumer';
import { fakePrisma } from './fake-prisma';

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const DRIVER = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const ORDER = '0000000a-0000-4000-8000-000000000001';

function setup(assignOk = true) {
  const db = fakePrisma();
  const calls: any[] = [];
  const upstreams: any = {
    getAccount: async (id: string) => ({ id, fullName: id === A ? 'Alpha' : 'Beta', phone: '+251911000000', email: null }),
    setAccountOrg: async () => true,
    listAccounts: async () => [],
    getDriver: async () => null,
    onlineDrivers: async () => [],
    activeTrips: async () => [],
    notify: async () => null,
    lookupUserByPhone: async () => null,
    assignOrder: async (orderId: string, body: any) => {
      calls.push({ orderId, body });
      if (!assignOk) throw Object.assign(new Error('Order not assignable'), { status: 409 });
      return { orderId, status: 'SEARCHING' };
    },
  };
  const ctx = new OrgContext(db, upstreams);
  const svc = new FleetService(db, new Outbox('fleet-service'), upstreams);
  return { db, ctx, svc, calls };
}

const userA = { id: A, role: 'FLEET_OWNER' as const, orgId: null, jti: 'j' };
const userB = { id: B, role: 'FLEET_OWNER' as const, orgId: null, jti: 'j' };

describe('org scoping (design acceptance 9)', () => {
  it('creates an org on demand for a fleet owner', async () => {
    const { ctx, db } = setup();
    const orgId = await ctx.resolveOrCreate(userA);
    expect(db.organization.rows).toHaveLength(1);
    expect(await ctx.resolveOrCreate(userA)).toBe(orgId);
  });

  it('a forged/stale token orgId of Org B is ignored for an Org A owner', async () => {
    const { ctx } = setup();
    const orgA = await ctx.resolveOrCreate(userA);
    const orgB = await ctx.resolveOrCreate(userB);
    expect(await ctx.resolve({ ...userA, orgId: orgB })).toBe(orgA);
  });

  it('Org A cannot touch Org B trucks or drivers', async () => {
    const { ctx, svc } = setup();
    const orgA = await ctx.resolveOrCreate(userA);
    const orgB = await ctx.resolveOrCreate(userB);
    const truckB = await svc.addTruck(orgB, { plateNumber: 'aa-123', vehicleType: 'MINI_TRUCK', capacityKg: 3000 });
    await expect(svc.updateTruck(orgA, truckB.id, { status: 'RETIRED' })).rejects.toMatchObject({ status: 404 });
    expect(await svc.trucks(orgA)).toHaveLength(0);
    await svc.attachDriver(orgB, { driverId: DRIVER });
    await expect(svc.attachDriver(orgA, { driverId: DRIVER })).rejects.toMatchObject({ status: 409 });
    expect(await svc.drivers(orgA)).toHaveLength(0);
  });

  it('a user with no org gets 404 ORG_NOT_FOUND outside /fleet/orgs/me', async () => {
    const { ctx } = setup();
    await expect(ctx.resolve(userA)).rejects.toMatchObject({ code: 'ORG_NOT_FOUND' });
  });
});

describe('assignments', () => {
  it('requires an org driver and org truck, calls Order, publishes fleet.assignment_created', async () => {
    const { ctx, svc, db, calls } = setup();
    const orgA = await ctx.resolveOrCreate(userA);
    const truck = await svc.addTruck(orgA, { plateNumber: 'X1', vehicleType: 'PICKUP', capacityKg: 1000 });
    await expect(svc.assign(orgA, A, { orderId: ORDER, driverId: DRIVER, truckId: truck.id })).rejects.toMatchObject({ code: 'DRIVER_NOT_IN_ORG' });
    await svc.attachDriver(orgA, { driverId: DRIVER });
    await svc.assign(orgA, A, { orderId: ORDER, driverId: DRIVER, truckId: truck.id });
    expect(calls[0]).toEqual({ orderId: ORDER, body: { driverId: DRIVER, truckId: truck.id, orgId: orgA } });
    expect(db.outboxEvent.rows.map((r: any) => r.eventType)).toEqual(expect.arrayContaining(['fleet.driver_attached', 'fleet.assignment_created']));
    await expect(svc.assign(orgA, A, { orderId: ORDER, driverId: DRIVER, truckId: truck.id })).rejects.toMatchObject({ code: 'ASSIGNMENT_EXISTS' });
  });

  it('marks the assignment FAILED when Order refuses', async () => {
    const { ctx, svc, db } = setup(false);
    const orgA = await ctx.resolveOrCreate(userA);
    const truck = await svc.addTruck(orgA, { plateNumber: 'X2', vehicleType: 'PICKUP', capacityKg: 1000 });
    await svc.attachDriver(orgA, { driverId: DRIVER });
    await expect(svc.assign(orgA, A, { orderId: ORDER, driverId: DRIVER, truckId: truck.id })).rejects.toThrow();
    expect(db.shipmentAssignment.rows[0].status).toBe('FAILED');
  });
});

describe('events and admin', () => {
  it('order.assigned confirms the assignment and bumps KPIs; wallet.credited adds revenue', async () => {
    const { ctx, svc, db } = setup();
    const orgA = await ctx.resolveOrCreate(userA);
    const truck = await svc.addTruck(orgA, { plateNumber: 'X3', vehicleType: 'PICKUP', capacityKg: 1000 });
    await svc.attachDriver(orgA, { driverId: DRIVER });
    await svc.assign(orgA, A, { orderId: ORDER, driverId: DRIVER, truckId: truck.id });
    const consumer = new FleetConsumer({} as any, {} as any, db, svc);
    const h: any = consumer.handlers();
    const now = new Date().toISOString();
    await h['order.assigned']({ occurredAt: now, payload: { orderId: ORDER, driverId: DRIVER, tripId: '0000000b-0000-4000-8000-000000000001' } });
    await h['wallet.credited']({ occurredAt: now, payload: { walletId: 'w', userId: DRIVER, amountSantim: 150000, ref: 'r' } });
    expect(db.shipmentAssignment.rows[0].status).toBe('CONFIRMED');
    const kpi = db.orgKpiDaily.rows[0];
    expect(kpi.assignedOrders).toBe(1);
    expect(kpi.revenueSantim).toBe(150000);
  });

  it('admin verify publishes fleet.org_verified; reject needs a reason', async () => {
    const { ctx, svc, db } = setup();
    const orgA = await ctx.resolveOrCreate(userA);
    await expect(svc.verify(orgA, 'admin', { approve: false })).rejects.toMatchObject({ code: 'REASON_REQUIRED' });
    const updated = await svc.verify(orgA, 'admin', { approve: true });
    expect(updated.status).toBe('VERIFIED');
    expect(db.outboxEvent.rows.some((r: any) => r.eventType === 'fleet.org_verified')).toBe(true);
  });
});
