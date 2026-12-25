import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { AuthUser, CurrentUser, Roles } from '@yc/auth-kit';
import { ok, paged, parsePage } from '@yc/contracts';
import { TripService } from './trip.service';

/** /api/v1/admin/trips/* — dispatch map and trip detail (design 5.9). */
@Controller('admin/trips')
@Roles('ADMIN')
export class AdminTripController {
  constructor(private readonly trips: TripService) {}

  /** Defaults to active trips (dispatch map). `status` accepts design or old values, comma separated. */
  @Get()
  async list(@Query() q: Record<string, string>) {
    const page = parsePage(q);
    const { items, total } = await this.trips.adminList({ status: q.status ?? 'active', driverId: q.driverId, orderId: q.orderId, orgId: q.orgId }, page);
    return paged(items, { page: page.page, limit: page.limit, total });
  }

  @Get(':id')
  async get(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser() user: AuthUser) {
    return ok(await this.trips.getForUser(id, user));
  }
}
