import type { CatalogMaterial, CatalogRate, CatalogSnapshot, QuoteItemInput, RateSourceCode } from '../pricing.types';

/**
 * 4-step rate inheritance (ported unchanged from the old rate-resolver.service.ts):
 *   own material + vehicle -> own material, all vehicles ->
 *   parent category + vehicle -> parent category, all vehicles.
 * Quantity tiers: the band with the highest matching minimum applies to the whole quantity.
 */
export interface ResolvedRate {
  rateSantim: number;
  source: RateSourceCode;
  rateId: string;
}

interface RateCandidate {
  materialCategoryId: string;
  vehicleCategoryId: string | null;
  source: RateSourceCode;
}

const isEffectiveAt = (rate: CatalogRate, now: number): boolean => {
  if (!rate.isActive) return false;
  const from = new Date(rate.effectiveFrom).getTime();
  if (Number.isNaN(from) || from > now) return false;
  if (rate.effectiveTo) {
    const to = new Date(rate.effectiveTo).getTime();
    if (!Number.isNaN(to) && to < now) return false;
  }
  return true;
};

const findEffectiveRate = (
  catalog: CatalogSnapshot,
  materialCategoryId: string,
  unitId: string,
  vehicleCategoryId: string | null,
  now: number,
): CatalogRate | undefined => {
  const matches = catalog.rates.filter(
    (rate) =>
      rate.materialCategoryId === materialCategoryId &&
      rate.unitId === unitId &&
      rate.vehicleCategoryId === vehicleCategoryId &&
      isEffectiveAt(rate, now),
  );
  if (matches.length === 0) return undefined;
  return matches.reduce((latest, candidate) =>
    new Date(candidate.effectiveFrom).getTime() > new Date(latest.effectiveFrom).getTime() ? candidate : latest,
  );
};

export const applyTiers = (rate: CatalogRate, quantity: number): number => {
  if (!rate.tiers.length) return rate.rateSantim;
  const tier = [...rate.tiers]
    .sort((a, b) => b.minQty - a.minQty)
    .find((entry) => quantity >= entry.minQty && (entry.maxQty === null || quantity <= entry.maxQty));
  return tier ? tier.rateSantim : rate.rateSantim;
};

const buildCandidates = (material: CatalogMaterial, vehicleCategoryId: string): RateCandidate[] => {
  const isSub = material.parentId !== null;
  const candidates: RateCandidate[] = [
    { materialCategoryId: material.id, vehicleCategoryId, source: isSub ? 'SUBCATEGORY_VEHICLE' : 'CATEGORY_VEHICLE' },
    { materialCategoryId: material.id, vehicleCategoryId: null, source: isSub ? 'SUBCATEGORY_ALL' : 'CATEGORY_ALL' },
  ];
  if (material.parentId) {
    candidates.push(
      { materialCategoryId: material.parentId, vehicleCategoryId, source: 'CATEGORY_VEHICLE' },
      { materialCategoryId: material.parentId, vehicleCategoryId: null, source: 'CATEGORY_ALL' },
    );
  }
  return candidates;
};

export const resolveItemRate = (
  catalog: CatalogSnapshot,
  item: QuoteItemInput,
  vehicleCategoryId: string,
  now = Date.now(),
): ResolvedRate | null => {
  const material = catalog.materials.find((entry) => entry.id === item.materialCategoryId);
  if (!material) return null;
  for (const candidate of buildCandidates(material, vehicleCategoryId)) {
    const rate = findEffectiveRate(catalog, candidate.materialCategoryId, item.unitId, candidate.vehicleCategoryId, now);
    if (rate) return { rateSantim: applyTiers(rate, item.quantity), source: candidate.source, rateId: rate.id };
  }
  return null;
};
