import { parseSettingsUpdate } from '../../src/modules/back-office/settings.policy';

describe('parseSettingsUpdate', () => {
  it('accepts valid keys and feature flags', () => {
    expect(parseSettingsUpdate({ maxMatchingRadiusKm: 20, otpExpiryMinutes: 10, featureFlags: { scheduledShipments: true } })).toEqual({
      settings: { maxMatchingRadiusKm: 20, otpExpiryMinutes: 10 },
      featureFlags: { scheduledShipments: true },
    });
  });
  it('converts the old ETB cancellation penalty to santim', () => {
    expect(parseSettingsUpdate({ driverCancellationPenalty: 50 }).settings).toEqual({ driverCancellationPenaltySantim: 5000 });
  });
  it('ignores pricing keys that moved to the catalog', () => {
    expect(parseSettingsUpdate({ baseFare: 150, otpExpiryMinutes: 5 }).settings).toEqual({ otpExpiryMinutes: 5 });
  });
  it('rejects unknown keys, out-of-range values and bad flags with 400', () => {
    expect(() => parseSettingsUpdate({ hackMe: 1 })).toThrow(expect.objectContaining({ status: 400 }));
    expect(() => parseSettingsUpdate({ platformServiceFeePercentage: 150 })).toThrow(expect.objectContaining({ status: 400 }));
    expect(() => parseSettingsUpdate({ otpExpiryMinutes: 2.5 })).toThrow(expect.objectContaining({ status: 400 }));
    expect(() => parseSettingsUpdate({ featureFlags: { x: 'yes' } })).toThrow(expect.objectContaining({ status: 400 }));
    expect(() => parseSettingsUpdate({})).toThrow(expect.objectContaining({ status: 400 }));
    expect(() => parseSettingsUpdate([])).toThrow(expect.objectContaining({ status: 400 }));
  });
});
