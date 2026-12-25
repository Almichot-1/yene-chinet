import { Injectable } from '@nestjs/common';
import { ApiError, OrderStatus } from '@yc/contracts';
import { logger } from '../../infra/messaging.module';
import { PrismaService } from '../../infra/prisma.service';
import { CatalogService } from './catalog.service';
import { DistanceService } from './distance.service';
import { legacyQuote } from './engine/legacy';
import { PricingEngineError, quote as runQuote } from './engine/pricing.engine';
import type { AutoQuoteResult, CatalogSnapshot, QuoteInput, QuoteResult } from './pricing.types';
import type { QuoteRequest } from './pricing.dto';

const MIN_RANGE_SAMPLES = 3;
const RANGE_DISTANCE_TOLERANCE = 0.25;

export interface PricedQuote {
  quoteId: string | null;
  result: QuoteResult;
}

/**
 * Quotes are pure functions of input and catalog version (design 5.7); this service only
 * gathers the inputs (catalog snapshot, distance), records the quote, and adds the
 * comparable range (old attachComparableRange).
 */
@Injectable()
export class QuoteService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalog: CatalogService,
    private readonly distance: DistanceService,
  ) {}

  /** Resolves distance: points -> OSRM (or estimated fallback); else the given distance. */
  async resolveDistance(req: Pick<QuoteRequest, 'distanceKm' | 'pickup' | 'dropoff'>): Promise<{ distanceKm: number; estimated: boolean }> {
    if (req.pickup && req.dropoff) {
      const d = await this.distance.between(req.pickup, req.dropoff);
      return { distanceKm: d.distanceKm, estimated: d.estimated };
    }
    return { distanceKm: req.distanceKm ?? 0, estimated: req.distanceKm == null };
  }

  /** Prices one request against a snapshot. Throws 400 for engine configuration errors. */
  priceWith(snapshot: CatalogSnapshot, req: QuoteRequest, distance: { distanceKm: number; estimated: boolean }): QuoteResult {
    if (!req.items?.length) {
      return legacyQuote(
        { weightKg: req.weightKg, volumeM3: req.volumeM3, fragile: req.fragile, requiresLiftgate: req.requiresLiftgate, distanceKm: distance.distanceKm },
        snapshot.rules,
        snapshot.version,
        snapshot.versionId,
      );
    }
    try {
      return runQuote(toEngineInput(req, distance.distanceKm), snapshot, { distanceEstimated: distance.estimated });
    } catch (err) {
      if (err instanceof PricingEngineError) throw ApiError.badRequest(err.message, undefined, err.code);
      throw err;
    }
  }

  /** POST /quotes */
  async quote(req: QuoteRequest, customerId?: string | null): Promise<(QuoteResult & { id: string | null }) | (AutoQuoteResult & { id: null })> {
    const snapshot = await this.catalog.getPublished();
    const distance = await this.resolveDistance(req);

    if (req.mode === 'auto' && req.items?.length) {
      const quotes: AutoQuoteResult['quotes'] = [];
      for (const v of snapshot.vehicles) {
        if (!v.isActive) continue;
        try {
          const q = runQuote({ ...toEngineInput(req, distance.distanceKm), vehicleCategory: v.code, mode: 'fixed' }, snapshot, {
            distanceEstimated: distance.estimated,
          });
          quotes.push({ vehicleCategory: v, quote: await this.attachRange(q) });
        } catch {
          // categories that fail configuration are skipped (old behaviour)
        }
      }
      return { mode: 'auto', quotes, id: null };
    }

    const result = await this.attachRange(this.priceWith(snapshot, req, distance));
    const id = await this.record(result, req, customerId ?? null);
    return { ...result, id };
  }

  /** Stores a quote row; never blocks the caller. */
  async record(result: QuoteResult, input: unknown, customerId: string | null, tx?: any): Promise<string | null> {
    try {
      const row = await (tx ?? this.prisma).quote.create({
        data: {
          customerId,
          catalogVersionId: result.pricingVersionId,
          catalogVersion: result.pricingVersion,
          status: result.status,
          totalSantim: result.breakdown.totalSantim,
          input: input as any,
          result: result as any,
        },
        select: { id: true },
      });
      return row.id;
    } catch (err: any) {
      if (tx) throw err;
      logger.warn({ err: err?.message }, 'Could not record quote');
      return null;
    }
  }

  async getQuote(id: string, user: { id: string; role: string }) {
    const q = await this.prisma.quote.findUnique({ where: { id } });
    if (!q) throw ApiError.notFound('Quote not found', 'QUOTE_NOT_FOUND');
    const isAdmin = user.role === 'ADMIN' || user.role === 'SUPER_ADMIN';
    if (q.customerId && q.customerId !== user.id && !isAdmin) throw ApiError.forbidden();
    return { id: q.id, createdAt: q.createdAt.toISOString(), ...(q.result as object) };
  }

  /** Low/high from at least three comparable delivered orders (no fabricated range). */
  async attachRange(result: QuoteResult): Promise<QuoteResult> {
    if (result.status === 'CAPACITY_EXCEEDED' || result.status === 'CAPACITY_BELOW_MINIMUM') return { ...result, range: null };
    try {
      const where: any = {
        status: { in: [OrderStatus.DELIVERED, OrderStatus.COMPLETED] },
        totalSantim: { not: null },
      };
      if (result.vehicleCategory?.id) where.vehicleCategoryId = result.vehicleCategory.id;
      if (result.distanceKm > 0) {
        where.distanceKm = { gte: result.distanceKm * (1 - RANGE_DISTANCE_TOLERANCE), lte: result.distanceKm * (1 + RANGE_DISTANCE_TOLERANCE) };
      }
      const rows = await this.prisma.order.findMany({ where, select: { totalSantim: true }, orderBy: { updatedAt: 'desc' }, take: 50 });
      const values = rows.map((r) => r.totalSantim).filter((v): v is number => typeof v === 'number' && v > 0);
      if (values.length < MIN_RANGE_SAMPLES) return { ...result, range: null };
      return { ...result, range: { lowSantim: Math.min(...values), highSantim: Math.max(...values), sampleSize: values.length } };
    } catch {
      return { ...result, range: null };
    }
  }
}

export function toEngineInput(req: QuoteRequest, distanceKm: number): QuoteInput {
  return {
    vehicleCategory: req.vehicleCategory ?? undefined,
    truckType: req.truckType ?? undefined,
    items: req.items ?? [],
    distanceKm,
    services: req.services ?? undefined,
    fragile: req.fragile ?? undefined,
    requiresLiftgate: req.requiresLiftgate ?? undefined,
    roadCondition: req.roadCondition ?? undefined,
    seasonal: req.seasonal ?? undefined,
    discountSantim: req.discountSantim ?? undefined,
    vehicleCapacityKg: req.vehicleCapacityKg ?? undefined,
    vehicleCapacityM3: req.vehicleCapacityM3 ?? undefined,
    mode: 'fixed',
  };
}
