import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { AuthUser, CurrentUser, Roles } from '@yc/auth-kit';
import { ApiError, ok, paged, parsePage, zod } from '@yc/contracts';
import { z } from 'zod';
import { OrgContext } from '../../common/org-context';
import { addTruckSchema, assignSchema, attachDriverSchema, inviteSchema, updateOrgSchema, updateTruckSchema } from './fleet.dto';
import { FleetService } from './fleet.service';

const parseDate = (v?: string) => {
  if (!v) return undefined;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) throw ApiError.badRequest(`Invalid date: ${v}`);
  return d;
};

/** /api/v1/fleet/orgs/me/* (design 5.6). Every call is scoped to the caller's org. */
@Controller('fleet/orgs/me')
@Roles('FLEET_OWNER')
export class FleetController {
  constructor(
    private readonly svc: FleetService,
    private readonly orgs: OrgContext,
  ) {}

  @Get()
  async me(@CurrentUser() user: AuthUser) {
    return ok(await this.svc.getOrg(await this.orgs.resolveOrCreate(user)));
  }

  @Patch()
  async update(@CurrentUser() user: AuthUser, @Body(zod(updateOrgSchema)) body: z.infer<typeof updateOrgSchema>) {
    return ok(await this.svc.updateOrg(await this.orgs.resolveOrCreate(user), body), 'Organization updated');
  }

  @Get('members')
  async members(@CurrentUser() user: AuthUser) {
    return ok(await this.svc.members(await this.orgs.resolve(user)));
  }

  @Post('members/invite')
  async invite(@CurrentUser() user: AuthUser, @Body(zod(inviteSchema)) body: z.infer<typeof inviteSchema>) {
    return ok(await this.svc.invite(await this.orgs.resolve(user), user.id, body), 'Invite sent');
  }

  @Get('overview')
  async overview(@CurrentUser() user: AuthUser) {
    return ok(await this.svc.overview(await this.orgs.resolve(user)));
  }

  @Get('drivers')
  async drivers(@CurrentUser() user: AuthUser) {
    return ok(await this.svc.drivers(await this.orgs.resolve(user)));
  }

  @Post('drivers')
  async attach(@CurrentUser() user: AuthUser, @Body(zod(attachDriverSchema)) body: z.infer<typeof attachDriverSchema>) {
    return ok(await this.svc.attachDriver(await this.orgs.resolve(user), body), 'Driver attached');
  }

  @Delete('drivers/:driverId')
  async detach(@CurrentUser() user: AuthUser, @Param('driverId', new ParseUUIDPipe()) driverId: string) {
    await this.svc.detachDriver(await this.orgs.resolve(user), driverId);
    return ok(null, 'Driver removed from fleet');
  }

  @Get('trucks')
  async trucks(@CurrentUser() user: AuthUser) {
    return ok(await this.svc.trucks(await this.orgs.resolve(user)));
  }

  @Post('trucks')
  async addTruck(@CurrentUser() user: AuthUser, @Body(zod(addTruckSchema)) body: z.infer<typeof addTruckSchema>) {
    return ok(await this.svc.addTruck(await this.orgs.resolve(user), body), 'Truck added (KYC pending)');
  }

  @Patch('trucks/:id')
  async updateTruck(@CurrentUser() user: AuthUser, @Param('id', new ParseUUIDPipe()) id: string, @Body(zod(updateTruckSchema)) body: Record<string, unknown>) {
    return ok(await this.svc.updateTruck(await this.orgs.resolve(user), id, body), 'Truck updated');
  }

  @Post('assignments')
  async assign(@CurrentUser() user: AuthUser, @Body(zod(assignSchema)) body: z.infer<typeof assignSchema>) {
    const orgId = await this.orgs.resolve(user);
    return ok(
      await this.svc.assign(orgId, user.id, { orderId: body.orderId, driverId: (body.driverId ?? body.driverUserId)!, truckId: body.truckId }),
      'Assignment sent',
    );
  }

  @Get('assignments')
  async assignments(@CurrentUser() user: AuthUser, @Query() q: Record<string, string>) {
    const page = parsePage(q);
    const { items, total } = await this.svc.assignments(await this.orgs.resolve(user), page, q.status?.toUpperCase());
    return paged(items, { page: page.page, limit: page.limit, total });
  }

  @Get('analytics')
  async analytics(@CurrentUser() user: AuthUser, @Query('from') from?: string, @Query('to') to?: string) {
    return ok(await this.svc.analytics(await this.orgs.resolve(user), parseDate(from), parseDate(to)));
  }
}

/** The invited user accepts an org invite. */
@Controller('fleet/invites')
@Roles('FLEET_OWNER')
export class FleetInvitesController {
  constructor(private readonly svc: FleetService) {}

  @Post(':id/accept')
  @HttpCode(200)
  async accept(@CurrentUser() user: AuthUser, @Param('id', new ParseUUIDPipe()) id: string) {
    return ok(await this.svc.acceptInvite(id, user), 'Invite accepted');
  }
}
