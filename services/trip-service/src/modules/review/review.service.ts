import { Injectable } from '@nestjs/common';
import { AuthUser, isAdmin } from '@yc/auth-kit';
import { ApiError, PageParams } from '@yc/contracts';
import { Outbox } from '@yc/kafka-kit';
import { OrderClient } from '../../common/clients';
import { PrismaService, Tx } from '../../infra/prisma.service';
import { logger } from '../../infra/messaging.module';
import type { Review, Trip } from '../../../generated/prisma';
import { TripService } from '../trip/trip.service';

/** Orders a review is allowed for (design 5.9 says COMPLETED; the old app rated after delivery). */
export const REVIEWABLE_ORDER_STATUSES = ['DELIVERED', 'COMPLETED'];

export type ReviewSide = 'CUSTOMER' | 'DRIVER';

/** Pure rule: which side the reviewer is on, or why they cannot review. */
export function reviewEligibility(
  trip: Pick<Trip, 'customerId' | 'driverId' | 'status'>,
  reviewerId: string,
  orderStatus: string | null,
): { ok: true; side: ReviewSide; reviewedUserId: string } | { ok: false; code: string; message: string; status: number } {
  const side: ReviewSide | null = trip.customerId === reviewerId ? 'CUSTOMER' : trip.driverId === reviewerId ? 'DRIVER' : null;
  if (!side) return { ok: false, code: 'NOT_A_PARTY', message: 'You are not part of this trip', status: 403 };
  const allowed = orderStatus ? REVIEWABLE_ORDER_STATUSES.includes(orderStatus) : trip.status === 'DELIVERED';
  if (!allowed) return { ok: false, code: 'NOT_REVIEWABLE', message: 'You can review only after the delivery is completed', status: 422 };
  return { ok: true, side, reviewedUserId: side === 'CUSTOMER' ? trip.driverId : trip.customerId };
}

export function summarize(ratings: number[]) {
  const distribution: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const r of ratings) distribution[r] = (distribution[r] ?? 0) + 1;
  const count = ratings.length;
  const avg = count ? Math.round((ratings.reduce((a, b) => a + b, 0) / count) * 100) / 100 : 0;
  return { ratingAvg: avg, ratingCount: count, distribution };
}

const toView = (r: Review) => ({
  id: r.id,
  tripId: r.tripId,
  orderId: r.orderId,
  reviewerId: r.reviewerId,
  reviewerRole: r.reviewerRole,
  reviewedUserId: r.reviewedUserId,
  rating: r.rating,
  comment: r.comment,
  reviewText: r.comment,
  tags: r.tags,
  punctualityRating: r.punctualityRating,
  cargoSafetyRating: r.cargoSafetyRating,
  status: r.status,
  createdAt: r.createdAt.toISOString(),
});

