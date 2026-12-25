import { randomBytes } from 'crypto';
import { Injectable } from '@nestjs/common';
import { AuthUser, isAdmin } from '@yc/auth-kit';
import { ApiError, OrderStatus, PageParams, Roles } from '@yc/contracts';
import type { EventPayloads } from '@yc/events';
import { Outbox } from '@yc/kafka-kit';
import { FilePolicyError } from '@yc/storage-kit';
import { config } from '../../config';
import { ServiceClients } from '../../infra/clients';
import { logger } from '../../infra/messaging.module';
import { PrismaService, Tx } from '../../infra/prisma.service';
import { StorageProvider } from '../../infra/storage.provider';
import { CatalogService } from '../pricing/catalog.service';
import type { QuoteRequest } from '../pricing/pricing.dto';
import type { QuoteResult } from '../pricing/pricing.types';
import { QuoteService } from '../pricing/quote.service';
import { ContractService } from './contract.service';
import { ACTIVE_STATUSES, decideCancel, IN_PROGRESS_STATUSES } from './order-state.machine';
import { ActorRef, OrderTransitions, PendingEvent } from './order-transitions';
import { OrderTimers } from './order-timers.service';
import type { CreateOrderInput, LocationInput, UpdateOrderInput } from './order.dto';
import { OrderRecord, toInternalSnapshot, toOrderView } from './order.view';

const S = OrderStatus;
const DETAIL_INCLUDE = { items: true, photos: true, snapshots: { where: { isCurrent: true } } } as const;

export const generateRequestNo = (): string =>
  `SHP-${Date.now().toString(36).toUpperCase()}-${randomBytes(4).toString('hex').slice(0, 6).toUpperCase()}`;

const locationColumns = (prefix: 'pickup' | 'dropoff', l: LocationInput) => ({
  [`${prefix}Label`]: l.label ?? null,
  [`${prefix}AddressLine1`]: l.addressLine1?.trim() || l.label?.trim() || l.city?.trim() || 'N/A',
  [`${prefix}AddressLine2`]: l.addressLine2 ?? null,
  [`${prefix}City`]: l.city ?? null,
  [`${prefix}Region`]: l.region ?? null,
  [`${prefix}Country`]: l.country || 'Ethiopia',
  [`${prefix}PostalCode`]: l.postalCode ?? null,
  [`${prefix}Lat`]: l.latitude,
  [`${prefix}Lng`]: l.longitude,
});

/** order.matching_requested payload (design 6.2). */
export function matchingRequestedPayload(o: OrderRecord): EventPayloads['order.matching_requested'] {
  return {
    orderId: o.id,
    pickup: { lat: o.pickupLat, lng: o.pickupLng },
    dropoff: { lat: o.dropoffLat, lng: o.dropoffLng },
    vehicleCategory: o.vehicleCategoryCode ?? o.truckType ?? null,
    weightKg: o.weightKg,
    volumeM3: o.volumeM3,
    preferredDate: o.scheduleType === 'scheduled' && o.pickupSchedule ? o.pickupSchedule.toISOString() : null,
    customerId: o.customerId,
    totalSantim: o.totalSantim ?? 0,
    preferredDriverId: o.preferredDriverId,
  };
}

export function cancelledPayload(o: OrderRecord, reason: string | null, refundNeeded: boolean): EventPayloads['order.cancelled'] {
  return { orderId: o.id, reason, paid: o.paid, refundNeeded, customerId: o.customerId, driverId: o.driverId };
}

