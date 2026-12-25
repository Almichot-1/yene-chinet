import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { AuthUser, CurrentUser, Roles } from '@yc/auth-kit';
import { paged, parsePage } from '@yc/contracts';
import { OrderService } from './order.service';

/** GET /fleet/orgs/:orgId/orders — orders assigned to org drivers (design 5.7). Org-scoped by token. */
@Controller('fleet/orgs/:orgId/orders')
@Roles('FLEET_OWNER', 'ADMIN')
export class FleetOrdersController {
  constructor(private readonly orders: OrderService) {}

  @Get()
  async list(@Param('orgId', new ParseUUIDPipe()) orgId: string, @Query() q: Record<string, string>, @CurrentUser() user: AuthUser) {
    const page = parsePage(q);
    const { items, total } = await this.orders.fleetList(orgId, user, { status: q.status }, page);
    return paged(items, { page: page.page, limit: page.limit, total });
  }
}
