import type { Order, OrderItem, OrderPhoto, OrderStatusHistory, QuoteSnapshot } from '../../../generated/prisma';

export type OrderRecord = Order & {
  items?: OrderItem[];
  photos?: OrderPhoto[];
  history?: OrderStatusHistory[];
  snapshots?: QuoteSnapshot[];
};

const point = (o: Order, side: 'pickup' | 'dropoff') => {
  const p = side === 'pickup';
  return {
    label: p ? o.pickupLabel : o.dropoffLabel,
    addressLine1: p ? o.pickupAddressLine1 : o.dropoffAddressLine1,
    addressLine2: p ? o.pickupAddressLine2 : o.dropoffAddressLine2,
    city: p ? o.pickupCity : o.dropoffCity,
    region: p ? o.pickupRegion : o.dropoffRegion,
    country: p ? o.pickupCountry : o.dropoffCountry,
    postalCode: p ? o.pickupPostalCode : o.dropoffPostalCode,
    latitude: p ? o.pickupLat : o.dropoffLat,
    longitude: p ? o.pickupLng : o.dropoffLng,
    lat: p ? o.pickupLat : o.dropoffLat,
    lng: p ? o.pickupLng : o.dropoffLng,
  };
};

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

/**
 * API view of an order. Field names follow the old shipment view where they still make
 * sense (pickup / destination, cargoPhotos, scheduleType) so the apps change little.
 * Money is santim.
 */
export function toOrderView(o: OrderRecord, opts: { photoUrls?: string[] } = {}) {
  const current = o.snapshots?.find((s) => s.isCurrent) ?? null;
  return {
    id: o.id,
    requestNo: o.requestNo,
    customerId: o.customerId,
    status: o.status,
    cargoType: o.cargoType,
    cargoDescription: o.cargoDescription,
    weightKg: o.weightKg,
    volumeM3: o.volumeM3,
    fragile: o.fragile,
    requiresLiftgate: o.requiresLiftgate,
    truckType: o.truckType,
    vehicleCategoryCode: o.vehicleCategoryCode,
    vehicleCategoryId: o.vehicleCategoryId,
    deliveryUrgency: o.deliveryUrgency,
    scheduleType: o.scheduleType,
    pickupSchedule: iso(o.pickupSchedule),
    scheduledAt: o.scheduleType === 'scheduled' ? iso(o.pickupSchedule) : null,
    pickupWindowEnd: iso(o.pickupWindowEnd),
    pickup: point(o, 'pickup'),
    destination: point(o, 'dropoff'),
    dropoff: point(o, 'dropoff'),
    distanceKm: o.distanceKm,
    distanceEstimated: o.distanceEstimated,
    currency: o.currency,
    subtotalSantim: o.subtotalSantim,
    vatSantim: o.vatSantim,
    platformFeeSantim: o.platformFeeSantim,
    roundingSantim: o.roundingSantim,
    totalSantim: o.totalSantim,
    catalogVersion: o.catalogVersion,
    quote: current
      ? {
          id: current.quoteId,
          snapshotId: current.id,
          catalogVersion: current.catalogVersion,
          currency: current.currency,
          subtotalSantim: current.subtotalSantim,
          vatSantim: current.vatSantim,
          platformFeeSantim: current.platformFeeSantim,
          roundingSantim: current.roundingSantim,
          totalSantim: current.totalSantim,
          breakdown: current.breakdown,
        }
      : null,
    items: (o.items ?? []).map((i) => ({
      materialCategoryId: i.materialCategoryId,
      unitId: i.unitId,
      quantity: i.quantity,
      appliedRateSantim: i.appliedRateSantim,
      lineTotalSantim: i.lineTotalSantim,
      rateSource: i.rateSource,
    })),
    cargoPhotos: opts.photoUrls ?? (o.photos ?? []).map((p) => p.url ?? p.fileKey ?? ''),
    paymentId: o.paymentId,
    paid: o.paid,
    driverId: o.driverId,
    vehicleId: o.vehicleId,
    tripId: o.tripId,
    orgId: o.orgId,
    disputeId: o.disputeId,
    customerConfirmedPickupAt: iso(o.customerConfirmedPickupAt),
    customerConfirmedDeliveryAt: iso(o.customerConfirmedDeliveryAt),
    /** old field name used by the customer app */
    customerConfirmedAt: iso(o.customerConfirmedDeliveryAt),
    assignedAt: iso(o.assignedAt),
    pickedUpAt: iso(o.pickedUpAt),
    deliveredAt: iso(o.deliveredAt),
    completedAt: iso(o.completedAt),
    cancelledAt: iso(o.cancelledAt),
    cancelReason: o.cancelReason,
    expiresAt: iso(o.expiresAt),
    contractAvailable: !!o.contractKey,
    createdAt: o.createdAt.toISOString(),
    updatedAt: o.updatedAt.toISOString(),
    ...(o.history
      ? {
          statusHistory: o.history.map((h) => ({
            from: h.fromStatus,
            to: h.toStatus,
            actorId: h.actorId,
            actorRole: h.actorRole,
            reason: h.reason,
            at: h.createdAt.toISOString(),
          })),
        }
      : {}),
  };
}

export type OrderView = ReturnType<typeof toOrderView>;

/** Snapshot for other services (GET /internal/orders/:id, CONVENTIONS 7). */
export function toInternalSnapshot(o: OrderRecord) {
  const current = o.snapshots?.find((s) => s.isCurrent) ?? null;
  const p = point(o, 'pickup');
  const d = point(o, 'dropoff');
  const pt = (x: ReturnType<typeof point>) => ({ lat: x.lat, lng: x.lng, label: x.label, addressLine1: x.addressLine1, city: x.city, region: x.region });
  return {
    id: o.id,
    requestNo: o.requestNo,
    customerId: o.customerId,
    status: o.status,
    scheduleType: o.scheduleType,
    pickupSchedule: iso(o.pickupSchedule),
    pickup: pt(p),
    dropoff: pt(d),
    cargoType: o.cargoType,
    cargoDescription: o.cargoDescription,
    weightKg: o.weightKg,
    volumeM3: o.volumeM3,
    fragile: o.fragile,
    vehicleCategoryCode: o.vehicleCategoryCode,
    distanceKm: o.distanceKm,
    // For other services the ETB rounding (design 5.7 rule 8) is folded into the platform
    // fee, so subtotal + vat + platformFee === total always holds (payment ledger split).
    quote: {
      subtotalSantim: current?.subtotalSantim ?? o.subtotalSantim ?? 0,
      vatSantim: current?.vatSantim ?? o.vatSantim ?? 0,
      platformFeeSantim:
        (current?.platformFeeSantim ?? o.platformFeeSantim ?? 0) + (current?.roundingSantim ?? o.roundingSantim ?? 0),
      /** informational: already included in platformFeeSantim */
      roundingSantim: current?.roundingSantim ?? o.roundingSantim ?? 0,
      totalSantim: current?.totalSantim ?? o.totalSantim ?? 0,
      currency: o.currency,
      catalogVersion: current?.catalogVersion ?? o.catalogVersion ?? 0,
      lines: (current?.breakdown as any)?.items ?? [],
    },
    driverId: o.driverId,
    vehicleId: o.vehicleId,
    tripId: o.tripId,
    orgId: o.orgId,
    paymentId: o.paymentId,
    paid: o.paid,
    deliveredAt: iso(o.deliveredAt),
    createdAt: o.createdAt.toISOString(),
    updatedAt: o.updatedAt.toISOString(),
  };
}
