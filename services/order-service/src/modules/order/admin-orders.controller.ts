import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { AuthUser, CurrentUser, Roles } from '@yc/auth-kit';
import { ok, paged, parsePage, zod } from '@yc/contracts';
import { z } from 'zod';
import { adminCancelSchema } from './order.dto';
import { OrderService } from './order.service';

/** /admin/orders/* (design 5.7 + old /admin/requests). */
@Controller('admin/orders')
@Roles('ADMIN')
export class AdminOrdersController {
  constructor(private readonly orders: OrderService) {}

  /** Search all orders: status, cargoType, search (request no / description), customerId, driverId, from/to. */
  @Get()
  async list(@Query() q: Record<string, string>) {
    const page = parsePage(q);
    const { items, total } = await this.orders.adminList(q, page);
    return paged(items, { page: page.page, limit: page.limit, total });
  }

  @Get(':id')
  async get(@Param('id', new ParseUUIDPipe()) id: string) {
    return ok(await this.orders.adminGet(id));
  }

  /** Old POST /admin/requests/:id/cancel. Reason required (audited via order.cancelled + history). */
  @Post(':id/cancel')
  @HttpCode(200)
  async cancel(@Param('id', new ParseUUIDPipe()) id: string, @Body(zod(adminCancelSchema)) body: z.infer<typeof adminCancelSchema>, @CurrentUser() user: AuthUser) {
    return ok(await this.orders.cancel(id, { role: 'ADMIN', id: user.id }, body.reason), 'Order cancelled');
  }
}