@Injectable()
export class ReviewService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: Outbox,
    private readonly orders: OrderClient,
    private readonly trips: TripService,
  ) {}

  private async orderStatus(orderId: string): Promise<string | null> {
    try {
      return (await this.orders.getOrder(orderId)).status;
    } catch (err: any) {
      logger.warn({ err: err?.message }, 'Order status unavailable; falling back to trip status');
      return null;
    }
  }

  private async aggregate(db: Tx | PrismaService, userId: string) {
    const rows = await db.review.findMany({ where: { reviewedUserId: userId, status: { not: 'HIDDEN' } }, select: { rating: true } });
    return summarize(rows.map((r) => r.rating));
  }

  async create(
    user: AuthUser,
    body: { tripId: string; rating: number; comment?: string; tags?: string[]; punctualityRating?: number; cargoSafetyRating?: number },
  ) {
    const trip = await this.trips.getTrip(body.tripId);
    const elig = reviewEligibility(trip, user.id, await this.orderStatus(trip.orderId));
    if (!elig.ok) throw new ApiError(elig.status, elig.code, elig.message);

    const existing = await this.prisma.review.findUnique({ where: { tripId_reviewerId: { tripId: trip.id, reviewerId: user.id } } });
    if (existing) throw ApiError.conflict('You have already reviewed this trip', 'ALREADY_REVIEWED');

    const review = await this.prisma.$transaction(async (tx: Tx) => {
      const r = await tx.review.create({
        data: {
          tripId: trip.id,
          orderId: trip.orderId,
          reviewerId: user.id,
          reviewerRole: elig.side,
          reviewedUserId: elig.reviewedUserId,
          rating: body.rating,
          comment: body.comment ?? null,
          tags: body.tags ?? [],
          punctualityRating: body.punctualityRating ?? null,
          cargoSafetyRating: body.cargoSafetyRating ?? null,
        },
      });
      await this.outbox.add(
        tx,
        'review.created',
        { reviewId: r.id, tripId: trip.id, driverId: trip.driverId, rating: r.rating, reviewerId: user.id, reviewedUserId: elig.reviewedUserId },
        { aggregateId: r.id, aggregateType: 'review' },
      );
      if (elig.side === 'CUSTOMER') await this.publishRating(tx, trip.driverId, r.id, trip.id);
      return r;
    });
    return toView(review);
  }

  /** rating.updated carries the new average of the driver (Matching caches it). */
  private async publishRating(tx: Tx, driverId: string, reviewId: string, tripId?: string) {
    const agg = await this.aggregate(tx, driverId);
    await this.outbox.add(
      tx,
      'rating.updated',
      { reviewId, tripId, driverId, rating: agg.ratingAvg, ratingCount: agg.ratingCount, userId: driverId },
      { aggregateId: driverId, aggregateType: 'driver' },
    );
  }

  async mine(user: AuthUser) {
    const [given, received] = await Promise.all([
      this.prisma.review.findMany({ where: { reviewerId: user.id }, orderBy: { createdAt: 'desc' }, take: 100 }),
      this.prisma.review.findMany({ where: { reviewedUserId: user.id, status: { not: 'HIDDEN' } }, orderBy: { createdAt: 'desc' }, take: 100 }),
    ]);
    return { given: given.map(toView), received: received.map(toView), summary: await this.aggregate(this.prisma, user.id) };
  }

  summary(userId: string) {
    return this.aggregate(this.prisma, userId);
  }

  async receivedBy(userId: string, page: PageParams) {
    const where = { reviewedUserId: userId, status: { not: 'HIDDEN' } };
    const [rows, total] = await Promise.all([
      this.prisma.review.findMany({ where, orderBy: { createdAt: 'desc' }, skip: page.skip, take: page.take }),
      this.prisma.review.count({ where }),
    ]);
    return { items: rows.map(toView), total };
  }

  async forTrip(tripId: string, user: AuthUser) {
    const trip = await this.trips.getTrip(tripId);
    if (!this.trips.canView(trip, user)) throw ApiError.forbidden('You are not part of this trip');
    const rows = await this.prisma.review.findMany({ where: { tripId, ...(isAdmin(user) ? {} : { status: { not: 'HIDDEN' } }) }, orderBy: { createdAt: 'desc' } });
    return rows.map(toView);
  }

  async adminList(q: { status?: string; reviewedUserId?: string; minRating?: string; maxRating?: string }, page: PageParams) {
    const where: any = {};
    if (q.status) where.status = q.status.toUpperCase();
    if (q.reviewedUserId) where.reviewedUserId = q.reviewedUserId;
    if (q.minRating || q.maxRating) where.rating = { ...(q.minRating ? { gte: Number(q.minRating) } : {}), ...(q.maxRating ? { lte: Number(q.maxRating) } : {}) };
    const [rows, total] = await Promise.all([
      this.prisma.review.findMany({ where, orderBy: { createdAt: 'desc' }, skip: page.skip, take: page.take }),
      this.prisma.review.count({ where }),
    ]);
    return { items: rows.map(toView), total };
  }

  /** POST /admin/reviews/:id/flag — HIDE, FLAG or RESTORE (design 5.9, moderation from Admin and Trust). */
  async moderate(id: string, admin: AuthUser, action: 'HIDE' | 'FLAG' | 'RESTORE', reason: string) {
    const review = await this.prisma.review.findUnique({ where: { id } });
    if (!review) throw ApiError.notFound('Review not found', 'REVIEW_NOT_FOUND');
    const status = action === 'HIDE' ? 'HIDDEN' : action === 'FLAG' ? 'FLAGGED' : 'VISIBLE';
    const updated = await this.prisma.$transaction(async (tx: Tx) => {
      const r = await tx.review.update({ where: { id }, data: { status, moderationReason: reason, moderatedBy: admin.id, moderatedAt: new Date() } });
      const visibilityChanged = (review.status === 'HIDDEN') !== (status === 'HIDDEN');
      if (visibilityChanged && review.reviewerRole === 'CUSTOMER') await this.publishRating(tx, review.reviewedUserId, id, review.tripId);
      return r;
    });
    return toView(updated);
  }
}
