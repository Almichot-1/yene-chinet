import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { AuthUser, CurrentUser, Roles } from '@yc/auth-kit';
import { ok, paged, parsePage, zod } from '@yc/contracts';
import { z } from 'zod';
import { verifySchema } from '../orgs/fleet.dto';
import { FleetService } from '../orgs/fleet.service';

/** /api/v1/admin/orgs/* (design 5.6; old admin getOrganizations / getOrganizationById). */
@Controller('admin/orgs')
@Roles('ADMIN')
export class AdminOrgsController {
  constructor(private readonly svc: FleetService) {}

  @Get()
  async list(@Query() q: Record<string, string>) {
    const page = parsePage(q);
    const { items, total } = await this.svc.adminList({ search: q.search ?? q.q, status: q.status }, page);
    return paged(items, { page: page.page, limit: page.limit, total });
  }

  @Get(':id')
  async detail(@Param('id', new ParseUUIDPipe()) id: string) {
    return ok(await this.svc.adminDetail(id));
  }

  @Post(':id/verify')
  @HttpCode(200)
  async verify(@Param('id', new ParseUUIDPipe()) id: string, @Body(zod(verifySchema)) body: z.infer<typeof verifySchema>, @CurrentUser() user: AuthUser) {
    return ok(await this.svc.verify(id, user.id, body), body.approve ? 'Organization verified' : 'Organization rejected');
  }
}
