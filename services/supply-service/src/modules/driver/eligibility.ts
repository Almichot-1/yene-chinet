/**
 * Pure eligibility rules, ported from the old backend:
 * - services/driver.service.ts syncDriverEligibility / getDriverEligibilityStatus
 * - driver-matching-engine/engine/hard-filter.ts and vehicle-compatibility.ts
 *
 * Design 5.5: "A driver can be matched only if: KYC approved, vehicle verified,
 * online, not locked, not on an active trip."
 */
import { CATEGORY_TO_VEHICLE_TYPE } from '../../common/enums';

export interface EligibilityDoc {
  type: string;
  status: string;
  vehicleId?: string | null;
  expiresAt?: Date | null;
}

export interface EligibilityVehicle {
  id: string;
  status: string;
  verificationStatus: string;
  insuranceExpiry?: Date | null;
  vehicleType: string;
  vehicleCategoryCode?: string | null;
  capacityKg: number;
  capacityM3?: number | null;
}

export interface EligibilityDriver {
  approvalStatus: string;
  activeDispute: boolean;
  activeVehicle: EligibilityVehicle | null;
  documents: EligibilityDoc[];
  insuranceExpiry?: Date | null;
}

export interface EligibilityResult {
  eligible: boolean;
  isVerified: boolean;
  hasNationalId: boolean;
  hasDriversLicense: boolean;
  hasActiveVehicle: boolean;
  vehicleVerified: boolean;
  hasInsuranceDoc: boolean;
  hasOwnershipDoc: boolean;
  insuranceValid: boolean;
  activeDispute: boolean;
  missingRequirements: string[];
}

const approved = (docs: EligibilityDoc[], type: string, vehicleId?: string | null, now = new Date()) =>
  docs.some(
    (d) =>
      d.type === type &&
      d.status === 'APPROVED' &&
      (vehicleId === undefined || d.vehicleId === vehicleId) &&
      (!d.expiresAt || d.expiresAt >= now),
  );

/** Vehicle documents rule (old): insurance AND (ownership | registration | inspection) approved. */
export function vehicleDocsApproved(docs: EligibilityDoc[], vehicleId: string, now = new Date()): { insurance: boolean; ownership: boolean } {
  return {
    insurance: approved(docs, 'VEHICLE_INSURANCE', vehicleId, now),
    ownership:
      approved(docs, 'VEHICLE_REGISTRATION', vehicleId, now) ||
      approved(docs, 'VEHICLE_OWNERSHIP', vehicleId, now) ||
      approved(docs, 'VEHICLE_INSPECTION', vehicleId, now),
  };
}

/** Static eligibility (stored in drivers.is_eligible_for_matching). Online/lock/trip are checked live. */
export function computeEligibility(driver: EligibilityDriver, now = new Date()): EligibilityResult {
  const missing: string[] = [];
  const isVerified = driver.approvalStatus === 'VERIFIED';
  if (!isVerified) missing.push('Driver not verified');
  const hasNationalId = approved(driver.documents, 'NATIONAL_ID', undefined, now);
  const hasDriversLicense = approved(driver.documents, 'DRIVER_LICENSE', undefined, now);
  if (!hasNationalId) missing.push('Missing approved National ID document');
  if (!hasDriversLicense) missing.push('Missing approved Driver License document');

  const v = driver.activeVehicle;
  const hasActiveVehicle = !!v && v.status === 'ACTIVE';
  if (!v) missing.push('No active vehicle assigned');
  else if (v.status !== 'ACTIVE') missing.push(`Active vehicle is ${v.status}`);

  const vd = v ? vehicleDocsApproved(driver.documents, v.id, now) : { insurance: false, ownership: false };
  if (v && !vd.insurance) missing.push('Vehicle missing approved Insurance document');
  if (v && !vd.ownership) missing.push('Vehicle missing approved Ownership/Registration document');

  const vehicleVerified = !!v && v.verificationStatus === 'VERIFIED';
  if (v && !vehicleVerified) missing.push('Vehicle not verified');

  const expiry = v?.insuranceExpiry ?? driver.insuranceExpiry ?? null;
  const insuranceValid = !expiry || expiry >= now;
  if (!insuranceValid) missing.push('Vehicle insurance has expired');
  if (driver.activeDispute) missing.push('Driver has an active dispute');

  return {
    eligible: missing.length === 0,
    isVerified,
    hasNationalId,
    hasDriversLicense,
    hasActiveVehicle,
    vehicleVerified,
    hasInsuranceDoc: vd.insurance,
    hasOwnershipDoc: vd.ownership,
    insuranceValid,
    activeDispute: driver.activeDispute,
    missingRequirements: missing,
  };
}

/** A vehicle is verified when its registration (or ownership/inspection) and insurance are approved. */
export function vehicleIsVerified(docs: EligibilityDoc[], vehicleId: string, now = new Date()): boolean {
  const vd = vehicleDocsApproved(docs, vehicleId, now);
  return vd.insurance && vd.ownership;
}

export type FitReason = 'no_active_vehicle' | 'vehicle_inactive' | 'capacity_weight' | 'capacity_volume' | 'vehicle_category';

/** Ported from old evaluateVehicleCompatibility; the category is a catalog code (e.g. PICKUP, ISUZU). */
export function vehicleFits(
  vehicle: Pick<EligibilityVehicle, 'status' | 'vehicleType' | 'vehicleCategoryCode' | 'capacityKg' | 'capacityM3'> | null,
  req: { weightKg?: number | null; volumeM3?: number | null; vehicleCategory?: string | null },
): { fits: boolean; reason?: FitReason } {
  if (!vehicle) return { fits: false, reason: 'no_active_vehicle' };
  if (vehicle.status !== 'ACTIVE') return { fits: false, reason: 'vehicle_inactive' };
  const w = req.weightKg ?? 0;
  if (w > 0 && (vehicle.capacityKg ?? 0) < w) return { fits: false, reason: 'capacity_weight' };
  const vol = req.volumeM3 ?? 0;
  if (vol > 0 && vehicle.capacityM3 != null && vehicle.capacityM3 < vol) return { fits: false, reason: 'capacity_volume' };
  if (req.vehicleCategory) {
    const wanted = req.vehicleCategory.toUpperCase();
    if (vehicle.vehicleCategoryCode) {
      if (vehicle.vehicleCategoryCode.toUpperCase() !== wanted) return { fits: false, reason: 'vehicle_category' };
    } else {
      // Legacy vehicles without a catalog code: the legacy vehicle type stays authoritative.
      const legacy = CATEGORY_TO_VEHICLE_TYPE[wanted] ?? wanted;
      if (vehicle.vehicleType !== legacy) return { fits: false, reason: 'vehicle_category' };
    }
  }
  return { fits: true };
}

/** Old admin analytics rule. */
export const acceptanceRate = (accepted: number, offered: number): number =>
  offered > 0 ? Number(((accepted / offered) * 100).toFixed(1)) : 0;
