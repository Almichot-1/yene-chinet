import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Query } from '@nestjs/common';
import { AuthUser, CurrentUser, Roles } from '@yc/auth-kit';
import { ok, paged, parsePage, zod } from '@yc/contracts';
import { z } from 'zod';
import { DriverService } from './driver.service';
import { adminUpdateDriverSchema, vehicleStatusBodySchema } from './driver.dto';

/** Admin endpoints owned by Supply (gateway routes /admin/drivers|vehicles|documents here). */
@Controller('admin')
@Roles('ADMIN')
export class DriverAdminController {
  constructor(private readonly drivers: DriverService) {}

  @Get('drivers')
  async list(@Query() q: Record<string, string>) {
    const page = parsePage(q);
    const { items, total } = await this.drivers.adminList(q, page);
    return paged(items, { page: page.page, limit: page.limit, total });
  }

  @Get('drivers/:id')
  async get(@Param('id', new ParseUUIDPipe()) id: string) {
    return ok(await this.drivers.adminGet(id));
  }

  @Patch('drivers/:id')
  async update(@Param('id', new ParseUUIDPipe()) id: string, @Body(zod(adminUpdateDriverSchema)) body: z.infer<typeof adminUpdateDriverSchema>, @CurrentUser() user: AuthUser) {
    const { reason, organizationId, ...rest } = body;
    return ok(await this.drivers.adminUpdate(id, { ...rest, ...(organizationId !== undefined ? { orgId: organizationId } : {}) }, user.id, reason), 'Driver updated');
  }

  @Get('drivers/:id/analytics')
  async analytics(@Param('id', new ParseUUIDPipe()) id: string) {
    return ok(await this.drivers.analytics(id));
  }

  @Get('vehicles')
  async vehicles(@Query() q: Record<string, string>) {
    const page = parsePage(q);
    const { items, total } = await this.drivers.adminVehicles(q, page);
    return paged(items, { page: page.page, limit: page.limit, total });
  }

  @Get('vehicles/:id')
  async vehicle(@Param('id', new ParseUUIDPipe()) id: string) {
    return ok(await this.drivers.adminVehicle(id));
  }

  @Patch('vehicles/:id/status')
  async vehicleStatus(@Param('id', new ParseUUIDPipe()) id: string, @Body(zod(vehicleStatusBodySchema)) body: z.infer<typeof vehicleStatusBodySchema>, @CurrentUser() user: AuthUser) {
    return ok(await this.drivers.adminVehicleStatus(id, body.status, user.id), 'Vehicle status updated');
  }

  /** Read-only document browser (old /admin/documents/*). Decisions are made on KYC cases. */
  @Get('documents')
  async documents(@Query() q: Record<string, string>) {
    const page = parsePage(q);
    const { items, total } = await this.drivers.adminDocuments(q, page);
    return paged(items, { page: page.page, limit: page.limit, total });
  }
}
