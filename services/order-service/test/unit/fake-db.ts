/** Minimal in-memory stand-in for the Prisma client used by the order saga tests. */
export function fakeDb(seed: any[] = []) {
  const orders = new Map<string, any>(seed.map((o) => [o.id, { ...o }]));
  const history: any[] = [];
  const outbox: any[] = [];
  const match = (o: any, where: any) => Object.entries(where).every(([k, v]) => o[k] === v);
  const db: any = {
    orders,
    history,
    outbox,
    order: {
      findUnique: async ({ where }: any) => (orders.has(where.id) ? { ...orders.get(where.id) } : null),
      findUniqueOrThrow: async ({ where }: any) => {
        if (!orders.has(where.id)) throw new Error('not found');
        return { ...orders.get(where.id), items: [], photos: [], snapshots: [] };
      },
      findFirst: async ({ where }: any) => [...orders.values()].find((o) => match(o, where)) ?? null,
      updateMany: async ({ where, data }: any) => {
        const o = orders.get(where.id);
        if (!o || (where.status && o.status !== where.status)) return { count: 0 };
        Object.assign(o, data);
        return { count: 1 };
      },
      update: async ({ where, data }: any) => Object.assign(orders.get(where.id), data),
    },
    orderStatusHistory: { create: async ({ data }: any) => history.push(data) },
    outboxEvent: { create: async ({ data }: any) => outbox.push(data) },
    $transaction: async (fn: any) => fn(db),
  };
  return db;
}

export const baseOrder = (over: any = {}) => ({
  id: 'o1', requestNo: 'SHP-1', customerId: 'c1', status: 'AWAITING_PAYMENT', paid: false, paymentId: null,
  pickupLat: 9.01, pickupLng: 38.75, dropoffLat: 9.05, dropoffLng: 38.8,
  vehicleCategoryCode: 'ISUZU', truckType: null, weightKg: 1000, volumeM3: 2, scheduleType: 'instant', pickupSchedule: null,
  totalSantim: 174000, subtotalSantim: 145000, vatSantim: 21750, platformFeeSantim: 7250, roundingSantim: 0,
  driverId: null, vehicleId: null, tripId: null, orgId: null, preferredDriverId: null, preferredVehicleId: null,
  cancelReason: null, checkoutAt: null, deliveredAt: null, expiresAt: null,
  createdAt: new Date('2026-12-24T10:00:00Z'), updatedAt: new Date('2026-12-24T10:00:00Z'),
  ...over,
});
