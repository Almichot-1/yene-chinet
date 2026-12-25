import type { AuthUser } from '@yc/auth-kit';
import { Rooms } from '@yc/events';

/**
 * Room rules (design 5.2). Identity always comes from the verified token, never from client messages.
 */
export function autoRooms(user: Pick<AuthUser, 'id' | 'role' | 'orgId'>): string[] {
  const rooms = [Rooms.user(user.id)];
  if (user.role === 'DRIVER') rooms.push(Rooms.driver(user.id));
  if (user.role === 'ADMIN' || user.role === 'SUPER_ADMIN') rooms.push(Rooms.dispatch());
  if (user.role === 'FLEET_OWNER' && user.orgId) rooms.push(Rooms.org(user.orgId));
  return rooms;
}

export interface OrderAccessInfo {
  customerId?: string | null;
  driverId?: string | null;
  orgId?: string | null;
}

/** `subscribe.order`: customer of that order, its driver, its fleet org, or an admin. */
export function canSubscribeOrder(user: Pick<AuthUser, 'id' | 'role' | 'orgId'>, order: OrderAccessInfo | null): boolean {
  if (user.role === 'ADMIN' || user.role === 'SUPER_ADMIN') return true;
  if (!order) return false;
  if (order.customerId && order.customerId === user.id) return true;
  if (order.driverId && order.driverId === user.id) return true;
  return user.role === 'FLEET_OWNER' && !!user.orgId && order.orgId === user.orgId;
}

/** Room names a server-to-server emit may target. */
const ROOM_PATTERN = /^(user|order|driver|org):[A-Za-z0-9_-]{1,64}$|^dispatch$/;
export const isValidRoom = (room: string): boolean => ROOM_PATTERN.test(room);
