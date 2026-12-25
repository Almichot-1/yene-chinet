import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { AuthUser, CurrentUser, Roles } from '@yc/auth-kit';
import { ApiError, Idempotent, ok, paged, parsePage, zod } from '@yc/contracts';
import { z } from 'zod';
import {
  cancelOrderSchema,
  confirmSchema,
  counterOfferSchema,
  createOrderSchema,
  CreateOrderInput,
  updateOrderSchema,
  UpdateOrderInput,
  uploadUrlSchema,
} from './order.dto';
import { OrderService } from './order.service';

const uuid = new ParseUUIDPipe();

/** /orders/* (design 5.7 order endpoints + old shipment features). */
@Controller('orders')
export class OrderController {
  constructor(private readonly orders: OrderService) {}

  /** Create draft order and get a quote in one call. */
  @Post()
  @Roles('CUSTOMER')
  @Idempotent()
  async create(@Body(zod(createOrderSchema)) body: CreateOrderInput, @CurrentUser() user: AuthUser) {
    return ok(await this.orders.create(user, body), 'Order created and quoted');
  }

  /** List own orders (filter by status; `status=active` and comma lists supported). */
  @Get()
  @Roles('CUSTOMER', 'DRIVER')
  async list(@Query() q: Record<string, string>, @CurrentUser() user: AuthUser) {
    const page = parsePage(q);
    const { items, total } = await this.orders.list(user, { status: q.status }, page);
    return paged(items, { page: page.page, limit: page.limit, total });
  }

  /** Old GET /shipments/active-count. */
  @Get('active-count')
  @Roles('CUSTOMER')
  async activeCount(@CurrentUser() user: AuthUser) {
    return ok({ count: await this.orders.activeCount(user) });
  }

  /** Pre-signed upload for cargo photos (replaces POST /uploads/image). */
  @Post('photos/upload-url')
  @Roles('CUSTOMER')
  async uploadUrl(@Body(zod(uploadUrlSchema)) body: z.infer<typeof uploadUrlSchema>, @CurrentUser() user: AuthUser) {
    return ok(await this.orders.uploadUrl(user, body));
  }

  @Get(':id')
  async get(@Param('id', uuid) id: string, @CurrentUser() user: AuthUser) {
    return ok(await this.orders.getForUser(id, user));
  }

  /** Edit while DRAFT or QUOTED; a new quote is made. */
  @Patch(':id')
  @Roles('CUSTOMER')
  async update(@Param('id', uuid) id: string, @Body(zod(updateOrderSchema)) body: UpdateOrderInput, @CurrentUser() user: AuthUser) {
    return ok(await this.orders.update(id, user, body), 'Order updated and re-quoted');
  }

  /** Start payment for the quoted amount. Returns the Chapa checkout URL. */
  @Post(':id/checkout')
  @HttpCode(200)
  @Roles('CUSTOMER')
  @Idempotent()
  async checkout(@Param('id', uuid) id: string, @Headers('idempotency-key') key: string, @CurrentUser() user: AuthUser) {
    if (!key) throw ApiError.badRequest('Idempotency-Key header is required', undefined, 'IDEMPOTENCY_KEY_REQUIRED');
    return ok(await this.orders.checkout(id, user, key), 'Checkout started');
  }

  /** Cancel; refund if paid (design 5.7 cancel rules). */
  @Post(':id/cancel')
  @HttpCode(200)
  @Roles('CUSTOMER', 'ADMIN')
  async cancel(@Param('id', uuid) id: string, @Body(zod(cancelOrderSchema)) body: z.infer<typeof cancelOrderSchema>, @CurrentUser() user: AuthUser) {
    const isCustomer = user.role === 'CUSTOMER';
    if (!isCustomer && !body.reason) throw ApiError.unprocessable('Admins must give a reason', 'REASON_REQUIRED');
    return ok(await this.orders.cancel(id, { role: isCustomer ? 'CUSTOMER' : 'ADMIN', id: user.id, user }, body.reason), 'Order cancelled');
  }

  @Post(':id/confirm-pickup')
  @HttpCode(200)
  @Roles('CUSTOMER')
  async confirmPickup(@Param('id', uuid) id: string, @Body(zod(confirmSchema)) _b: unknown, @CurrentUser() user: AuthUser) {
    return ok(await this.orders.confirm(id, user, 'PICKUP'), 'Pickup confirmed');
  }

  /** Replaces the old PUT /shipments/:id/customer-confirm. */
  @Post(':id/confirm-delivery')
  @HttpCode(200)
  @Roles('CUSTOMER')
  async confirmDelivery(@Param('id', uuid) id: string, @Body(zod(confirmSchema)) _b: unknown, @CurrentUser() user: AuthUser) {
    return ok(await this.orders.confirm(id, user, 'DELIVERY'), 'Delivery confirmed');
  }

  @Post(':id/counter-offer')
  @Roles('CUSTOMER', 'DRIVER')
  async counterOffer(@Param('id', uuid) id: string, @Body(zod(counterOfferSchema)) body: z.infer<typeof counterOfferSchema>, @CurrentUser() user: AuthUser) {
    return ok(await this.orders.counterOffer(id, user, body.amountSantim, body.note), 'Counter-offer recorded');
  }

  @Post(':id/retry-match')
  @HttpCode(200)
  @Roles('CUSTOMER')
  async retryMatch(@Param('id', uuid) id: string, @CurrentUser() user: AuthUser) {
    return ok(await this.orders.retryMatch(id, { role: 'CUSTOMER', id: user.id, user }), 'Searching for a driver again');
  }

  /** Old GET /shipments/:id/track. */
  @Get(':id/track')
  async track(@Param('id', uuid) id: string, @CurrentUser() user: AuthUser) {
    return ok(await this.orders.track(id, user));
  }

  /** Old GET /shipments/:id/contract (signed URL instead of a public /contracts path). */
  @Get(':id/contract')
  async contract(@Param('id', uuid) id: string, @CurrentUser() user: AuthUser) {
    return ok(await this.orders.contractUrl(id, user));
  }
}
