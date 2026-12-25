import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import { AuthUser, CurrentUser, Roles } from '@yc/auth-kit';
import { Idempotent, ok, paged, parsePage, zod } from '@yc/contracts';
import { z } from 'zod';
import { actionContext } from '../audit/audit.service';
import { messageSchema, openDisputeSchema, uploadSchema } from './dispute.dto';
import { DisputeService } from './dispute.service';

/** /disputes/* for the parties (design 5.12 route split: /disputes/* parties, /admin/* staff). */
@Controller('disputes')
export class DisputesController {
  constructor(private readonly disputes: DisputeService) {}

  @Post()
  @Roles('CUSTOMER', 'DRIVER')
  @Idempotent()
  async open(@Body(zod(openDisputeSchema)) body: z.infer<typeof openDisputeSchema>, @CurrentUser() user: AuthUser) {
    return ok(await this.disputes.open(user, body), 'Dispute opened');
  }

  @Get('reasons')
  async reasons() {
    return ok(await this.disputes.reasons());
  }

  @Get('me')
  @Roles('CUSTOMER', 'DRIVER')
  async mine(@Query() q: Record<string, string>, @CurrentUser() user: AuthUser) {
    const page = parsePage(q);
    const { items, total } = await this.disputes.listMine(user, page, q.status);
    return paged(items, { page: page.page, limit: page.limit, total });
  }

  /** Pre-signed upload for evidence before the dispute exists. */
  @Post('uploads')
  @Roles('CUSTOMER', 'DRIVER')
  async presignPending(@Body(zod(uploadSchema)) body: z.infer<typeof uploadSchema>, @CurrentUser() user: AuthUser) {
    return ok(await this.disputes.presignEvidence(user, null, body));
  }

  @Get(':id')
  async get(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser() user: AuthUser) {
    return ok(await this.disputes.get(user, id));
  }

  @Post(':id/messages')
  async message(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(zod(messageSchema)) body: z.infer<typeof messageSchema>,
    @CurrentUser() user: AuthUser,
    @Req() req: any,
  ) {
    return ok(await this.disputes.addMessage(user, id, body.body ?? body.message, body.evidenceFileIds ?? [], actionContext(req, user)), 'Message added');
  }

  @Post(':id/uploads')
  async presign(@Param('id', new ParseUUIDPipe()) id: string, @Body(zod(uploadSchema)) body: z.infer<typeof uploadSchema>, @CurrentUser() user: AuthUser) {
    return ok(await this.disputes.presignEvidence(user, id, body));
  }
}
