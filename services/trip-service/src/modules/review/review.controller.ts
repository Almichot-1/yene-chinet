import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { AuthUser, CurrentUser, Roles } from '@yc/auth-kit';
import { ok, paged, parsePage, zod } from '@yc/contracts';
import { z } from 'zod';
import { ReviewService } from './review.service';

const stars = z.coerce.number().int().min(1).max(5);
const createSchema = z
  .object({
    tripId: z.string().uuid(),
    rating: stars.optional(),
    /** old customer app field */
    overallRating: stars.optional(),
    comment: z.string().trim().max(1000).optional(),
    reviewText: z.string().trim().max(1000).optional(),
    feedback: z.string().trim().max(1000).optional(),
    tags: z.array(z.string().trim().min(1).max(40)).max(10).optional(),
    punctualityRating: stars.optional(),
    cargoSafetyRating: stars.optional(),
  })
  .refine((v) => v.rating != null || v.overallRating != null, { message: 'rating is required', path: ['rating'] });

const moderateSchema = z.object({
  action: z.enum(['HIDE', 'FLAG', 'RESTORE']).default('HIDE'),
  reason: z.string().trim().min(3).max(500),
});

const uuid = new ParseUUIDPipe();

/** /api/v1/reviews/* (design 5.9 ratings). */
@Controller('reviews')
export class ReviewController {
  constructor(private readonly reviews: ReviewService) {}

  @Post()
  @Roles('CUSTOMER', 'DRIVER')
  async create(@Body(zod(createSchema)) b: z.infer<typeof createSchema>, @CurrentUser() user: AuthUser) {
    const review = await this.reviews.create(user, {
      tripId: b.tripId,
      rating: (b.rating ?? b.overallRating)!,
      comment: b.comment ?? b.reviewText ?? b.feedback,
      tags: b.tags,
      punctualityRating: b.punctualityRating,
      cargoSafetyRating: b.cargoSafetyRating,
    });
    return ok(review, 'Review saved');
  }

  @Get('me')
  async mine(@CurrentUser() user: AuthUser) {
    return ok(await this.reviews.mine(user));
  }

  /** Driver rating summary (design: "Logged users"). */
  @Get('driver/:id')
  async driver(@Param('id', uuid) id: string) {
    return ok(await this.reviews.summary(id));
  }

  @Get('user/:userId/summary')
  async userSummary(@Param('userId', uuid) userId: string) {
    return ok(await this.reviews.summary(userId));
  }

  @Get('user/:userId')
  async user(@Param('userId', uuid) userId: string, @Query() q: Record<string, string>) {
    const page = parsePage(q);
    const { items, total } = await this.reviews.receivedBy(userId, page);
    return paged(items, { page: page.page, limit: page.limit, total });
  }

  @Get('trip/:tripId')
  async trip(@Param('tripId', uuid) tripId: string, @CurrentUser() user: AuthUser) {
    return ok(await this.reviews.forTrip(tripId, user));
  }
}

/** /api/v1/admin/reviews/* — moderation (design 5.9; action comes from Admin and Trust). */
@Controller('admin/reviews')
@Roles('ADMIN')
export class AdminReviewController {
  constructor(private readonly reviews: ReviewService) {}

  @Get()
  async list(@Query() q: Record<string, string>) {
    const page = parsePage(q);
    const { items, total } = await this.reviews.adminList(q, page);
    return paged(items, { page: page.page, limit: page.limit, total });
  }

  @Post(':id/flag')
  @HttpCode(200)
  async flag(@Param('id', uuid) id: string, @Body(zod(moderateSchema)) b: z.infer<typeof moderateSchema>, @CurrentUser() user: AuthUser) {
    return ok(await this.reviews.moderate(id, user, b.action, b.reason), 'Review moderated');
  }
}
