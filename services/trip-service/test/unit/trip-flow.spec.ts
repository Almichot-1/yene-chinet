import { Outbox } from '@yc/kafka-kit';
import { TripService } from '../../src/modules/trip/trip.service';

function fakeDb(trip: any) {
  const outbox: any[] = [];
  const confirmations: any[] = [];
  const events: any[] = [];
  const proofs = [{ id: 'p1', stage: 'PICKUP' }, { id: 'p2', stage: 'DELIVERY' }];
  const db: any = {
    outbox, confirmations, events, state: trip,
    trip: {
      findUnique: async () => ({ ...trip }),
      findUniqueOrThrow: async () => ({ ...trip }),
      updateMany: async ({ where, data }: any) => {
        if (where.status && where.status !== trip.status) return { count: 0 };
        Object.assign(trip, data);
        return { count: 1 };
      },
    },
    tripProof: { findMany: async ({ where }: any) => proofs.filter((p) => (typeof where.stage === 'string' ? p.stage === where.stage : where.stage.in.includes(p.stage))) },
    tripConfirmation: {
      createMany: async ({ data }: any) => {
        const d = data[0];
        if (confirmations.some((c) => c.stage === d.stage)) return { count: 0 };
        confirmations.push(d);
        return { count: 1 };
      },
    },
    tripEvent: { create: async ({ data }: any) => events.push(data) },
    outboxEvent: { create: async ({ data }: any) => outbox.push(data) },
  };
  db.$transaction = async (fn: any) => fn(db);
  return db;
}

const realtime = { emit: jest.fn(), tripRooms: () => ['order:o1', 'dispatch'] };
const timers = { register: jest.fn(), add: jest.fn() };

function svc(db: any) {
  return new TripService(db, new Outbox('trip-service'), {} as any, {} as any, realtime as any, {} as any, timers as any);
}

const baseTrip = () => ({ createdAt: new Date(), updatedAt: new Date(), pickupLat: 9, pickupLng: 38, dropoffLat: 8.5, dropoffLng: 39, pickupAddress: {}, dropoffAddress: {}, cargo: {}, id: 't1', orderId: 'o1', driverId: 'd1', customerId: 'c1', orgId: null, status: 'PICKED_UP', pickupConfirmedAt: null, deliveryProofAt: null, deliveryConfirmedAt: null });

describe('TripService.confirm', () => {
  it('customer pickup confirm moves to IN_TRANSIT and publishes trip.picked_up once', async () => {
    const db = fakeDb(baseTrip());
    const s = svc(db);
    const v = await s.confirm('t1', 'PICKUP', { id: 'c1', role: 'CUSTOMER' });
    expect(v.status).toBe('IN_TRANSIT');
    expect(db.outbox.map((o: any) => o.eventType)).toEqual(['trip.picked_up']);
    expect(db.outbox[0].payload.payload.photoIds).toEqual(['p1']);
    await s.confirm('t1', 'PICKUP', { id: 'c1', role: 'CUSTOMER' });
    expect(db.outbox).toHaveLength(1);
  });

  it('auto-confirm sets the flag and is a no-op when stale', async () => {
    const db = fakeDb(baseTrip());
    const s = svc(db);
    await s.confirm('t1', 'PICKUP', { id: null, role: 'AUTO' });
    expect(db.state.pickupAutoConfirmed).toBe(true);
    expect(db.confirmations[0]).toMatchObject({ confirmedBy: 'AUTO', autoConfirmed: true });
    const db2 = fakeDb({ ...baseTrip(), status: 'ARRIVED_PICKUP' });
    await expect(svc(db2).confirm('t1', 'PICKUP', { id: null, role: 'AUTO' })).resolves.toMatchObject({ status: 'ARRIVED_PICKUP' });
    expect(db2.outbox).toHaveLength(0);
  });

  it('customer confirm before proof is a 422', async () => {
    const db = fakeDb({ ...baseTrip(), status: 'IN_TRANSIT' });
    await expect(svc(db).confirm('t1', 'DELIVERY', { id: 'c1', role: 'CUSTOMER' })).rejects.toMatchObject({ status: 422, code: 'PROOF_NOT_SUBMITTED' });
  });

  it('delivery confirm after proof publishes trip.delivered', async () => {
    const db = fakeDb({ ...baseTrip(), status: 'ARRIVED_DROPOFF', pickupConfirmedAt: new Date(), deliveryProofAt: new Date() });
    const v = await svc(db).confirm('t1', 'DELIVERY', { id: 'c1', role: 'CUSTOMER' });
    expect(v.status).toBe('DELIVERED');
    expect(db.outbox[0]).toMatchObject({ eventType: 'trip.delivered', aggregateId: 't1' });
    expect(db.outbox[0].payload.payload).toMatchObject({ orderId: 'o1', driverId: 'd1', proofIds: ['p2'] });
  });
});

describe('TripService.cancel', () => {
  it('driver cannot cancel after pickup', async () => {
    const db = fakeDb({ ...baseTrip(), status: 'IN_TRANSIT' });
    await expect(svc(db).cancel('t1', { id: 'd1', role: 'DRIVER', isAdmin: false }, 'truck broke')).rejects.toMatchObject({ code: 'USE_DISPUTE' });
  });
  it('driver cancel before pickup publishes trip.cancelled with cancelledBy DRIVER', async () => {
    const db = fakeDb({ ...baseTrip(), status: 'DRIVER_EN_ROUTE' });
    const v = await svc(db).cancel('t1', { id: 'd1', role: 'DRIVER', isAdmin: false }, 'truck broke');
    expect(v.status).toBe('CANCELLED');
    expect(db.outbox[0].payload.payload).toMatchObject({ cancelledBy: 'DRIVER', orderId: 'o1' });
  });
  it('admin cancel after pickup marks the trip FAILED', async () => {
    const db = fakeDb({ ...baseTrip(), status: 'IN_TRANSIT' });
    const v = await svc(db).cancel('t1', { id: 'a1', role: 'ADMIN', isAdmin: true }, 'accident');
    expect(v.status).toBe('FAILED');
    expect(db.outbox[0].eventType).toBe('trip.failed');
  });
  it('another driver cannot cancel', async () => {
    const db = fakeDb({ ...baseTrip(), status: 'ASSIGNED' });
    await expect(svc(db).cancel('t1', { id: 'x', role: 'DRIVER', isAdmin: false }, 'nope nope')).rejects.toMatchObject({ status: 403 });
  });
});

describe('TripService.canView', () => {
  const s = svc(fakeDb(baseTrip()));
  const t: any = { ...baseTrip(), orgId: 'org1' };
  it('allows parties, admins and the org fleet owner only', () => {
    expect(s.canView(t, { id: 'c1', role: 'CUSTOMER', orgId: null, jti: 'j' } as any)).toBe(true);
    expect(s.canView(t, { id: 'd1', role: 'DRIVER', orgId: null, jti: 'j' } as any)).toBe(true);
    expect(s.canView(t, { id: 'a', role: 'SUPER_ADMIN', orgId: null, jti: 'j' } as any)).toBe(true);
    expect(s.canView(t, { id: 'f', role: 'FLEET_OWNER', orgId: 'org1', jti: 'j' } as any)).toBe(true);
    expect(s.canView(t, { id: 'f', role: 'FLEET_OWNER', orgId: 'org2', jti: 'j' } as any)).toBe(false);
    expect(s.canView(t, { id: 'z', role: 'CUSTOMER', orgId: null, jti: 'j' } as any)).toBe(false);
  });
});
