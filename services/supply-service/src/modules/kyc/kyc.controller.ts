import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { AuthUser, CurrentUser, Roles } from '@yc/auth-kit';
import { ok, paged, parsePage, zod } from '@yc/contracts';
import { z } from 'zod';
import { KycService } from './kyc.service';
import { approveSchema, openCaseSchema, rejectSchema, requestInfoSchema } from './kyc.dto';

/** /api/v1/kyc/* (design 5.5 module kyc). */
@Controller('kyc')
export class KycController {
  constructor(private readonly kyc: KycService) {}

  /** Open or resubmit a case with document IDs. */
  @Post('cases')
  @Roles('DRIVER', 'AGENT', 'FLEET_OWNER')
  async open(@CurrentUser() user: AuthUser, @Body(zod(openCaseSchema)) body: z.infer<typeof openCaseSchema>) {
    const owner = this.kyc.ownerFor(user, body.type);
    const c = await this.kyc.open({
      ...owner,
      type: body.type,
      vehicleId: body.vehicleId ?? null,
      documentIds: body.documentIds,
      fileKeys: owner.ownerType === 'FLEET_ORG' ? body.fileKeys : undefined,
      notes: body.notes,
      openedBy: user.id,
      openedByRole: user.role,
    });
    return ok(this.kyc.caseView(c), 'KYC case submitted');
  }

  @Get('cases/me')
  async mine(@CurrentUser() user: AuthUser) {
    return ok(await this.kyc.mine(user));
  }
}

@Controller('admin/kyc')
@Roles('ADMIN')
export class KycAdminController {
  constructor(private readonly kyc: KycService) {}

  /** Queue with filters (status, type, age). */
  @Get('cases')
  async queue(@Query() q: Record<string, string>) {
    const page = parsePage(q);
    const { items, total } = await this.kyc.adminList(
      { status: q.status, type: q.type, ownerId: q.ownerId, olderThanHours: q.olderThanHours ? Number(q.olderThanHours) : undefined },
      page,
    );
    return paged(items, { page: page.page, limit: page.limit, total });
  }

  @Get('rejection-reasons')
  async reasons() {
    return ok(await this.kyc.rejectionReasons());
  }

  /** Case and files (short-lived signed URLs). */
  @Get('cases/:id')
  async get(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser() user: AuthUser) {
    return ok(await this.kyc.adminGet(id, user.id));
  }

  @Post('cases/:id/approve')
  @HttpCode(200)
  async approve(@Param('id', new ParseUUIDPipe()) id: string, @Body(zod(approveSchema)) body: z.infer<typeof approveSchema>, @CurrentUser() user: AuthUser) {
    return ok(await this.kyc.decide(id, user.id, 'APPROVED', { notes: body.notes, expiresAt: body.expiresAt ?? null }), 'Case approved');
  }

  @Post('cases/:id/reject')
  @HttpCode(200)
  async reject(@Param('id', new ParseUUIDPipe()) id: string, @Body(zod(rejectSchema)) body: z.infer<typeof rejectSchema>, @CurrentUser() user: AuthUser) {
    return ok(await this.kyc.decide(id, user.id, 'REJECTED', body), 'Case rejected');
  }

  @Post('cases/:id/request_info')
  @HttpCode(200)
  async requestInfo(@Param('id', new ParseUUIDPipe()) id: string, @Body(zod(requestInfoSchema)) body: z.infer<typeof requestInfoSchema>, @CurrentUser() user: AuthUser) {
    return ok(await this.kyc.decide(id, user.id, 'INFO_REQUESTED', body), 'More information requested');
  }
}
