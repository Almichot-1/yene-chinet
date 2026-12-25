import { computeEligibility, vehicleFits, vehicleIsVerified, acceptanceRate } from '../../src/modules/driver/eligibility';

const vehicle = { id: 'v1', status: 'ACTIVE', verificationStatus: 'VERIFIED', vehicleType: 'MEDIUM_TRUCK', vehicleCategoryCode: null, capacityKg: 5000, capacityM3: 20, insuranceExpiry: null as Date | null };
const goodDocs = [
  { type: 'NATIONAL_ID', status: 'APPROVED' },
  { type: 'DRIVER_LICENSE', status: 'APPROVED' },
  { type: 'VEHICLE_REGISTRATION', status: 'APPROVED', vehicleId: 'v1' },
  { type: 'VEHICLE_INSURANCE', status: 'APPROVED', vehicleId: 'v1' },
];
const driver = (over: any = {}) => ({ approvalStatus: 'VERIFIED', activeDispute: false, activeVehicle: { ...vehicle }, documents: goodDocs, ...over });

describe('computeEligibility (old syncDriverEligibility rules)', () => {
  it('is eligible when verified with approved identity, licence and vehicle docs', () => {
    const r = computeEligibility(driver());
    expect(r.eligible).toBe(true);
    expect(r.missingRequirements).toEqual([]);
  });
  it('requires VERIFIED approval status', () => {
    expect(computeEligibility(driver({ approvalStatus: 'PENDING' })).missingRequirements).toContain('Driver not verified');
  });
  it('requires national id and licence approved', () => {
    const r = computeEligibility(driver({ documents: goodDocs.filter((d) => d.type !== 'DRIVER_LICENSE') }));
    expect(r.eligible).toBe(false);
    expect(r.hasDriversLicense).toBe(false);
  });
  it('accepts ownership or inspection instead of registration (old rule)', () => {
    const docs = goodDocs.map((d) => (d.type === 'VEHICLE_REGISTRATION' ? { ...d, type: 'VEHICLE_INSPECTION' } : d));
    expect(computeEligibility(driver({ documents: docs })).hasOwnershipDoc).toBe(true);
  });
  it('rejects expired insurance and vehicles that are not verified', () => {
    const past = new Date(Date.now() - 86_400_000);
    expect(computeEligibility(driver({ activeVehicle: { ...vehicle, insuranceExpiry: past } })).insuranceValid).toBe(false);
    expect(computeEligibility(driver({ activeVehicle: { ...vehicle, verificationStatus: 'PENDING' } })).eligible).toBe(false);
  });
  it('rejects drivers without a vehicle or with an active dispute', () => {
    expect(computeEligibility(driver({ activeVehicle: null })).missingRequirements).toContain('No active vehicle assigned');
    expect(computeEligibility(driver({ activeDispute: true })).eligible).toBe(false);
  });
  it('vehicle documents only count for their own vehicle', () => {
    const docs = goodDocs.map((d) => (d.type.startsWith('VEHICLE') ? { ...d, vehicleId: 'other' } : d));
    expect(vehicleIsVerified(docs, 'v1')).toBe(false);
    expect(vehicleIsVerified(goodDocs, 'v1')).toBe(true);
  });
});

describe('vehicleFits (old evaluateVehicleCompatibility)', () => {
  it('checks weight and volume capacity', () => {
    expect(vehicleFits(vehicle, { weightKg: 6000 })).toEqual({ fits: false, reason: 'capacity_weight' });
    expect(vehicleFits(vehicle, { volumeM3: 25 })).toEqual({ fits: false, reason: 'capacity_volume' });
    expect(vehicleFits(vehicle, { weightKg: 1000, volumeM3: 10 }).fits).toBe(true);
  });
  it('uses the legacy vehicle type when the vehicle has no catalog code', () => {
    expect(vehicleFits(vehicle, { vehicleCategory: 'ISUZU' }).fits).toBe(true);
    expect(vehicleFits(vehicle, { vehicleCategory: 'PICKUP' }).reason).toBe('vehicle_category');
  });
  it('compares catalog codes when present and rejects inactive vehicles', () => {
    expect(vehicleFits({ ...vehicle, vehicleCategoryCode: 'ISUZU' }, { vehicleCategory: 'isuzu' }).fits).toBe(true);
    expect(vehicleFits({ ...vehicle, status: 'MAINTENANCE' }, {}).reason).toBe('vehicle_inactive');
    expect(vehicleFits(null, {}).reason).toBe('no_active_vehicle');
  });
  it('computes acceptance rate like the old admin analytics', () => {
    expect(acceptanceRate(3, 4)).toBe(75);
    expect(acceptanceRate(0, 0)).toBe(0);
  });
});
