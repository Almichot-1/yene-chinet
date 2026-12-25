import type { Trip } from '../../../generated/prisma';

/**
 * Trip view returned to apps. Keeps the flat fields the old driver/customer apps read
 * (pickupLat, dropoffAddress, cargoType, ...) next to the nested design-style objects.
 */
export function toTripView(t: Trip) {
  const pickup = { ...(t.pickupAddress as Record<string, unknown>), lat: t.pickupLat, lng: t.pickupLng };
  const dropoff = { ...(t.dropoffAddress as Record<string, unknown>), lat: t.dropoffLat, lng: t.dropoffLng };
  const cargo = (t.cargo ?? {}) as Record<string, any>;
  return {
    id: t.id,
    orderId: t.orderId,
    /** old field name kept for the apps */
    shipmentId: t.orderId,
    requestNo: t.requestNo,
    status: t.status,
    driverId: t.driverId,
    customerId: t.customerId,
    customerName: t.customerName,
    vehicleId: t.vehicleId,
    orgId: t.orgId,
    scheduleType: t.scheduleType,
    scheduledPickupAt: t.scheduledPickupAt?.toISOString() ?? null,
    pickup,
    dropoff,
    pickupLat: t.pickupLat,
    pickupLng: t.pickupLng,
    pickupAddress: (pickup as any).addressLine1 ?? (pickup as any).label ?? '',
    dropoffLat: t.dropoffLat,
    dropoffLng: t.dropoffLng,
    dropoffAddress: (dropoff as any).addressLine1 ?? (dropoff as any).label ?? '',
    cargoType: cargo.cargoType ?? null,
    cargoDescription: cargo.cargoDescription ?? null,
    weightKg: cargo.weightKg ?? null,
    volumeM3: cargo.volumeM3 ?? null,
    vehicleCategoryCode: cargo.vehicleCategoryCode ?? null,
    distanceKm: cargo.distanceKm ?? null,
    driverEarningSantim: cargo.driverEarningSantim ?? null,
    totalSantim: cargo.totalSantim ?? null,
    currency: 'ETB',
    startedAt: t.startedAt?.toISOString() ?? null,
    arrivedPickupAt: t.arrivedPickupAt?.toISOString() ?? null,
    arrivalGpsUnverified: t.arrivalGpsUnverified,
    pickedUpAt: t.pickedUpAt?.toISOString() ?? null,
    pickupConfirmedAt: t.pickupConfirmedAt?.toISOString() ?? null,
    pickupAutoConfirmed: t.pickupAutoConfirmed,
    awaitingPickupConfirmation: t.status === 'PICKED_UP' && !t.pickupConfirmedAt,
    inTransitAt: t.inTransitAt?.toISOString() ?? null,
    arrivedDropoffAt: t.arrivedDropoffAt?.toISOString() ?? null,
    deliveryProofAt: t.deliveryProofAt?.toISOString() ?? null,
    deliveryConfirmedAt: t.deliveryConfirmedAt?.toISOString() ?? null,
    deliveryAutoConfirmed: t.deliveryAutoConfirmed,
    awaitingDeliveryConfirmation: !!t.deliveryProofAt && t.status !== 'DELIVERED' && !t.deliveryConfirmedAt,
    /** old field: the customer accepted the delivery */
    customerConfirmed: !!t.deliveryConfirmedAt,
    deliveredAt: t.deliveredAt?.toISOString() ?? null,
    completedAt: t.deliveredAt?.toISOString() ?? null,
    receiverName: t.receiverName,
    cancelledAt: t.cancelledAt?.toISOString() ?? null,
    cancelledBy: t.cancelledBy,
    cancelReason: t.cancelReason,
    failedAt: t.failedAt?.toISOString() ?? null,
    failReason: t.failReason,
    lastLocation: t.lastLat != null && t.lastLng != null ? { lat: t.lastLat, lng: t.lastLng, at: t.lastLocationAt?.toISOString() ?? null } : null,
    etaMinutes: t.etaMinutes,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  };
}

export type TripView = ReturnType<typeof toTripView>;
