import { haversineKm } from '@yc/contracts';
import type { OrderSnapshot } from '../../infra/ports';
import type { OfferRecord, RunRecord } from './repository';

export interface OfferPlaceView {
  label: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  region: string | null;
  lat: number;
  lng: number;
}

export interface OfferView {
  id: string;
  orderId: string;
  driverId: string;
  status: string;
  priceSantim: number | null;
  currency: string;
  /** Driver -> pickup approach distance (old distanceMeters). */
  distanceToPickupMeters: number;
  etaSeconds: number;
  score: number;
  expiresAt: string;
  respondedAt: string | null;
  createdAt: string;
  batch: number;
  order: {
    id: string;
    requestNo: string | null;
    pickup: OfferPlaceView | null;
    dropoff: OfferPlaceView | null;
    /** Pickup -> dropoff route distance (km), straight-line if the order gave none. */
    routeDistanceKm: number | null;
    cargoType: string | null;
    cargoDescription: string | null;
    weightKg: number | null;
    volumeM3: number | null;
    vehicleCategoryCode: string | null;
    scheduleType: string | null;
    pickupSchedule: string | null;
  };
}

/**
 * Before acceptance the exact pickup/dropoff is hidden (old behaviour: coordinates
 * rounded to 2 decimals, ~1 km).
 */
const roundIf = (v: number | undefined | null, hide: boolean): number => {
  if (v == null || !Number.isFinite(v)) return 0;
  return hide ? Math.round(v * 100) / 100 : v;
};

function place(p: OrderSnapshot['pickup'] | undefined, hide: boolean, fallback?: { lat: number | null; lng: number | null }): OfferPlaceView | null {
  if (!p && (!fallback || fallback.lat == null || fallback.lng == null)) return null;
  return {
    label: p?.label ?? null,
    addressLine1: p?.addressLine1 ?? null,
    addressLine2: hide ? null : p?.addressLine2 ?? null,
    city: p?.city ?? null,
    region: p?.region ?? null,
    lat: roundIf(p?.lat ?? fallback?.lat, hide),
    lng: roundIf(p?.lng ?? fallback?.lng, hide),
  };
}

export function toOfferView(offer: OfferRecord, run: RunRecord | undefined | null): OfferView {
  const snap = (run?.orderSnapshot ?? null) as Partial<OrderSnapshot> | null;
  const hide = offer.status !== 'ACCEPTED';
  const pickup = place(snap?.pickup, hide, run ? { lat: run.pickupLat, lng: run.pickupLng } : undefined);
  const dropoff = place(snap?.dropoff, hide, run ? { lat: run.dropoffLat, lng: run.dropoffLng } : undefined);
  let routeDistanceKm: number | null = snap?.distanceKm ?? null;
  if (routeDistanceKm == null && run && run.dropoffLat != null && run.dropoffLng != null) {
    routeDistanceKm = Math.round(haversineKm({ lat: run.pickupLat, lng: run.pickupLng }, { lat: run.dropoffLat, lng: run.dropoffLng }) * 10) / 10;
  }
  return {
    id: offer.id,
    orderId: offer.orderId,
    driverId: offer.driverId,
    status: offer.status,
    priceSantim: offer.priceSantim,
    currency: offer.currency,
    distanceToPickupMeters: offer.distanceToPickupMeters,
    etaSeconds: offer.etaSeconds,
    score: Math.round(offer.score * 1000) / 1000,
    expiresAt: offer.expiresAt.toISOString(),
    respondedAt: offer.respondedAt?.toISOString() ?? null,
    createdAt: offer.createdAt.toISOString(),
    batch: offer.batch,
    order: {
      id: offer.orderId,
      requestNo: snap?.requestNo ?? null,
      pickup,
      dropoff,
      routeDistanceKm,
      cargoType: snap?.cargoType ?? null,
      cargoDescription: snap?.cargoDescription ?? null,
      weightKg: snap?.weightKg ?? run?.weightKg ?? null,
      volumeM3: snap?.volumeM3 ?? run?.volumeM3 ?? null,
      vehicleCategoryCode: snap?.vehicleCategoryCode ?? run?.vehicleCategory ?? null,
      scheduleType: snap?.scheduleType ?? null,
      pickupSchedule: snap?.pickupSchedule ?? null,
    },
  };
}

/** Old status filter values from the driver app (pending/accepted/rejected...) -> design values. */
export function mapStatusFilter(raw?: string | null): string[] | null {
  if (!raw) return null;
  const map: Record<string, string[]> = {
    pending: ['PENDING'],
    candidate: ['PENDING'],
    sent: ['PENDING'],
    viewed: ['PENDING'],
    accepted: ['ACCEPTED'],
    fulfilled: ['ACCEPTED'],
    rejected: ['REJECTED'],
    expired: ['EXPIRED'],
    withdrawn: ['CANCELLED'],
    cancelled: ['CANCELLED'],
    active: ['PENDING'],
    history: ['ACCEPTED', 'REJECTED', 'EXPIRED', 'CANCELLED'],
  };
  const out = new Set<string>();
  for (const part of raw.split(',').map((s) => s.trim()).filter(Boolean)) {
    const upper = part.toUpperCase();
    if (['PENDING', 'ACCEPTED', 'REJECTED', 'EXPIRED', 'CANCELLED'].includes(upper)) out.add(upper);
    else for (const s of map[part.toLowerCase()] ?? []) out.add(s);
  }
  return out.size ? [...out] : null;
}
