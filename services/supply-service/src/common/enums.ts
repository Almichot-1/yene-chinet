import { z } from 'zod';

/** Document types (old enums mapped to upper case). */
export const DOC_TYPES = [
  'NATIONAL_ID', 'DRIVER_LICENSE', 'VEHICLE_REGISTRATION', 'VEHICLE_OWNERSHIP', 'VEHICLE_INSPECTION', 'VEHICLE_INSURANCE', 'PROFILE_PHOTO', 'OTHER',
] as const;
export type DocType = (typeof DOC_TYPES)[number];

const LEGACY_DOC: Record<string, DocType> = {
  national_id: 'NATIONAL_ID',
  driver_license: 'DRIVER_LICENSE',
  vehicle_registration: 'VEHICLE_REGISTRATION',
  registration: 'VEHICLE_REGISTRATION',
  ownership: 'VEHICLE_OWNERSHIP',
  inspection: 'VEHICLE_INSPECTION',
  insurance: 'VEHICLE_INSURANCE',
  cargo_photo: 'OTHER',
  other: 'OTHER',
};

export const docTypeSchema = z.preprocess(
  (v) => (typeof v === 'string' ? LEGACY_DOC[v] ?? v.toUpperCase() : v),
  z.enum(DOC_TYPES),
);

export const VEHICLE_DOC_TYPES: DocType[] = ['VEHICLE_REGISTRATION', 'VEHICLE_OWNERSHIP', 'VEHICLE_INSPECTION', 'VEHICLE_INSURANCE'];
export const isVehicleDoc = (t: string) => VEHICLE_DOC_TYPES.includes(t as DocType);

export const sideSchema = z.preprocess((v) => (typeof v === 'string' ? v.toUpperCase() : v), z.enum(['FRONT', 'BACK', 'SINGLE'])).default('SINGLE');

export const VEHICLE_TYPES = ['PICKUP', 'MINI_TRUCK', 'MEDIUM_TRUCK', 'HEAVY_TRUCK'] as const;
/** Catalog category codes used by the old apps -> legacy vehicle type (ported from old vehicle.service). */
export const CATEGORY_TO_VEHICLE_TYPE: Record<string, (typeof VEHICLE_TYPES)[number]> = {
  PICKUP: 'PICKUP',
  VAN: 'MINI_TRUCK',
  MINI_TRUCK: 'MINI_TRUCK',
  ISUZU: 'MEDIUM_TRUCK',
  MEDIUM_TRUCK: 'MEDIUM_TRUCK',
  SINO_TRUCK: 'HEAVY_TRUCK',
  HEAVY_TRUCK: 'HEAVY_TRUCK',
};

export const VEHICLE_STATUSES = ['ACTIVE', 'INACTIVE', 'MAINTENANCE', 'RETIRED'] as const;
export const vehicleStatusSchema = z.preprocess((v) => (typeof v === 'string' ? v.toUpperCase() : v), z.enum(VEHICLE_STATUSES));

export const APPROVAL_STATUSES = ['PENDING', 'VERIFIED', 'REJECTED', 'SUSPENDED'] as const;
export const approvalStatusSchema = z.preprocess((v) => (typeof v === 'string' ? v.toUpperCase() : v), z.enum(APPROVAL_STATUSES));

export const slotOf = (driverId: string, vehicleId: string | null | undefined, type: string, side: string) =>
  `${driverId}:${vehicleId ?? '-'}:${type}:${side}`;
