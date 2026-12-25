import { MemoryPresenceStore } from '../../src/common/presence.store';
import { PresenceService } from '../../src/modules/driver/presence.service';
import { Outbox } from '@yc/kafka-kit';
import { createFakePrisma } from './fake-prisma';

describe('driver lock (driver_lock:{id}, TTL)', () => {
  let now = 0;
  const store = new MemoryPresenceStore(() => now);

  it('locks once per driver; another order is refused', async () => {
    expect(await store.lock('d1', 'o1', 35)).toBe(true);
    expect(await store.lock('d1', 'o2', 35)).toBe(false);
    expect(await store.lock('d1', 'o1', 35)).toBe(true); // idempotent for the same order
  });
  it('expires after the TTL', async () => {
    now += 36_000;
    expect(await store.lock('d1', 'o2', 35)).toBe(true);
  });
  it('unlock with an orderId only releases its own lock', async () => {
    await store.unlock('d1', 'o1');
    expect((await store.lockedMap(['d1'])).get('d1')).toBe('o2');
    await store.unlock('d1', 'o2');
    expect((await store.lockedMap(['d1'])).get('d1')).toBeNull();
  });
});

describe('presence timeout (no heartbeat for 90 s means OFFLINE)', () => {
  it('sweeps stale drivers offline and publishes supply.driver_offline once', async () => {
    let now = Date.now();
    const store = new MemoryPresenceStore(() => now);
    const prisma = createFakePrisma();
    await prisma.driver.create({ data: { id: 'd1', fullName: 'A' } });
    const svc = new PresenceService(prisma, new Outbox('supply-service'), store);

    await svc.goOnline('d1', { lat: 9.0, lng: 38.7 });
    expect(await svc.isOnline('d1')).toBe(true);
    expect(prisma.tables.outboxEvent.map((e: any) => e.eventType)).toEqual(['supply.driver_online']);

    now += 60_000;
    await svc.heartbeat('d1', { lat: 9.01, lng: 38.71 }); // heartbeat refreshes TTL
    now += 60_000;
    expect((await svc.sweep()).wentOffline).toEqual([]);

    now += 91_000;
    expect((await svc.sweep()).wentOffline).toEqual(['d1']);
    expect(await svc.isOnline('d1')).toBe(false);
    expect((await prisma.driver.findUnique({ where: { id: 'd1' } })).online).toBe(false);
    expect(prisma.tables.outboxEvent.map((e: any) => e.eventType)).toEqual(['supply.driver_online', 'supply.driver_offline']);
    expect((await svc.sweep()).wentOffline).toEqual([]);
  });

  it('a location from an offline driver does not put them online', async () => {
    const store = new MemoryPresenceStore();
    const prisma = createFakePrisma();
    await prisma.driver.create({ data: { id: 'd2', fullName: 'B' } });
    const svc = new PresenceService(prisma, new Outbox('supply-service'), store);
    expect(await svc.heartbeat('d2', { lat: 9, lng: 38 })).toEqual({ online: false, accepted: false });
  });

  it('suspended drivers cannot go online', async () => {
    const prisma = createFakePrisma();
    await prisma.driver.create({ data: { id: 'd3', approvalStatus: 'SUSPENDED' } });
    const svc = new PresenceService(prisma, new Outbox('supply-service'), new MemoryPresenceStore());
    await expect(svc.goOnline('d3', { lat: 9, lng: 38 })).rejects.toMatchObject({ status: 403 });
  });

  it('nearby returns anonymous positions within the radius', async () => {
    const store = new MemoryPresenceStore();
    const prisma = createFakePrisma();
    await prisma.driver.create({ data: { id: 'd4' } });
    const svc = new PresenceService(prisma, new Outbox('supply-service'), store);
    await svc.goOnline('d4', { lat: 9.0, lng: 38.75 });
    const near = await svc.nearby(9.0, 38.76, 10);
    expect(near).toHaveLength(1);
    expect(near[0]).not.toHaveProperty('driverId');
    expect(await svc.nearby(10.0, 39.9, 10)).toHaveLength(0);
  });
});
