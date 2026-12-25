import { Injectable, OnModuleInit } from '@nestjs/common';
import { AuthUser, isAdmin } from '@yc/auth-kit';
import { ApiError, PageParams, Roles, TripStatus } from '@yc/contracts';
import { EventPayloads, EventType, RealtimeEvents, Rooms } from '@yc/events';
import { Outbox } from '@yc/kafka-kit';
import { FilePolicyError } from '@yc/storage-kit';
import { config } from '../../config';
import { IdentityClient, OrderClient, OrderSnapshot, RealtimeClient } from '../../common/clients';
import { StorageService } from '../../common/storage.service';
import { PrismaService, Tx } from '../../infra/prisma.service';
import { logger } from '../../infra/messaging.module';
import { distanceMeters, isValidPoint } from '../tracking/route';
import type { Trip } from '../../../generated/prisma';
import { TimersService } from './timers.service';
import {
  ACTIVE_STATUSES,
  ConfirmStage,
  assertTransition,
  canDriverCancel,
  confirmationState,
  isPrePickup,
  isTerminal,
  parseStatusFilter,
} from './trip-state.machine';
import { TripView, toTripView } from './trip.view';

export interface Actor {
  id: string | null;
  role: string;
}

interface TransitionOpts {
  data?: Record<string, unknown>;
  event?: { type: EventType; payload: any };
  eventData?: Record<string, unknown>;
  type?: string;
}

/** Statuses that have no Kafka event of their own; trip-service pushes `trip.status` for them directly. */
const DIRECT_PUSH_STATUSES: string[] = ['ARRIVED_PICKUP', 'PICKED_UP', 'ARRIVED_DROPOFF'];

