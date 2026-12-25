import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Internal, InternalOr } from '@yc/auth-kit';
import { ok, paged, parsePage, zod } from '@yc/contracts';
import { z } from 'zod';
import { assignSchema, internalCancelSchema } from '../modules/order/order.dto';
import { OrderService } from '../modules/order/order.service';

/** Service-token routes (CONVENTIONS 7, order-service). */
@Controller('internal/orders')
@Internal()
export class InternalOrdersController {
  constructor(private readonly orders: OrderService) {}

  @Get('stats')
  async stats() {
    return ok(await this.orders.stats());
  }

  @Get(':id')
  @InternalOr('ADMIN')
  async get(@Param('id', new ParseUUIDPipe()) id: string) {
    return ok(await this.orders.internalSnapshot(id));
  }

  /** ?ids=a,b | ?customerId= | ?driverId= | ?orgId= | ?status= (paged). */
  @Get()
  async list(@Query() q: Record<string, string>) {
    const page = parsePage(q);
    const { items, total } = await this.orders.internalList(q, page);
    return paged(items, { page: page.page, limit: page.limit, total });
  }

  /** Fleet assignment (design 5.6). */
  @Post(':id/assign')
  @HttpCode(200)
  async assign(@Param('id', new ParseUUIDPipe()) id: string, @Body(zod(assignSchema)) body: z.infer<typeof assignSchema>) {
    return ok(await this.orders.fleetAssign(id, body));
  }

  /** Admin and Trust cancels through the owner (design 5.12). */
  @Post(':id/cancel')
  @HttpCode(200)
  async cancel(@Param('id', new ParseUUIDPipe()) id: string, @Body(zod(internalCancelSchema)) body: z.infer<typeof internalCancelSchema>) {
    return ok(await this.orders.cancel(id, { role: 'ADMIN', id: body.actorId ?? null }, body.reason));
  }
}
