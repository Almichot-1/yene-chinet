import { Injectable } from '@nestjs/common';
import { ApiError, LEGACY_ROLE_MAP, PageParams } from '@yc/contracts';
import { ClientsService } from '../../infra/clients.service';
import { PrismaService } from '../../infra/prisma.service';
import { ActionContext, AuditService } from '../audit/audit.service';

const LEGACY_STATUS: Record<string, string> = { verified: 'ACTIVE', pending: 'PENDING', suspended: 'SUSPENDED', rejected: 'REJECTED' };

export interface DispatchDriver {
  driverId: string;
  lat: number;
  lng: number;
  heading: number | null;
  isOnline: boolean;
  activeTripId: string | null;
  updatedAt: string | null;
}

/** Merges Supply's online drivers with Trip's active trips (old getLiveFleet backfill kept). */
export function mergeDispatch(online: any[], activeTrips: any[]): DispatchDriver[] {
  const byDriver = new Map<string, DispatchDriver>();
  const tripByDriver = new Map<string, string>();
  for (const t of activeTrips ?? []) {
    const driverId = t.driverId ?? t.assignedDriverId;
    const id = t.id ?? t.tripId;
    if (driverId && id) tripByDriver.set(driverId, id);
  }
  for (const d of online ?? []) {
    if (!d?.driverId || typeof d.lat !== 'number' || typeof d.lng !== 'number') continue;
    byDriver.set(d.driverId, {
      driverId: d.driverId,
      lat: d.lat,
      lng: d.lng,
      heading: typeof d.heading === 'number' ? d.heading : null,
      isOnline: true,
      activeTripId: d.activeTripId ?? tripByDriver.get(d.driverId) ?? null,
      updatedAt: d.updatedAt ?? null,
    });
  }
  // A driver mid-trip may drop out of the online set while still on a trip: use the trip's last location.
  for (const t of activeTrips ?? []) {
    const driverId = t.driverId ?? t.assignedDriverId;
    const loc = t.lastLocation ?? t.location;
    if (!driverId || byDriver.has(driverId) || !loc || typeof loc.lat !== 'number') continue;
    byDriver.set(driverId, {
      driverId,
      lat: loc.lat,
      lng: loc.lng,
      heading: typeof loc.heading === 'number' ? loc.heading : null,
      isOnline: false,
      activeTripId: t.id ?? t.tripId ?? null,
      updatedAt: loc.at ?? loc.updatedAt ?? null,
    });
  }
  return [...byDriver.values()];
}

@Injectable()
export class BackOfficeUsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clients: ClientsService,
    private readonly audit: AuditService,
  ) {}

  /** GET /admin/users: search users across roles (Identity owns accounts). */
  async list(q: Record<string, string>, page: PageParams) {
    const params: Record<string, unknown> = { page: page.page, limit: page.limit };
    if (q.search ?? q.q) params.search = q.search ?? q.q;
    if (q.role) params.role = LEGACY_ROLE_MAP[q.role] ?? q.role.toUpperCase();
    if (q.status) params.status = LEGACY_STATUS[q.status] ?? q.status.toUpperCase();
    const body: any = await this.clients.internalFull('identity-service', '/internal/users', params);
    return { items: Array.isArray(body?.data) ? body.data : [], total: Number(body?.meta?.total ?? 0) };
  }

  /** GET /admin/users/:id: account + owner-side profile (fail soft enrichment). */
  async get(id: string) {
    const user: any = await this.clients.internal('identity-service').get(`/internal/users/${id}`);
    if (!user) throw ApiError.notFound('User not found', 'USER_NOT_FOUND');
    const soft = <T>(fn: () => Promise<T>) => this.clients.soft<T | null>(fn, null);
    const [customerProfile, driverProfile, organization, disputes] = await Promise.all([
      user.role === 'CUSTOMER' ? soft(() => this.clients.internal('customer-service').get(`/internal/customers/${id}`)) : null,
      user.role === 'DRIVER' ? soft(() => this.clients.internal('supply-service').get(`/internal/drivers/${id}`)) : null,
      user.role === 'FLEET_OWNER' ? soft(() => this.clients.internal('fleet-service').get(`/internal/orgs/by-member/${id}`)) : null,
      this.prisma.dispute.count({ where: { OR: [{ openedById: id }, { customerId: id }, { driverId: id }] } }),
    ]);
    return { ...user, customerProfile, driverProfile, organization, disputeCount: disputes };
  }

  /** GET /admin/dispatch/map: online drivers with position and active trips (design 5.12). */
  async dispatchMap() {
    const soft = <T>(fn: () => Promise<T>, fb: T) => this.clients.soft<T>(fn, fb);
    const [online, activeTrips] = await Promise.all([
      soft<any[]>(() => this.clients.internal('supply-service').get('/internal/drivers/online'), []),
      soft<any[]>(() => this.clients.internal('trip-service').get('/internal/trips/active'), []),
    ]);
    const onlineList = Array.isArray(online) ? online : [];
    const trips = Array.isArray(activeTrips) ? activeTrips : [];
    return { drivers: mergeDispatch(onlineList, trips), activeTrips: trips, generatedAt: new Date().toISOString() };
  }

  /** POST /admin/broadcast: send a broadcast through Notification (design 5.12). */
  async broadcast(ctx: ActionContext, body: Record<string, unknown>, authorization: string | undefined) {
    const result = await this.clients.asUser('notification-service', 'POST', '/admin/notifications/broadcast', authorization, { body });
    await this.audit.record(ctx, {
      action: 'BROADCAST_SENT',
      entityType: 'notification',
      entityId: null,
      after: { title: body.title, role: body.role ?? null, targetUserId: body.targetUserId ?? null, city: body.city ?? null, orgId: body.orgId ?? null },
    });
    return (result as any)?.data ?? result;
  }
}
