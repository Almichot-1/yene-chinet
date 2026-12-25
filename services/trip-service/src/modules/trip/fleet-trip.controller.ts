import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { AuthUser, CurrentUser, Roles } from '@yc/auth-kit';
import { parsePage } from '@yc/contracts';
import { TripService } from './trip.service';

/** /api/v1/fleet/orgs/:orgId/trips — org trips and KPIs (design 5.9). Org scope from the token. */
@Controller('fleet/orgs/:orgId/trips')
@Roles('FLEET_OWNER', 'ADMIN')
export class FleetTripController {
  constructor(private readonly trips: TripService) {}

  @Get()
  async list(@Param('orgId', new ParseUUIDPipe()) orgId: string, @CurrentUser() user: AuthUser, @Query() q: Record<string, string>) {
    const page = parsePage(q);
    const { items, total, kpis } = await this.trips.fleetList(orgId, user, q.status, page);
    return { success: true, data: items, meta: { page: page.page, limit: page.limit, total }, kpis };
  }
}
