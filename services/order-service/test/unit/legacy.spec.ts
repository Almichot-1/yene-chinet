import { legacyFreightSantim, legacyQuote } from '../../src/modules/pricing/engine/legacy';

describe('Legacy estimate parity (old tests/pricing.legacy-parity.test.ts)', () => {
  it('keeps the frozen formula: 500 + 1000*4.5 + 2*850 + 300 + 250 = 7,250 ETB', () => {
    expect(legacyFreightSantim({ weightKg: 1000, volumeM3: 2, fragile: true, requiresLiftgate: true })).toBe(725000);
  });
  it('ignores missing optional fields (500 ETB)', () => {
    expect(legacyFreightSantim({})).toBe(50000);
  });
  it('total = base + 15% VAT + 5% service fee = 8,700 ETB', () => {
    const q = legacyQuote({ weightKg: 1000, volumeM3: 2, fragile: true, requiresLiftgate: true });
    expect(q.breakdown.platformFeeSantim).toBe(36250);
    expect(q.breakdown.vatSantim).toBe(108750);
    expect(q.breakdown.totalSantim).toBe(870000);
    expect(q.legacy).toBe(true);
  });
});
