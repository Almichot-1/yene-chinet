import { autoRooms, canSubscribeOrder, isValidRoom } from '../../src/realtime/rooms';
import { Lru } from '../../src/realtime/lru';

const u = (id: string, role: string, orgId: string | null = null) => ({ id, role: role as any, orgId });

describe('room rules (design 5.2)', () => {
  it('joins rooms by role', () => {
    expect(autoRooms(u('c1', 'CUSTOMER'))).toEqual(['user:c1']);
    expect(autoRooms(u('d1', 'DRIVER'))).toEqual(['user:d1', 'driver:d1']);
    expect(autoRooms(u('a1', 'ADMIN'))).toEqual(['user:a1', 'dispatch']);
    expect(autoRooms(u('s1', 'SUPER_ADMIN'))).toContain('dispatch');
    expect(autoRooms(u('f1', 'FLEET_OWNER', 'o1'))).toEqual(['user:f1', 'org:o1']);
    expect(autoRooms(u('f2', 'FLEET_OWNER'))).toEqual(['user:f2']);
    expect(autoRooms(u('g1', 'AGENT'))).toEqual(['user:g1']);
  });
  it('lets only the order customer, its driver, its org or admins subscribe', () => {
    const order = { customerId: 'c1', driverId: 'd1', orgId: 'o1' };
    expect(canSubscribeOrder(u('c1', 'CUSTOMER'), order)).toBe(true);
    expect(canSubscribeOrder(u('d1', 'DRIVER'), order)).toBe(true);
    expect(canSubscribeOrder(u('f1', 'FLEET_OWNER', 'o1'), order)).toBe(true);
    expect(canSubscribeOrder(u('a1', 'ADMIN'), null)).toBe(true);
    expect(canSubscribeOrder(u('c2', 'CUSTOMER'), order)).toBe(false);
    expect(canSubscribeOrder(u('f2', 'FLEET_OWNER', 'o2'), order)).toBe(false);
    expect(canSubscribeOrder(u('c1', 'CUSTOMER'), null)).toBe(false);
  });
  it('validates room names', () => {
    expect(isValidRoom('order:8c1f1a2e-0000-4000-8000-000000000000')).toBe(true);
    expect(isValidRoom('dispatch')).toBe(true);
    expect(isValidRoom('admin:all')).toBe(false);
    expect(isValidRoom('user:')).toBe(false);
  });
  it('LRU evicts the oldest entry', () => {
    const l = new Lru<string, number>(2);
    l.set('a', 1); l.set('b', 2); l.get('a'); l.set('c', 3);
    expect(l.has('a')).toBe(true);
    expect(l.has('b')).toBe(false);
    expect(l.size).toBe(2);
  });
});
