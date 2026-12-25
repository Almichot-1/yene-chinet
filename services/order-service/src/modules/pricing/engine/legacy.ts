import { percentOf, roundToWholeEtb } from '@yc/contracts';
import type { CatalogRules, QuoteResult } from '../pricing.types';
import { DEFAULT_RULES } from '../pricing.types';

/**
 * The old no-items estimate (old shipment.service.ts `estimatePrice`, frozen by the old
 * legacy-parity test): 500 ETB base + 4.5 ETB/kg + 850 ETB/m3 + 300 fragile + 250 liftgate.
 * Used when an order or quote has no catalog items (old POST /shipments/estimate-price).
 */
export interface LegacyEstimateInput {
  weightKg?: number | null;
  volumeM3?: number | null;
  fragile?: boolean | null;
  requiresLiftgate?: boolean | null;
}

export const LEGACY_BASE_SANTIM = 50_000;
export const LEGACY_PER_KG_SANTIM = 450;
export const LEGACY_PER_M3_SANTIM = 85_000;
export const LEGACY_FRAGILE_SANTIM = 30_000;
export const LEGACY_LIFTGATE_SANTIM = 25_000;

export const legacyFreightSantim = (input: LegacyEstimateInput): number =>
  LEGACY_BASE_SANTIM +
  Math.round((input.weightKg ?? 0) * LEGACY_PER_KG_SANTIM) +
  Math.round((input.volumeM3 ?? 0) * LEGACY_PER_M3_SANTIM) +
  (input.fragile ? LEGACY_FRAGILE_SANTIM : 0) +
  (input.requiresLiftgate ? LEGACY_LIFTGATE_SANTIM : 0);

export const legacyQuote = (
  input: LegacyEstimateInput & { distanceKm?: number | null },
  rules: Pick<CatalogRules, 'vatBps' | 'platformFeeBps'> = DEFAULT_RULES,
  version = 0,
  versionId: string | null = null,
): QuoteResult => {
  const subtotalSantim = legacyFreightSantim(input);
  const vatSantim = percentOf(subtotalSantim, rules.vatBps);
  const platformFeeSantim = percentOf(subtotalSantim, rules.platformFeeBps);
  const exact = subtotalSantim + vatSantim + platformFeeSantim;
  const totalSantim = roundToWholeEtb(exact);
  return {
    status: 'OK',
    currency: 'ETB',
    pricingVersion: version,
    pricingVersionId: versionId,
    vehicleCategory: null,
    distanceKm: Math.max(0, input.distanceKm ?? 0),
    distanceEstimated: false,
    breakdown: {
      baseSantim: subtotalSantim,
      distanceSantim: 0,
      items: [],
      itemsSantim: 0,
      servicesSantim: 0,
      adjustmentsSantim: 0,
      seasonalSantim: 0,
      discountsSantim: 0,
      subtotalSantim,
      minimumApplied: false,
      vatSantim,
      platformFeeSantim,
      roundingSantim: totalSantim - exact,
      totalSantim,
    },
    capacity: null,
    warnings: ['Estimated with the legacy weight/volume formula; add catalog items for an exact quote.'],
    confidence: 'LOW',
    legacy: true,
  };
};