@Injectable()
export class TripService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: Outbox,
    private readonly orders: OrderClient,
    private readonly identity: IdentityClient,
    private readonly realtime: RealtimeClient,
    private readonly storage: StorageService,
    private readonly timers: TimersService,
  ) {}

  onModuleInit(): void {
    this.timers.register('auto-confirm', async (d: { tripId: string; stage: ConfirmStage }) => {
      await this.confirm(d.tripId, d.stage, { id: null, role: 'AUTO' });
    });
  }

  // ------------------------------------------------------------------ access

  async getTrip(id: string): Promise<Trip> {
    const trip = await this.prisma.trip.findUnique({ where: { id } });
    if (!trip) throw ApiError.notFound('Trip not found', 'TRIP_NOT_FOUND');
    return trip;
  }

  /** Owner (customer), assigned driver, admin, or fleet owner of the trip's org (design 5.9). */
  canView(trip: Trip, user: AuthUser): boolean {
    if (isAdmin(user)) return true;
    if (trip.driverId === user.id || trip.customerId === user.id) return true;
    return user.role === Roles.FLEET_OWNER && !!user.orgId && user.orgId === trip.orgId;
  }

  async getForUser(id: string, user: AuthUser): Promise<TripView & { customer?: unknown }> {
    const trip = await this.getTrip(id);
    if (!this.canView(trip, user)) throw ApiError.forbidden('You are not part of this trip');
    const view: TripView & { customer?: unknown } = toTripView(trip);
    // The driver and admins see the customer's contact (old trip view showed name + phone).
    if ((trip.driverId === user.id || isAdmin(user)) && !isTerminal(trip.status)) {
      const c = await this.identity.contact(trip.customerId);
      if (c) view.customer = { id: c.id, fullName: c.fullName, phone: c.phone };
    }
    return view;
  }

  private assertDriver(trip: Trip, user: AuthUser): void {
    if (trip.driverId !== user.id) throw ApiError.forbidden('Only the assigned driver can do this', 'NOT_ASSIGNED_DRIVER');
  }

  // ------------------------------------------------------------------ transitions

  /**
   * Moves a trip to `to` with an optimistic lock on the current status, writes a trip_events
   * row and (optionally) an outbox event — all in one DB transaction.
   */
  async transition(trip: Trip, to: TripStatus, actor: Actor, opts: TransitionOpts = {}): Promise<Trip> {
    assertTransition(trip.status, to);
    const updated = await this.prisma.$transaction(async (tx: Tx) => {
      const res = await tx.trip.updateMany({ where: { id: trip.id, status: trip.status }, data: { status: to, ...(opts.data ?? {}) } });
      if (res.count === 0) throw ApiError.conflict('Trip changed meanwhile, retry', 'TRIP_STATE_CONFLICT');
      await tx.tripEvent.create({
        data: {
          tripId: trip.id,
          type: opts.type ?? `STATUS_${to}`,
          fromStatus: trip.status,
          toStatus: to,
          actorId: actor.id,
          actorRole: actor.role,
          data: (opts.eventData ?? null) as any,
        },
      });
      if (opts.event) {
        await this.outbox.add(tx, opts.event.type, opts.event.payload, { aggregateId: trip.id, aggregateType: 'trip' });
      }
      return tx.trip.findUniqueOrThrow({ where: { id: trip.id } });
    });
    this.pushStatus(updated, DIRECT_PUSH_STATUSES.includes(to));
    return updated;
  }

  /**
   * Socket push. Statuses that also produce a Kafka event are pushed to order/dispatch rooms by the
   * Realtime Gateway from the event; here we push the others, plus the driver and org rooms always.
   */
  pushStatus(trip: Trip, toOrderRooms: boolean): void {
    const payload = { tripId: trip.id, orderId: trip.orderId, status: trip.status, at: new Date().toISOString() };
    const rooms = [Rooms.driver(trip.driverId), ...(toOrderRooms ? this.realtime.tripRooms(trip) : [])];
    this.realtime.emit(rooms, RealtimeEvents.TRIP_STATUS, payload);
    if (trip.orgId) this.realtime.emit([Rooms.org(trip.orgId)], RealtimeEvents.FLEET_TRIP_STATUS, payload);
  }

  // ------------------------------------------------------------------ creation (consumer)

  /** order.assigned → create the trip with the tripId chosen by order-service (CONVENTIONS §6.4). */
  async createFromAssignment(p: EventPayloads['order.assigned']): Promise<Trip | null> {
    if (!p.tripId) {
      logger.warn({ orderId: p.orderId }, 'order.assigned without tripId — ignored');
      return null;
    }
    const existing = await this.prisma.trip.findUnique({ where: { id: p.tripId } });
    if (existing) return existing;

    const order: OrderSnapshot = await this.orders.getOrder(p.orderId);
    const customerId = p.customerId ?? order.customerId;
    const contact = await this.identity.contact(customerId);
    const pickupAddress = { ...order.pickup };
    const dropoffAddress = { ...order.dropoff };
    delete (pickupAddress as any).lat;
    delete (pickupAddress as any).lng;
    delete (dropoffAddress as any).lat;
    delete (dropoffAddress as any).lng;

    return this.prisma.$transaction(async (tx: Tx) => {
      const trip = await tx.trip.create({
        data: {
          id: p.tripId!,
          orderId: p.orderId,
          requestNo: order.requestNo ?? null,
          customerId,
          customerName: contact?.fullName ?? null,
          driverId: p.driverId,
          vehicleId: p.vehicleId ?? order.vehicleId ?? null,
          orgId: p.orgId ?? order.orgId ?? null,
          status: 'ASSIGNED',
          scheduleType: order.scheduleType ?? null,
          scheduledPickupAt: order.pickupSchedule ? new Date(order.pickupSchedule) : null,
          pickupLat: Number(order.pickup.lat),
          pickupLng: Number(order.pickup.lng),
          pickupAddress: pickupAddress as any,
          dropoffLat: Number(order.dropoff.lat),
          dropoffLng: Number(order.dropoff.lng),
          dropoffAddress: dropoffAddress as any,
          cargo: {
            cargoType: order.cargoType ?? null,
            cargoDescription: order.cargoDescription ?? null,
            weightKg: order.weightKg ?? null,
            volumeM3: order.volumeM3 ?? null,
            vehicleCategoryCode: order.vehicleCategoryCode ?? null,
            distanceKm: order.distanceKm ?? null,
            driverEarningSantim: order.quote?.subtotalSantim ?? null,
            totalSantim: order.quote?.totalSantim ?? null,
          },
        },
      });
      await tx.tripEvent.create({ data: { tripId: trip.id, type: 'CREATED', toStatus: 'ASSIGNED', actorRole: 'SYSTEM' } });
      return trip;
    });
  }

  /** order.cancelled → close an open trip (driver released, no refund logic here). */
  async handleOrderCancelled(p: EventPayloads['order.cancelled']): Promise<void> {
    const trips = await this.prisma.trip.findMany({ where: { orderId: p.orderId, status: { in: ACTIVE_STATUSES } } });
    for (const trip of trips) {
      const to: TripStatus = isPrePickup(trip.status) ? 'CANCELLED' : 'FAILED';
      const reason = p.reason ?? 'Order cancelled';
      await this.transition(trip, to, { id: null, role: 'SYSTEM' }, {
        data: to === 'CANCELLED' ? { cancelledAt: new Date(), cancelledBy: 'ORDER', cancelReason: reason } : { failedAt: new Date(), failReason: reason },
        event:
          to === 'CANCELLED'
            ? { type: 'trip.cancelled', payload: { tripId: trip.id, reason, orderId: trip.orderId, driverId: trip.driverId, cancelledBy: 'ORDER' } }
            : { type: 'trip.failed', payload: { tripId: trip.id, reason, orderId: trip.orderId, driverId: trip.driverId } },
      });
    }
  }

  // ------------------------------------------------------------------ driver actions

  /** Leaves ASSIGNED (first move): publishes trip.started (design 6.2). */
  private async startIfNeeded(trip: Trip, actor: Actor): Promise<Trip> {
    if (trip.status !== 'ASSIGNED') return trip;
    return this.transition(trip, 'DRIVER_EN_ROUTE', actor, {
      data: { startedAt: new Date() },
      event: { type: 'trip.started', payload: { tripId: trip.id, orderId: trip.orderId, driverId: trip.driverId } },
    });
  }

  /** Old PATCH /trips/:id/activate (scheduled trips): start the trip, not earlier than 30 min before pickup. */
  async activate(id: string, user: AuthUser): Promise<TripView> {
    const trip = await this.getTrip(id);
    this.assertDriver(trip, user);
    if (trip.status !== 'ASSIGNED') throw ApiError.conflict('Trip is already started or closed', 'INVALID_TRIP_STATE');
    if (trip.scheduledPickupAt && trip.scheduledPickupAt.getTime() > Date.now() + 30 * 60_000) {
      throw ApiError.unprocessable('Too early to activate — pickup time not yet reached', 'TOO_EARLY');
    }
    return toTripView(await this.startIfNeeded(trip, { id: user.id, role: user.role }));
  }

  async startFromLocation(trip: Trip, user: AuthUser): Promise<Trip> {
    return this.startIfNeeded(trip, { id: user.id, role: user.role });
  }

  /** POST /trips/:id/arrive-pickup — GPS must be near the pickup (design 5.9). */
  async arrivePickup(id: string, user: AuthUser, pos: { lat?: number; lng?: number }): Promise<TripView> {
    let trip = await this.getTrip(id);
    this.assertDriver(trip, user);
    if (trip.status === 'ARRIVED_PICKUP') return toTripView(trip);
    if (!['ASSIGNED', 'DRIVER_EN_ROUTE'].includes(trip.status)) {
      throw ApiError.unprocessable(`Cannot arrive at pickup in status ${trip.status}`, 'INVALID_TRIP_STATE');
    }
    const point = pos.lat != null && pos.lng != null ? { lat: pos.lat, lng: pos.lng } : trip.lastLat != null && trip.lastLng != null ? { lat: trip.lastLat, lng: trip.lastLng } : null;
    const check = checkArrival(point, { lat: trip.pickupLat, lng: trip.pickupLng }, config.ARRIVAL_RADIUS_METERS, config.ALLOW_ARRIVAL_OUTSIDE_RADIUS);
    if (!check.ok) {
      throw ApiError.unprocessable(`You are ${Math.round(check.distanceMeters!)} m from the pickup point`, 'TOO_FAR_FROM_PICKUP', {
        distanceMeters: Math.round(check.distanceMeters!),
        radiusMeters: config.ARRIVAL_RADIUS_METERS,
      });
    }
    const actor = { id: user.id, role: user.role };
    trip = await this.startIfNeeded(trip, actor);
    return toTripView(
      await this.transition(trip, 'ARRIVED_PICKUP', actor, {
        data: { arrivedPickupAt: new Date(), arrivalGpsUnverified: check.unverified, ...(point ? { lastLat: point.lat, lastLng: point.lng, lastLocationAt: new Date() } : {}) },
        eventData: { point, distanceMeters: check.distanceMeters ?? null, unverified: check.unverified },
      }),
    );
  }

  /** Checks storage keys belong to this trip and are valid images. */
  private async verifyProofKeys(trip: Trip, keys: string[]): Promise<string[]> {
    const unique = [...new Set(keys)];
    for (const key of unique) {
      if (!key.startsWith(`proofs/${trip.id}/`)) {
        throw ApiError.badRequest('Photo does not belong to this trip. Upload it with POST /trips/:id/uploads.', { key }, 'INVALID_FILE');
      }
      try {
        await this.storage.kit.verifyUploaded(key, 'image');
      } catch (err) {
        if (err instanceof FilePolicyError) throw ApiError.badRequest(err.message, { key }, err.code);
        if ((err as any)?.name === 'NotFound' || (err as any)?.$metadata?.httpStatusCode === 404) {
          throw ApiError.badRequest('Uploaded photo not found', { key }, 'FILE_NOT_FOUND');
        }
        throw ApiError.unavailable('File storage is unavailable', 'STORAGE_UNAVAILABLE');
      }
    }
    return unique;
  }

  /** POST /trips/:id/pickup — photo proof, item check, notes. Customer confirm (or auto) completes pickup. */
  async pickup(id: string, user: AuthUser, body: { photoIds: string[]; itemCheck?: unknown; notes?: string }): Promise<TripView> {
    const trip = await this.getTrip(id);
    this.assertDriver(trip, user);
    if (trip.status !== 'ARRIVED_PICKUP') {
      throw ApiError.unprocessable(`Pickup proof needs status ARRIVED_PICKUP (now ${trip.status})`, 'INVALID_TRIP_STATE');
    }
    const keys = await this.verifyProofKeys(trip, body.photoIds);
    assertTransition(trip.status, 'PICKED_UP');
    const updated = await this.prisma.$transaction(async (tx: Tx) => {
      const res = await tx.trip.updateMany({ where: { id, status: 'ARRIVED_PICKUP' }, data: { status: 'PICKED_UP', pickedUpAt: new Date() } });
      if (res.count === 0) throw ApiError.conflict('Trip changed meanwhile, retry', 'TRIP_STATE_CONFLICT');
      await tx.tripProof.createMany({
        data: keys.map((fileKey) => ({ tripId: id, stage: 'PICKUP', fileKey, uploadedBy: user.id, notes: body.notes ?? null, itemCheck: (body.itemCheck ?? null) as any })),
        skipDuplicates: true,
      });
      await tx.tripEvent.create({ data: { tripId: id, type: 'PICKUP_PROOF', fromStatus: 'ARRIVED_PICKUP', toStatus: 'PICKED_UP', actorId: user.id, actorRole: user.role, data: { photoCount: keys.length } } });
      return tx.trip.findUniqueOrThrow({ where: { id } });
    });
    this.pushStatus(updated, true);
    await this.timers.add({ name: 'auto-confirm', data: { tripId: id, stage: 'PICKUP' } }, { delay: config.AUTO_CONFIRM_MINUTES * 60_000, jobId: `auto-confirm-${id}-PICKUP` });
    return toTripView(updated);
  }

  async arriveDropoff(id: string, user: AuthUser, pos: { lat?: number; lng?: number }): Promise<TripView> {
    const trip = await this.getTrip(id);
    this.assertDriver(trip, user);
    if (trip.status === 'ARRIVED_DROPOFF') return toTripView(trip);
    const point = pos.lat != null && pos.lng != null ? { lat: pos.lat, lng: pos.lng } : null;
    return toTripView(
      await this.transition(trip, 'ARRIVED_DROPOFF', { id: user.id, role: user.role }, {
        data: { arrivedDropoffAt: new Date(), ...(point ? { lastLat: point.lat, lastLng: point.lng, lastLocationAt: new Date() } : {}) },
        eventData: point ? { point, distanceMeters: Math.round(distanceMeters(point, { lat: trip.dropoffLat, lng: trip.dropoffLng })) } : undefined,
      }),
    );
  }

  /** POST /trips/:id/deliver — delivery proof: photo IDs, receiver name, signature photo. */
  async deliver(
    id: string,
    user: AuthUser,
    body: { photoIds: string[]; receiverName?: string; signaturePhotoId?: string; notes?: string },
  ): Promise<TripView> {
    const trip = await this.getTrip(id);
    this.assertDriver(trip, user);
    if (trip.status !== 'IN_TRANSIT' && trip.status !== 'ARRIVED_DROPOFF') {
      throw ApiError.unprocessable(`Delivery proof needs status IN_TRANSIT or ARRIVED_DROPOFF (now ${trip.status})`, 'INVALID_TRIP_STATE');
    }
    if (trip.deliveryProofAt) return toTripView(trip);
    const keys = await this.verifyProofKeys(trip, [...body.photoIds, ...(body.signaturePhotoId ? [body.signaturePhotoId] : [])]);
    const now = new Date();
    const updated = await this.prisma.$transaction(async (tx: Tx) => {
      const res = await tx.trip.updateMany({
        where: { id, status: trip.status, deliveryProofAt: null },
        data: { deliveryProofAt: now, receiverName: body.receiverName ?? null, ...(trip.status === 'IN_TRANSIT' ? { arrivedDropoffAt: now } : {}) },
      });
      if (res.count === 0) throw ApiError.conflict('Trip changed meanwhile, retry', 'TRIP_STATE_CONFLICT');
      await tx.tripProof.createMany({
        data: keys.map((fileKey) => ({
          tripId: id,
          stage: fileKey === body.signaturePhotoId ? 'SIGNATURE' : 'DELIVERY',
          fileKey,
          uploadedBy: user.id,
          notes: body.notes ?? null,
        })),
        skipDuplicates: true,
      });
      await tx.tripEvent.create({ data: { tripId: id, type: 'DELIVERY_PROOF', fromStatus: trip.status, toStatus: trip.status, actorId: user.id, actorRole: user.role, data: { photoCount: keys.length, receiverName: body.receiverName ?? null } } });
      return tx.trip.findUniqueOrThrow({ where: { id } });
    });
    this.realtime.emit(this.realtime.tripRooms(updated), RealtimeEvents.TRIP_STATUS, {
      tripId: id,
      orderId: updated.orderId,
      status: updated.status,
      awaitingDeliveryConfirmation: true,
      at: now.toISOString(),
    });
    await this.timers.add({ name: 'auto-confirm', data: { tripId: id, stage: 'DELIVERY' } }, { delay: config.AUTO_CONFIRM_MINUTES * 60_000, jobId: `auto-confirm-${id}-DELIVERY` });
    return toTripView(updated);
  }

  /**
   * Customer (via order-service), admin, or the 10-minute auto-confirm.
   * PICKUP: PICKED_UP → IN_TRANSIT + trip.picked_up. DELIVERY: → DELIVERED + trip.delivered.
   * Idempotent: a second confirmation returns the trip unchanged.
   */
  async confirm(id: string, stage: ConfirmStage, actor: Actor): Promise<TripView> {
    const trip = await this.getTrip(id);
    const state = confirmationState(trip, stage);
    if (state === 'ALREADY_CONFIRMED') return toTripView(trip);
    if (state !== 'ACCEPT') {
      if (actor.role === 'AUTO') return toTripView(trip); // stale timer
      throw ApiError.unprocessable(
        state === 'PROOF_MISSING' ? `The driver has not submitted ${stage.toLowerCase()} proof yet` : `Cannot confirm ${stage.toLowerCase()} in status ${trip.status}`,
        state === 'PROOF_MISSING' ? 'PROOF_NOT_SUBMITTED' : 'INVALID_TRIP_STATE',
      );
    }
    const auto = actor.role === 'AUTO';
    const confirmedBy = auto ? 'AUTO' : actor.role === Roles.ADMIN || actor.role === Roles.SUPER_ADMIN ? 'ADMIN' : 'CUSTOMER';
    const now = new Date();
    const proofs = await this.prisma.tripProof.findMany({ where: { tripId: id, stage: stage === 'PICKUP' ? 'PICKUP' : { in: ['DELIVERY', 'SIGNATURE'] } }, select: { id: true } });
    const proofIds = proofs.map((p) => p.id);

    const to: TripStatus = stage === 'PICKUP' ? 'IN_TRANSIT' : 'DELIVERED';
    const updated = await this.prisma.$transaction(async (tx: Tx) => {
      const created = await tx.tripConfirmation.createMany({
        data: [{ tripId: id, stage, confirmedBy, actorId: actor.id, autoConfirmed: auto }],
        skipDuplicates: true,
      });
      if (created.count === 0) return null; // concurrent confirmation won
      const data =
        stage === 'PICKUP'
          ? { status: to, pickupConfirmedAt: now, pickupAutoConfirmed: auto, inTransitAt: now }
          : { status: to, deliveryConfirmedAt: now, deliveryAutoConfirmed: auto, deliveredAt: now };
      const res = await tx.trip.updateMany({ where: { id, status: trip.status }, data });
      if (res.count === 0) throw ApiError.conflict('Trip changed meanwhile, retry', 'TRIP_STATE_CONFLICT');
      await tx.tripEvent.create({
        data: { tripId: id, type: `${stage}_CONFIRMED`, fromStatus: trip.status, toStatus: to, actorId: actor.id, actorRole: actor.role, data: { confirmedBy, autoConfirmed: auto } },
      });
      if (stage === 'PICKUP') {
        await this.outbox.add(tx, 'trip.picked_up', { tripId: id, orderId: trip.orderId, photoIds: proofIds, driverId: trip.driverId, at: now.toISOString() }, { aggregateId: id, aggregateType: 'trip' });
      } else {
        await this.outbox.add(tx, 'trip.delivered', { tripId: id, orderId: trip.orderId, driverId: trip.driverId, proofIds, at: now.toISOString() }, { aggregateId: id, aggregateType: 'trip' });
      }
      return tx.trip.findUniqueOrThrow({ where: { id } });
    });
    if (!updated) return toTripView(await this.getTrip(id));
    this.pushStatus(updated, false);
    return toTripView(updated);
  }

  /**
   * POST /trips/:id/cancel. Driver: only before pickup (order goes back to SEARCHING).
   * Admin / system: CANCELLED before pickup, FAILED after pickup (after pickup a cancel is a dispute).
   */
  async cancel(id: string, actor: Actor & { isAdmin: boolean }, reason: string): Promise<TripView> {
    const trip = await this.getTrip(id);
    if (isTerminal(trip.status)) throw ApiError.conflict(`Trip is already ${trip.status}`, 'INVALID_TRIP_STATE');
    if (!actor.isAdmin) {
      if (trip.driverId !== actor.id) throw ApiError.forbidden('Only the assigned driver can cancel', 'NOT_ASSIGNED_DRIVER');
      if (!canDriverCancel(trip.status)) {
        throw ApiError.unprocessable('A trip cannot be cancelled after pickup. Open a dispute instead.', 'USE_DISPUTE');
      }
    }
    const cancelledBy = actor.isAdmin ? 'ADMIN' : 'DRIVER';
    if (isPrePickup(trip.status)) {
      return toTripView(
        await this.transition(trip, 'CANCELLED', actor, {
          data: { cancelledAt: new Date(), cancelledBy, cancelReason: reason },
          eventData: { reason },
          event: { type: 'trip.cancelled', payload: { tripId: id, reason, orderId: trip.orderId, driverId: trip.driverId, cancelledBy } },
        }),
      );
    }
    return toTripView(
      await this.transition(trip, 'FAILED', actor, {
        data: { failedAt: new Date(), failReason: reason },
        eventData: { reason },
        event: { type: 'trip.failed', payload: { tripId: id, reason, orderId: trip.orderId, driverId: trip.driverId } },
      }),
    );
  }

  // ------------------------------------------------------------------ uploads & photos

  async presignUpload(id: string, user: AuthUser, body: { contentType: string; sizeBytes: number; purpose?: string }) {
    const trip = await this.getTrip(id);
    this.assertDriver(trip, user);
    if (isTerminal(trip.status)) throw ApiError.unprocessable('Trip is closed', 'INVALID_TRIP_STATE');
    try {
      const p = await this.storage.kit.presignUpload({ kind: 'image', prefix: 'proofs', ownerId: id, contentType: body.contentType, sizeBytes: body.sizeBytes });
      return { ...p, photoId: p.key, purpose: body.purpose ?? null };
    } catch (err) {
      if (err instanceof FilePolicyError) throw ApiError.badRequest(err.message, undefined, err.code);
      throw ApiError.unavailable('File storage is unavailable', 'STORAGE_UNAVAILABLE');
    }
  }

  async photos(id: string, user: AuthUser) {
    const trip = await this.getTrip(id);
    if (!this.canView(trip, user)) throw ApiError.forbidden('You are not part of this trip');
    const proofs = await this.prisma.tripProof.findMany({ where: { tripId: id }, orderBy: { createdAt: 'asc' } });
    const withUrls = await Promise.all(
      proofs.map(async (p) => ({
        id: p.id,
        stage: p.stage,
        fileKey: p.fileKey,
        url: await this.storage.kit.presignDownload(p.fileKey).catch(() => null),
        imageUrl: null as string | null,
        notes: p.notes,
        createdAt: p.createdAt.toISOString(),
      })),
    );
    for (const w of withUrls) w.imageUrl = w.url;
    return {
      pickup: withUrls.filter((p) => p.stage === 'PICKUP'),
      delivery: withUrls.filter((p) => p.stage === 'DELIVERY'),
      signature: withUrls.filter((p) => p.stage === 'SIGNATURE'),
    };
  }

  // ------------------------------------------------------------------ lists

  /** Old GET /trips/my — the driver's own trips (status=active|scheduled|delivered,cancelled). */
  async listMine(user: AuthUser, status: string | undefined, page: PageParams) {
    const where: any = { driverId: user.id };
    if (status === 'scheduled') {
      where.status = 'ASSIGNED';
      where.scheduleType = 'scheduled';
    } else {
      const statuses = parseStatusFilter(status);
      if (statuses.length) where.status = { in: statuses };
    }
    return this.pagedList(where, page);
  }

  async pagedList(where: any, page: PageParams) {
    const [rows, total] = await Promise.all([
      this.prisma.trip.findMany({ where, orderBy: { createdAt: 'desc' }, skip: page.skip, take: page.take }),
      this.prisma.trip.count({ where }),
    ]);
    return { items: rows.map(toTripView), total };
  }

  async latestByOrder(orderId: string): Promise<Trip | null> {
    return this.prisma.trip.findFirst({ where: { orderId }, orderBy: { createdAt: 'desc' } });
  }

  async byOrderForUser(orderId: string, user: AuthUser): Promise<TripView> {
    const trip = await this.latestByOrder(orderId);
    if (!trip) throw ApiError.notFound('No trip for this order yet', 'TRIP_NOT_FOUND');
    if (!this.canView(trip, user)) throw ApiError.forbidden('You are not part of this trip');
    return toTripView(trip);
  }

  async adminList(q: { status?: string; driverId?: string; orderId?: string; orgId?: string }, page: PageParams) {
    const where: any = {};
    const statuses = parseStatusFilter(q.status);
    if (statuses.length) where.status = { in: statuses };
    if (q.driverId) where.driverId = q.driverId;
    if (q.orderId) where.orderId = q.orderId;
    if (q.orgId) where.orgId = q.orgId;
    return this.pagedList(where, page);
  }

  /** GET /fleet/orgs/:orgId/trips — org trips and KPIs (design 5.9). */
  async fleetList(orgId: string, user: AuthUser, status: string | undefined, page: PageParams) {
    if (!isAdmin(user) && !(user.role === Roles.FLEET_OWNER && user.orgId === orgId)) {
      throw ApiError.forbidden('You can only see your own organization');
    }
    const where: any = { orgId };
    const statuses = parseStatusFilter(status);
    if (statuses.length) where.status = { in: statuses };
    const [list, grouped] = await Promise.all([
      this.pagedList(where, page),
      this.prisma.trip.groupBy({ by: ['status'], where: { orgId }, _count: { _all: true } }),
    ]);
    const byStatus = Object.fromEntries(grouped.map((g) => [g.status, g._count._all]));
    const active = ACTIVE_STATUSES.reduce((sum, s) => sum + (byStatus[s] ?? 0), 0);
    return { ...list, kpis: { total: grouped.reduce((s, g) => s + g._count._all, 0), active, delivered: byStatus.DELIVERED ?? 0, cancelled: byStatus.CANCELLED ?? 0, failed: byStatus.FAILED ?? 0, byStatus } };
  }

  async activeTrips() {
    const rows = await this.prisma.trip.findMany({ where: { status: { in: ACTIVE_STATUSES } }, orderBy: { updatedAt: 'desc' }, take: 1000 });
    return rows.map((t) => ({
      tripId: t.id,
      orderId: t.orderId,
      driverId: t.driverId,
      status: t.status,
      orgId: t.orgId,
      lastLocation: t.lastLat != null && t.lastLng != null ? { lat: t.lastLat, lng: t.lastLng, at: t.lastLocationAt?.toISOString() ?? null } : null,
      pickup: { lat: t.pickupLat, lng: t.pickupLng },
      dropoff: { lat: t.dropoffLat, lng: t.dropoffLng },
      etaMinutes: t.etaMinutes,
    }));
  }

  async stats() {
    const since = new Date();
    since.setUTCHours(0, 0, 0, 0);
    const [grouped, deliveredToday, startedToday] = await Promise.all([
      this.prisma.trip.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.trip.count({ where: { status: 'DELIVERED', deliveredAt: { gte: since } } }),
      this.prisma.trip.count({ where: { createdAt: { gte: since } } }),
    ]);
    const byStatus = Object.fromEntries(grouped.map((g) => [g.status, g._count._all]));
    return {
      active: ACTIVE_STATUSES.reduce((sum, s) => sum + (byStatus[s] ?? 0), 0),
      total: grouped.reduce((s, g) => s + g._count._all, 0),
      deliveredToday,
      createdToday: startedToday,
      byStatus,
    };
  }
}

/** Arrival rule (design 5.9 "GPS near pickup"). Pure for tests. */
export function checkArrival(
  point: { lat: number; lng: number } | null,
  target: { lat: number; lng: number },
  radiusMeters: number,
  allowOutside: boolean,
): { ok: boolean; unverified: boolean; distanceMeters?: number } {
  if (!point || !isValidPoint(point)) return { ok: true, unverified: true };
  const d = distanceMeters(point, target);
  if (d <= radiusMeters) return { ok: true, unverified: false, distanceMeters: d };
  return allowOutside ? { ok: true, unverified: true, distanceMeters: d } : { ok: false, unverified: false, distanceMeters: d };
}
