import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { AuthUser, CurrentUser, Roles } from '@yc/auth-kit';
import { Idempotent, ok, paged, parsePage, zod } from '@yc/contracts';
import { z } from 'zod';
import { actionContext } from '../audit/audit.service';
import { assignSchema, escalateSchema, legacyUpdateSchema, resolveSchema } from './dispute.dto';
import { DisputeService } from './dispute.service';

/** /admin/disputes/* (design 5.12). */
@Controller('admin/disputes')
@Roles('ADMIN')
export class AdminDisputesController {
  constructor(private readonly disputes: DisputeService) {}

  @Get()
  async list(@Query() q: Record<string, string>) {
    const page = parsePage(q);
    const { items, total } = await this.disputes.adminList(q, page);
    return paged(items, { page: page.page, limit: page.limit, total });
  }

  @Get(':id')
  async get(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser() user: AuthUser) {
    return ok(await this.disputes.get(user, id));
  }

  @Post(':id/assign')
  @HttpCode(200)
  async assign(@Param('id', new ParseUUIDPipe()) id: string, @Body(zod(assignSchema)) body: z.infer<typeof assignSchema>, @CurrentUser() user: AuthUser, @Req() req: any) {
    return ok(await this.disputes.assign(actionContext(req, user), id, body.adminId, body.reason), 'Dispute assigned');
  }

  @Post(':id/resolve')
  @HttpCode(200)
  @Idempotent({ required: false })
  async resolve(@Param('id', new ParseUUIDPipe()) id: string, @Body(zod(resolveSchema)) body: z.infer<typeof resolveSchema>, @CurrentUser() user: AuthUser, @Req() req: any) {
    return ok(await this.disputes.resolve(actionContext(req, user), id, body), 'Dispute resolved');
  }

  @Post(':id/escalate')
  @HttpCode(200)
  async escalate(@Param('id', new ParseUUIDPipe()) id: string, @Body(zod(escalateSchema)) body: z.infer<typeof escalateSchema>, @CurrentUser() user: AuthUser, @Req() req: any) {
    return ok(await this.disputes.escalate(actionContext(req, user), id, body.reason), 'Dispute escalated to Super Admin');
  }

  /** Old admin-web call, kept as a thin wrapper over assign/resolve. */
  @Patch(':id')
  async legacy(@Param('id', new ParseUUIDPipe()) id: string, @Body(zod(legacyUpdateSchema)) body: z.infer<typeof legacyUpdateSchema>, @CurrentUser() user: AuthUser, @Req() req: any) {
    return ok(await this.disputes.legacyUpdate(actionContext(req, user), id, body.status, body.resolutionNotes), 'Dispute updated');
  }
}