@Injectable()
export class OrderService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly quotes: QuoteService,
    private readonly catalog: CatalogService,
    private readonly transitions: OrderTransitions,
    private readonly timers: OrderTimers,
    private readonly clients: ServiceClients,
    private readonly storage: StorageProvider,
    private readonly contracts: ContractService,
    private readonly outbox: Outbox,
  ) {}

  // ================================================================= pricing an order

  private toQuoteRequest(input: Partial<CreateOrderInput>): QuoteRequest {
    return {
      vehicleCategory: input.vehicleCategory ?? null,
      truckType: input.truckType ?? null,
      items: input.items ?? [],
      services: input.services ?? null,
      fragile: input.fragile ?? null,
      requiresLiftgate: input.requiresLiftgate ?? null,
      roadCondition: input.roadCondition ?? null,
      seasonal: input.seasonal ?? null,
      discountSantim: input.discountSantim ?? null,
      vehicleCapacityKg: input.vehicleCapacityKg ?? null,
      vehicleCapacityM3: input.vehicleCapacityM3 ?? null,
      weightKg: input.weightKg ?? null,
      volumeM3: input.volumeM3 ?? null,
      mode: 'fixed',
    } as QuoteRequest;
  }

  /** Old assertMinimumVolumeForShipment (legacy no-items path only). */
  private async assertMinimumVolume(input: Partial<CreateOrderInput>, result: QuoteResult): Promise<void> {
    if (input.items?.length) return;
    const code = (input.vehicleCategory || input.truckType)?.trim().toUpperCase();
    if (!code) return;
    const snapshot = await this.catalog.getPublished();
    const mapped = snapshot.vehicles.find((v) => v.code === code) ?? snapshot.vehicles.find((v) => v.code === ({ MINI_TRUCK: 'VAN', MEDIUM_TRUCK: 'ISUZU', HEAVY_TRUCK: 'SINO_TRUCK' } as Record<string, string>)[code]);
    if (!mapped || mapped.minimumVolumeM3 == null || mapped.minimumVolumeEnforcement !== 'BLOCK') return;
    const volume = input.volumeM3 ?? 0;
    if (volume <= 0) {
      throw ApiError.unprocessable(`volumeM3 is required for ${mapped.name} shipments with a minimum of ${mapped.minimumVolumeM3} m3`, 'VOLUME_REQUIRED');
    }
    if (volume < mapped.minimumVolumeM3) {
      throw ApiError.unprocessable(`${mapped.name} requires at least ${mapped.minimumVolumeM3} m3; current load is ${volume} m3`, 'CAPACITY_BELOW_MINIMUM');
    }
    void result;
  }

  /** Distance from the two points (OSRM, else estimated) + quote from the published catalog. */
  async priceOrder(input: Partial<CreateOrderInput> & { pickup: LocationInput; destination: LocationInput }) {
    const distance = await this.quotes.resolveDistance({
      pickup: { lat: input.pickup.latitude, lng: input.pickup.longitude },
      dropoff: { lat: input.destination.latitude, lng: input.destination.longitude },
    });
    const req = this.toQuoteRequest(input);
    const snapshot = await this.catalog.getPublished();
    const result = this.quotes.priceWith(snapshot, req, distance);
    if (result.status !== 'OK') {
      throw ApiError.unprocessable(result.warnings.join(' ') || 'The shipment cannot be priced automatically; manual review is required', result.status, {
        capacity: result.capacity,
      });
    }
    await this.assertMinimumVolume(input, result);
    return { result, distance, req };
  }

  private snapshotColumns(result: QuoteResult) {
    const b = result.breakdown;
    return {
      subtotalSantim: b.subtotalSantim,
      vatSantim: b.vatSantim,
      platformFeeSantim: b.platformFeeSantim,
      roundingSantim: b.roundingSantim,
      totalSantim: b.totalSantim,
      catalogVersion: result.pricingVersion,
      vehicleCategoryId: result.vehicleCategory?.id ?? null,
      vehicleCategoryCode: result.vehicleCategory?.code ?? null,
      distanceKm: result.distanceKm,
      distanceEstimated: result.distanceEstimated,
    };
  }

  private async writeSnapshot(tx: Tx, orderId: string, result: QuoteResult, quoteId: string | null) {
    await tx.quoteSnapshot.updateMany({ where: { orderId, isCurrent: true }, data: { isCurrent: false } });
    const b = result.breakdown;
    await tx.quoteSnapshot.create({
      data: {
        orderId,
        quoteId,
        catalogVersionId: result.pricingVersionId,
        catalogVersion: result.pricingVersion,
        subtotalSantim: b.subtotalSantim,
        vatSantim: b.vatSantim,
        platformFeeSantim: b.platformFeeSantim,
        roundingSantim: b.roundingSantim,
        totalSantim: b.totalSantim,
        breakdown: result as any,
      },
    });
    await tx.orderItem.deleteMany({ where: { orderId } });
    if (b.items.length) {
      await tx.orderItem.createMany({
        data: b.items.map((l) => ({
          orderId,
          materialCategoryId: l.materialCategoryId,
          unitId: l.unitId,
          quantity: l.quantity,
          appliedRateSantim: l.appliedRateSantim,
          lineTotalSantim: l.lineTotalSantim,
          rateSource: l.rateSource,
        })),
      });
    }
  }

  /** Accepts storage-kit keys (verified) and old absolute URLs (kept as-is). */
  private async preparePhotos(ownerId: string, photos: string[] | undefined): Promise<Array<{ fileKey: string | null; url: string | null }>> {
    const out: Array<{ fileKey: string | null; url: string | null }> = [];
    for (const p of photos ?? []) {
      if (/^https?:\/\//i.test(p)) {
        out.push({ fileKey: null, url: p });
        continue;
      }
      if (!p.startsWith(`cargo/${ownerId}/`)) throw ApiError.badRequest('Cargo photo does not belong to this user', undefined, 'FILE_NOT_OWNED');
      try {
        await this.storage.kit.verifyUploaded(p, 'image');
      } catch (err) {
        if (err instanceof FilePolicyError) throw ApiError.unprocessable(err.message, err.code);
        logger.warn({ key: p, err: (err as Error)?.message }, 'Could not verify cargo photo; storing key anyway');
      }
      out.push({ fileKey: p, url: null });
    }
    return out;
  }

  // ================================================================= customer flows

  async create(user: AuthUser, input: CreateOrderInput) {
    const { result, req } = await this.priceOrder(input);
    const photos = await this.preparePhotos(user.id, input.cargoPhotos);

    // Old rule: a scheduled pickup closer than SCHEDULED_MIN_HOURS becomes instant.
    const withinWindow = !!input.pickupSchedule && input.pickupSchedule.getTime() - Date.now() < config.SCHEDULED_MIN_HOURS * 3_600_000;
    const isScheduled = input.scheduleType === 'scheduled' && !withinWindow;
    const pickupWindowEnd =
      isScheduled && input.pickupSchedule ? input.pickupWindowEnd ?? new Date(input.pickupSchedule.getTime() + 30 * 60_000) : null;
    const actor: ActorRef = { role: 'CUSTOMER', id: user.id };

    const order = await this.prisma.$transaction(async (tx) => {
      const created = await tx.order.create({
        data: {
          requestNo: generateRequestNo(),
          customerId: user.id,
          status: S.DRAFT,
          cargoType: input.cargoType,
          cargoDescription: input.cargoDescription ?? null,
          weightKg: input.weightKg ?? null,
          volumeM3: input.volumeM3 ?? null,
          fragile: input.fragile ?? false,
          requiresLiftgate: input.requiresLiftgate ?? false,
          truckType: input.truckType ?? null,
          deliveryUrgency: input.deliveryUrgency ?? null,
          scheduleType: isScheduled ? 'scheduled' : 'instant',
          pickupSchedule: input.pickupSchedule ?? null,
          pickupWindowEnd,
          ...(locationColumns('pickup', input.pickup) as any),
          ...(locationColumns('dropoff', input.destination) as any),
          ...this.snapshotColumns(result),
          expiresAt: new Date(Date.now() + config.QUOTE_TTL_HOURS * 3_600_000),
          photos: { create: photos },
        },
      });
      await this.transitions.initial(tx, created.id, actor);
      const quoteId = await this.quotes.record(result, { ...req, orderId: created.id }, user.id, tx);
      await this.writeSnapshot(tx, created.id, result, quoteId);
      // DRAFT -> QUOTED in the same transaction: no network call, no failure gap (design 5.7).
      await this.transitions.apply(tx, created, S.QUOTED, actor, {
        events: [{ type: 'order.created', payload: { orderId: created.id, customerId: user.id, totalSantim: result.breakdown.totalSantim, requestNo: created.requestNo } }],
      });
      return tx.order.findUniqueOrThrow({ where: { id: created.id }, include: DETAIL_INCLUDE });
    });

    await this.timers.schedule('quote-expiry', order.id, order.expiresAt!);
    if (order.scheduleType === 'scheduled' && order.pickupSchedule) {
      await this.timers.schedule('scheduled-reminder', order.id, new Date(order.pickupSchedule.getTime() - 24 * 3_600_000));
      await this.timers.schedule('scheduled-fallback', order.id, new Date(order.pickupSchedule.getTime() - config.SCHEDULED_FALLBACK_MINUTES * 60_000));
    }
    this.contracts.generateInBackground(order.id);
    return this.view(order);
  }

  async list(user: AuthUser, query: { status?: string }, page: PageParams) {
    const where: any = user.role === Roles.DRIVER ? { driverId: user.id } : { customerId: user.id };
    if (query.status) where.status = this.statusFilter(query.status);
    const [rows, total] = await Promise.all([
      this.prisma.order.findMany({ where, include: DETAIL_INCLUDE, orderBy: { createdAt: 'desc' }, skip: page.skip, take: page.take }),
      this.prisma.order.count({ where }),
    ]);
    return { items: await Promise.all(rows.map((r) => this.view(r))), total };
  }

  /** `active`, a single status, or a comma list. Old lowercase values are accepted. */
  statusFilter(raw: string): any {
    if (raw === 'active') return { in: ACTIVE_STATUSES };
    const values = raw.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
    return values.length === 1 ? values[0] : { in: values };
  }

  async load(id: string, include: any = DETAIL_INCLUDE): Promise<OrderRecord> {
    const order = await this.prisma.order.findUnique({ where: { id }, include });
    if (!order) throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
    return order as OrderRecord;
  }

  /** Owner, driver on the order, admin, or a fleet owner of the order's org (design 5.7 / 9.1). */
  assertCanRead(order: OrderRecord, user: AuthUser): void {
    if (isAdmin(user)) return;
    if (order.customerId === user.id) return;
    if (order.driverId && order.driverId === user.id) return;
    if (user.role === Roles.FLEET_OWNER && user.orgId && order.orgId === user.orgId) return;
    throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
  }

  assertOwner(order: OrderRecord, user: AuthUser): void {
    if (order.customerId !== user.id) throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
  }

  async getForUser(id: string, user: AuthUser) {
    const order = await this.load(id, { ...DETAIL_INCLUDE, history: { orderBy: { createdAt: 'asc' } } });
    this.assertCanRead(order, user);
    const view = await this.view(order);
    return { ...view, ...(await this.driverSummary(order)) };
  }

  /**
   * Driver and vehicle summary for the order detail (the old shipment view showed
   * driver name, phone, rating and plate). Read from Supply and Identity at request
   * time; the phone is shared only while the job is active. Fails soft.
   */
  private async driverSummary(order: OrderRecord): Promise<{ driver?: unknown; vehicle?: unknown }> {
    if (!order.driverId) return {};
    const active: string[] = [S.ASSIGNED, S.PICKED_UP, S.IN_TRANSIT, S.DELIVERED, S.DISPUTED];
    const [d, contact] = await Promise.all([
      this.clients.supply.get<any>(`/internal/drivers/${order.driverId}`).catch(() => null),
      active.includes(order.status)
        ? this.clients.identity.get<any>(`/internal/users/${order.driverId}/contact`).catch(() => null)
        : Promise.resolve(null),
    ]);
    if (!d && !contact) return {};
    const v = d?.activeVehicle ?? null;
    return {
      driver: {
        id: order.driverId,
        fullName: d?.fullName ?? contact?.fullName ?? null,
        phone: contact?.phone ?? null,
        ratingAvg: d?.ratingAvg ?? null,
        ratingCount: d?.ratingCount ?? null,
        completedTrips: d?.completedTrips ?? null,
      },
      vehicle: v ? { id: v.id, plateNumber: v.plateNumber, vehicleType: v.vehicleType, brand: v.brand ?? null, model: v.model ?? null } : null,
    };
  }

  async view(order: OrderRecord) {
    const keys = (order.photos ?? []).filter((p) => p.fileKey);
    if (!keys.length) return toOrderView(order);
    const urls = await Promise.all(
      (order.photos ?? []).map(async (p) => (p.url ? p.url : await this.storage.kit.presignDownload(p.fileKey!).catch(() => p.fileKey!))),
    );
    return toOrderView(order, { photoUrls: urls });
  }

  async update(id: string, user: AuthUser, input: UpdateOrderInput) {
    const order = await this.load(id);
    this.assertOwner(order, user);
    if (order.status !== S.DRAFT && order.status !== S.QUOTED) {
      throw ApiError.conflict('An order can be edited only while DRAFT or QUOTED', 'INVALID_ORDER_STATE', { status: order.status });
    }
    const current = toOrderView(order);
    const merged = {
      cargoType: input.cargoType ?? order.cargoType,
      cargoDescription: input.cargoDescription !== undefined ? input.cargoDescription : order.cargoDescription,
      weightKg: input.weightKg !== undefined ? input.weightKg : order.weightKg,
      volumeM3: input.volumeM3 !== undefined ? input.volumeM3 : order.volumeM3,
      fragile: input.fragile ?? order.fragile,
      requiresLiftgate: input.requiresLiftgate ?? order.requiresLiftgate,
      truckType: input.truckType !== undefined ? input.truckType : order.truckType,
      vehicleCategory: input.vehicleCategory !== undefined ? input.vehicleCategory : order.vehicleCategoryCode,
      items: input.items ?? (order.items ?? []).map((i) => ({ materialCategoryId: i.materialCategoryId, unitId: i.unitId, quantity: i.quantity })),
      services: input.services,
      roadCondition: input.roadCondition,
      seasonal: input.seasonal,
      discountSantim: input.discountSantim,
      vehicleCapacityKg: input.vehicleCapacityKg,
      vehicleCapacityM3: input.vehicleCapacityM3,
      pickup: input.pickup ?? { ...current.pickup, latitude: current.pickup.latitude, longitude: current.pickup.longitude },
      destination: input.destination ?? { ...current.destination, latitude: current.destination.latitude, longitude: current.destination.longitude },
    } as any;
    if (merged.items && merged.items.length === 0) merged.items = undefined;
    const { result, req } = await this.priceOrder(merged);
    const photos = input.cargoPhotos ? await this.preparePhotos(user.id, input.cargoPhotos) : null;

    const updated = await this.prisma.$transaction(async (tx) => {
      const fresh = await tx.order.findUniqueOrThrow({ where: { id } });
      if (fresh.status !== S.DRAFT && fresh.status !== S.QUOTED) throw ApiError.conflict('The order changed at the same time. Please retry.', 'ORDER_STATE_CHANGED');
      await tx.order.update({
        where: { id },
        data: {
          cargoType: merged.cargoType,
          cargoDescription: merged.cargoDescription,
          weightKg: merged.weightKg,
          volumeM3: merged.volumeM3,
          fragile: merged.fragile,
          requiresLiftgate: merged.requiresLiftgate,
          truckType: merged.truckType,
          deliveryUrgency: input.deliveryUrgency !== undefined ? input.deliveryUrgency : undefined,
          ...(input.pickup ? (locationColumns('pickup', input.pickup) as any) : {}),
          ...(input.destination ? (locationColumns('dropoff', input.destination) as any) : {}),
          ...(input.pickupSchedule ? { pickupSchedule: input.pickupSchedule } : {}),
          ...this.snapshotColumns(result),
          expiresAt: new Date(Date.now() + config.QUOTE_TTL_HOURS * 3_600_000),
        },
      });
      if (photos) {
        await tx.orderPhoto.deleteMany({ where: { orderId: id } });
        if (photos.length) await tx.orderPhoto.createMany({ data: photos.map((p) => ({ ...p, orderId: id })) });
      }
      const quoteId = await this.quotes.record(result, { ...req, orderId: id }, user.id, tx);
      await this.writeSnapshot(tx, id, result, quoteId);
      if (fresh.status === S.DRAFT) await this.transitions.apply(tx, fresh, S.QUOTED, { role: 'CUSTOMER', id: user.id });
      await tx.orderStatusHistory.create({ data: { orderId: id, fromStatus: S.QUOTED, toStatus: S.QUOTED, actorId: user.id, actorRole: 'CUSTOMER', reason: 'Order edited; new quote' } });
      return tx.order.findUniqueOrThrow({ where: { id }, include: DETAIL_INCLUDE });
    });
    await this.timers.schedule('quote-expiry', id, updated.expiresAt!);
    return this.view(updated);
  }

  /** POST /orders/:id/checkout — start payment for the quoted amount (design 6.5 step 2). */
  async checkout(id: string, user: AuthUser, idempotencyKey: string) {
    const order = await this.load(id);
    this.assertOwner(order, user);
    if (order.status !== S.QUOTED && order.status !== S.AWAITING_PAYMENT) {
      throw ApiError.conflict(`Checkout is not possible while the order is ${order.status}`, 'INVALID_ORDER_STATE', { status: order.status });
    }
    if (order.status === S.QUOTED && order.expiresAt && order.expiresAt < new Date()) {
      throw ApiError.unprocessable('The quote has expired. Edit the order to get a new quote.', 'QUOTE_EXPIRED');
    }
    const snap = toInternalSnapshot(order).quote;
    if (!snap.totalSantim) throw ApiError.unprocessable('The order has no price', 'ORDER_NOT_PRICED');
    const contact = await this.clients.identity.get<any>(`/internal/users/${user.id}/contact`).catch(() => null);
    const payment = await this.clients.payment.post<{ paymentId: string; checkoutUrl: string; txRef: string; status: string }>(
      '/internal/payments/checkout',
      {
        orderId: order.id,
        customerId: order.customerId,
        amountSantim: snap.totalSantim,
        subtotalSantim: snap.subtotalSantim,
        vatSantim: snap.vatSantim,
        platformFeeSantim: snap.platformFeeSantim,
        currency: 'ETB',
        customer: { fullName: contact?.fullName ?? null, email: contact?.email ?? null, phone: contact?.phone ?? null },
      },
      { headers: { 'Idempotency-Key': `order-checkout:${order.id}:${idempotencyKey}` } },
    );
    const checkoutAt = new Date();
    await this.prisma.$transaction(async (tx) => {
      const fresh = await tx.order.findUniqueOrThrow({ where: { id } });
      if (fresh.status === S.QUOTED) {
        await this.transitions.apply(tx, fresh, S.AWAITING_PAYMENT, { role: 'CUSTOMER', id: user.id }, { data: { paymentId: payment.paymentId, checkoutAt } });
      } else if (fresh.status === S.AWAITING_PAYMENT) {
        await tx.order.update({ where: { id }, data: { paymentId: payment.paymentId, checkoutAt } });
      }
      // Already SEARCHING (webhook beat us): nothing to change.
    });
    await this.timers.schedule('unpaid-expiry', id, new Date(checkoutAt.getTime() + config.UNPAID_TIMEOUT_MINUTES * 60_000));
    return { orderId: id, paymentId: payment.paymentId, checkoutUrl: payment.checkoutUrl, txRef: payment.txRef, status: payment.status };
  }

  /**
   * Cancel (design 5.7): free before ASSIGNED; after ASSIGNED a reason is required; after
   * pickup a cancel becomes a dispute. Paid orders go to REFUND_PENDING and Payment refunds
   * on order.cancelled { refundNeeded: true }.
   */
  async cancel(id: string, actor: ActorRef & { user?: AuthUser }, reason?: string | null) {
    const order = await this.load(id);
    if (actor.role === 'CUSTOMER' && actor.user) this.assertOwner(order, actor.user);
    const decision = decideCancel(order.status);
    if (decision.kind === 'use_dispute') {
      throw ApiError.unprocessable('The cargo is already picked up. Open a dispute instead of cancelling.', 'USE_DISPUTE', { status: order.status });
    }
    if (decision.kind === 'invalid') {
      throw ApiError.conflict(`Order cannot be cancelled while ${order.status}`, 'INVALID_ORDER_STATE', { status: order.status });
    }
    if (decision.kind === 'refund' && decision.reasonRequired && !reason) {
      throw ApiError.unprocessable('A reason is required to cancel after a driver is assigned', 'REASON_REQUIRED');
    }
    const updated = await this.prisma.$transaction(async (tx) => {
      const fresh = (await tx.order.findUniqueOrThrow({ where: { id } })) as OrderRecord;
      if (fresh.status !== order.status) throw ApiError.conflict('The order changed at the same time. Please retry.', 'ORDER_STATE_CHANGED');
      const data = { cancelledAt: new Date(), cancelReason: reason ?? null };
      const events: PendingEvent[] =
        decision.kind === 'refund'
          ? [
              { type: 'order.cancelled', payload: cancelledPayload(fresh, reason ?? null, true) },
              { type: 'order.refund_requested', payload: { orderId: fresh.id, paymentId: fresh.paymentId, amountSantim: fresh.totalSantim, reason: reason ?? 'Order cancelled' } },
            ]
          : [{ type: 'order.cancelled', payload: cancelledPayload(fresh, reason ?? null, false) }];
      await this.transitions.apply(tx, fresh, decision.to, actor, { reason: reason ?? null, data, events });
      return tx.order.findUniqueOrThrow({ where: { id }, include: DETAIL_INCLUDE });
    });
    return this.view(updated);
  }

  /** Customer confirms the pickup or delivery handover; Trip combines it with the driver's proof (design 5.9). */
  async confirm(id: string, user: AuthUser, stage: 'PICKUP' | 'DELIVERY') {
    const order = await this.load(id);
    this.assertOwner(order, user);
    const allowed: string[] = stage === 'PICKUP' ? [S.ASSIGNED] : [S.PICKED_UP, S.IN_TRANSIT];
    if (!allowed.includes(order.status)) {
      throw ApiError.conflict(`Cannot confirm ${stage.toLowerCase()} while the order is ${order.status}`, 'INVALID_ORDER_STATE', { status: order.status });
    }
    if (!order.tripId) throw ApiError.conflict('The order has no trip yet', 'NO_TRIP');
    const already = stage === 'PICKUP' ? order.customerConfirmedPickupAt : order.customerConfirmedDeliveryAt;
    if (!already) {
      await this.clients.trip.post(`/internal/trips/${order.tripId}/confirmations`, { stage, by: 'CUSTOMER', actorId: user.id });
      await this.prisma.order.update({
        where: { id },
        data: stage === 'PICKUP' ? { customerConfirmedPickupAt: new Date() } : { customerConfirmedDeliveryAt: new Date() },
      });
    }
    return this.view(await this.load(id));
  }

  /** Bounded counter-offer (design 5.7, optional). Stored for review; does not change the price. */
  async counterOffer(id: string, user: AuthUser, amountSantim: number, note?: string) {
    const order = await this.load(id);
    const isCustomer = order.customerId === user.id;
    const isDriver = user.role === Roles.DRIVER && order.driverId === user.id;
    if (!isCustomer && !isDriver) throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
    const open: string[] = isCustomer ? [S.QUOTED] : [S.ASSIGNED];
    if (!open.includes(order.status)) throw ApiError.conflict(`Counter-offers are not allowed while ${order.status}`, 'INVALID_ORDER_STATE');
    const base = order.totalSantim ?? 0;
    const bound = Math.round((base * config.COUNTER_OFFER_BOUND_BPS) / 10_000);
    if (amountSantim < base - bound || amountSantim > base + bound) {
      throw ApiError.unprocessable(`Counter-offer must be within ${config.COUNTER_OFFER_BOUND_BPS / 100}% of the quoted total`, 'COUNTER_OFFER_OUT_OF_BOUNDS', {
        minSantim: base - bound,
        maxSantim: base + bound,
      });
    }
    const pending = await this.prisma.counterOffer.count({ where: { orderId: id, proposedBy: user.id, status: 'PENDING' } });
    if (pending) throw ApiError.conflict('You already have a pending counter-offer on this order', 'COUNTER_OFFER_PENDING');
    return this.prisma.counterOffer.create({ data: { orderId: id, proposedBy: user.id, proposedByRole: user.role, amountSantim, note: note ?? null } });
  }

  /** POST /orders/:id/retry-match — search again after NO_DRIVER. */
  async retryMatch(id: string, actor: ActorRef & { user?: AuthUser }) {
    const order = await this.load(id);
    if (actor.role === 'CUSTOMER' && actor.user) this.assertOwner(order, actor.user);
    const updated = await this.prisma.$transaction(async (tx) => {
      const fresh = (await tx.order.findUniqueOrThrow({ where: { id } })) as OrderRecord;
      await this.transitions.apply(tx, fresh, S.SEARCHING, actor, {
        reason: 'Search again',
        events: [{ type: 'order.matching_requested', payload: matchingRequestedPayload(fresh) }],
      });
      return tx.order.findUniqueOrThrow({ where: { id }, include: DETAIL_INCLUDE });
    });
    return this.view(updated);
  }

  /** Old GET /shipments/active-count. */
  async activeCount(user: AuthUser): Promise<number> {
    return this.prisma.order.count({ where: { customerId: user.id, status: { in: IN_PROGRESS_STATUSES } } });
  }

  /** Old GET /shipments/:id/track: order, status history and the live trip. */
  async track(id: string, user: AuthUser) {
    const order = await this.load(id, { ...DETAIL_INCLUDE, history: { orderBy: { createdAt: 'asc' } } });
    this.assertCanRead(order, user);
    const trip = order.tripId ? await this.clients.trip.get<any>(`/internal/trips/by-order/${order.id}`).catch(() => null) : null;
    return { order: await this.view(order), trip };
  }

  /** Short-lived signed URL of the contract PDF. */
  async contractUrl(id: string, user: AuthUser) {
    const order = await this.load(id);
    this.assertCanRead(order, user);
    if (!order.contractKey) {
      this.contracts.generateInBackground(order.id);
      throw ApiError.notFound('Contract PDF is not ready yet. Try again in a moment.', 'CONTRACT_NOT_READY');
    }
    const url = await this.storage.kit.presignDownload(order.contractKey, 300);
    return { url, expiresInSeconds: 300, generatedAt: order.contractGeneratedAt?.toISOString() ?? null };
  }

  /** Pre-signed upload for cargo photos (replaces the old ImgBB upload). */
  async uploadUrl(user: AuthUser, body: { contentType: string; sizeBytes: number }) {
    try {
      return await this.storage.kit.presignUpload({ kind: 'image', prefix: 'cargo', ownerId: user.id, contentType: body.contentType, sizeBytes: body.sizeBytes });
    } catch (err) {
      if (err instanceof FilePolicyError) throw ApiError.unprocessable(err.message, err.code);
      throw err;
    }
  }

  // ================================================================= admin / fleet / internal

  async adminList(q: Record<string, any>, page: PageParams) {
    const where: any = {};
    if (q.status) where.status = this.statusFilter(q.status);
    if (q.cargoType) where.cargoType = { contains: q.cargoType, mode: 'insensitive' };
    if (q.customerId) where.customerId = q.customerId;
    if (q.driverId) where.driverId = q.driverId;
    const from = q.from ?? q.startDate;
    const to = q.to ?? q.endDate;
    if (from || to) where.createdAt = { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lte: new Date(to) } : {}) };
    const search = q.search ?? q.q;
    if (search) {
      where.OR = [
        { requestNo: { contains: search, mode: 'insensitive' } },
        { cargoDescription: { contains: search, mode: 'insensitive' } },
        { cargoType: { contains: search, mode: 'insensitive' } },
      ];
    }
    const [rows, total] = await Promise.all([
      this.prisma.order.findMany({ where, include: DETAIL_INCLUDE, orderBy: { createdAt: 'desc' }, skip: page.skip, take: page.take }),
      this.prisma.order.count({ where }),
    ]);
    return { items: rows.map((r) => toOrderView(r)), total };
  }

  /** Old admin getFreightRequestById: order + history + snapshots + counter-offers + trip and match run. */
  async adminGet(id: string) {
    const order = await this.load(id, {
      items: true,
      photos: true,
      snapshots: { orderBy: { createdAt: 'desc' } },
      history: { orderBy: { createdAt: 'asc' } },
      counterOffers: { orderBy: { createdAt: 'desc' } },
    });
    const [trip, matching] = await Promise.all([
      order.tripId ? this.clients.trip.get<any>(`/internal/trips/by-order/${id}`).catch(() => null) : Promise.resolve(null),
      this.clients.matching.get<any>(`/internal/matching/runs/${id}`).catch(() => null),
    ]);
    return {
      ...(await this.view(order)),
      quoteSnapshots: (order.snapshots ?? []).map((s) => ({ ...s, createdAt: s.createdAt.toISOString() })),
      counterOffers: (order as any).counterOffers ?? [],
      trip,
      matching,
    };
  }

  async fleetList(orgId: string, user: AuthUser, query: { status?: string }, page: PageParams) {
    if (!isAdmin(user) && !(user.role === Roles.FLEET_OWNER && user.orgId === orgId)) throw ApiError.forbidden('You can only see your own organization');
    const where: any = { orgId };
    if (query.status) where.status = this.statusFilter(query.status);
    const [rows, total] = await Promise.all([
      this.prisma.order.findMany({ where, include: DETAIL_INCLUDE, orderBy: { createdAt: 'desc' }, skip: page.skip, take: page.take }),
      this.prisma.order.count({ where }),
    ]);
    return { items: rows.map((r) => toOrderView(r)), total };
  }

  async internalSnapshot(id: string) {
    return toInternalSnapshot(await this.load(id));
  }

  async internalList(q: { ids?: string; customerId?: string; driverId?: string; orgId?: string; status?: string }, page: PageParams) {
    const where: any = {};
    if (q.ids) where.id = { in: q.ids.split(',').filter(Boolean) };
    if (q.customerId) where.customerId = q.customerId;
    if (q.driverId) where.driverId = q.driverId;
    if (q.orgId) where.orgId = q.orgId;
    if (q.status) where.status = this.statusFilter(q.status);
    const [rows, total] = await Promise.all([
      this.prisma.order.findMany({ where, include: DETAIL_INCLUDE, orderBy: { createdAt: 'desc' }, skip: page.skip, take: page.take }),
      this.prisma.order.count({ where }),
    ]);
    return { items: rows.map((r) => toInternalSnapshot(r)), total };
  }

  /**
   * Fleet assignment (design 5.6): POST /internal/orders/:id/assign with driver and truck.
   * If the order is SEARCHING, Order offers it to that driver first (order.matching_requested
   * with preferredDriverId). Before payment the preference is stored and used at payment success.
   */
  async fleetAssign(id: string, body: { driverId: string; truckId?: string | null; orgId: string }) {
    const order = await this.load(id);
    const open: string[] = [S.QUOTED, S.AWAITING_PAYMENT, S.SEARCHING, S.NO_DRIVER];
    if (!open.includes(order.status)) throw ApiError.conflict(`Order cannot be assigned while ${order.status}`, 'INVALID_ORDER_STATE', { status: order.status });
    await this.prisma.$transaction(async (tx) => {
      const fresh = (await tx.order.findUniqueOrThrow({ where: { id } })) as OrderRecord;
      await tx.order.update({ where: { id }, data: { preferredDriverId: body.driverId, preferredVehicleId: body.truckId ?? null, orgId: body.orgId } });
      const withPref = { ...fresh, preferredDriverId: body.driverId, orgId: body.orgId } as OrderRecord;
      if (fresh.status === S.SEARCHING) {
        // SEARCHING -> SEARCHING (diagram self-loop): record it and re-request matching with the preferred driver.
        await tx.orderStatusHistory.create({
          data: { orderId: id, fromStatus: S.SEARCHING, toStatus: S.SEARCHING, actorRole: 'SYSTEM', reason: `Fleet assignment: offer to driver ${body.driverId} first` },
        });
        await this.outbox.add(tx, 'order.matching_requested', matchingRequestedPayload(withPref), { aggregateId: id, aggregateType: 'order' });
      } else if (fresh.status === S.NO_DRIVER) {
        await this.transitions.apply(tx, fresh, S.SEARCHING, { role: 'ADMIN' }, {
          reason: `Fleet assignment to driver ${body.driverId}`,
          events: [{ type: 'order.matching_requested', payload: matchingRequestedPayload(withPref) }],
        });
      }
    });
    return this.internalSnapshot(id);
  }

  async stats() {
    const startOfDay = new Date();
    startOfDay.setUTCHours(0, 0, 0, 0);
    const [grouped, today, active] = await Promise.all([
      this.prisma.order.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.order.count({ where: { createdAt: { gte: startOfDay } } }),
      this.prisma.order.count({ where: { status: { in: ACTIVE_STATUSES } } }),
    ]);
    return { active, today, byStatus: Object.fromEntries(grouped.map((g) => [g.status, g._count._all])) };
  }
}
