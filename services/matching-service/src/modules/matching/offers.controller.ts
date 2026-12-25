import { Body, Controller, Get, HttpCode, Inject, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { AuthUser, CurrentUser, Roles } from '@yc/auth-kit';
import { ApiError, Idempotent, ok, paged, parsePage, zod } from '@yc/contracts';
import { z } from 'zod';
import { MATCHING_REPOSITORY } from '../../infra/ports';
import type { MatchingEngine } from './engine';
import { mapStatusFilter, toOfferView } from './offer-view';
import type { MatchingRepository } from './repository';
import { MATCHING_ENGINE } from './tokens';

const rejectSchema = z.object({ reason: z.string().trim().max(300).optional().nullable() }).optional().default({});
const selectSchema = z.object({ driverUserId: z.string().uuid() });

const isAdmin = (u: AuthUser) => u.role === 'ADMIN' || u.role === 'SUPER_ADMIN';

/** /api/v1/offers/* (design 5.8 + old /matching/* features). */
@Controller('offers')
export class OffersController {
  constructor(
    @Inject(MATCHING_ENGINE) private readonly engine: MatchingEngine,
    @Inject(MATCHING_REPOSITORY) private readonly repo: MatchingRepository,
  ) {}

  /** Current active offers of the driver (design). */
  @Get('me')
  @Roles('DRIVER')
  async mine(@CurrentUser() user: AuthUser) {
    const offers = await this.repo.activeDriverOffers(user.id, new Date());
    const runs = await this.repo.runsByIds(offers.map((o) => o.runId));
    return ok(offers.map((o) => toOfferView(o, runs.get(o.runId))));
  }

  /** Driver offer history with paging (old GET /matching/offers?status=pending|accepted|rejected). */
  @Get()
  @Roles('DRIVER')
  async list(@CurrentUser() user: AuthUser, @Query() q: Record<string, string>) {
    const page = parsePage(q);
    const { items, total } = await this.repo.listDriverOffers(user.id, mapStatusFilter(q.status), page.skip, page.take);
    const runs = await this.repo.runsByIds(items.map((o) => o.runId));
    return paged(items.map((o) => toOfferView(o, runs.get(o.runId))), { page: page.page, limit: page.limit, total });
  }

  // ---- customer-chosen driver (old /matching/:shipmentId/*) — declared before :id ----

  @Get('orders/:orderId/eligible-drivers')
  @Roles('CUSTOMER', 'ADMIN')
  async eligible(@Param('orderId', new ParseUUIDPipe()) orderId: string, @CurrentUser() user: AuthUser) {
    return ok(await this.engine.eligibleDriversForOrder(orderId, user));
  }

  @Post('orders/:orderId/select-driver')
  @Roles('CUSTOMER', 'ADMIN')
  @Idempotent({ required: false })
  async select(
    @Param('orderId', new ParseUUIDPipe()) orderId: string,
    @Body(zod(selectSchema)) body: z.infer<typeof selectSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return ok(await this.engine.selectDriver(orderId, user, body.driverUserId), 'Offer sent to the selected driver');
  }

  @Get('orders/:orderId/status')
  @Roles('CUSTOMER', 'ADMIN')
  async status(@Param('orderId', new ParseUUIDPipe()) orderId: string, @CurrentUser() user: AuthUser) {
    return ok(await this.engine.status(orderId, user));
  }

  /** One offer: the driver, the order's customer, or an admin (old GET /matching/offers/:id). */
  @Get(':id')
  async one(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser() user: AuthUser) {
    const offer = await this.repo.getOffer(id);
    if (!offer) throw ApiError.notFound('Offer not found', 'OFFER_NOT_FOUND');
    const run = await this.repo.getRun(offer.runId);
    if (offer.driverId !== user.id && run?.customerId !== user.id && !isAdmin(user)) throw ApiError.forbidden();
    return ok(toOfferView(offer, run));
  }

  /** Accept (idempotent): first accept wins. */
  @Post(':id/accept')
  @HttpCode(200)
  @Roles('DRIVER')
  @Idempotent()
  async accept(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser() user: AuthUser) {
    const { offer, replayed } = await this.engine.accept(id, user.id);
    return ok(offer, replayed ? 'Offer already accepted' : 'Offer accepted');
  }

  @Post(':id/reject')
  @HttpCode(200)
  @Roles('DRIVER')
  async reject(@Param('id', new ParseUUIDPipe()) id: string, @Body(zod(rejectSchema)) body: z.infer<typeof rejectSchema>, @CurrentUser() user: AuthUser) {
    return ok(await this.engine.reject(id, user.id, body?.reason ?? null), 'Offer rejected');
  }
}
