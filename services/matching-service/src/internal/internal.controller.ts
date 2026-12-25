import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { InternalOr } from '@yc/auth-kit';
import { ok } from '@yc/contracts';
import { AdminMatchingService } from '../modules/matching/admin-matching.service';

/** Service-token routes (design 5.8: "Why each driver was chosen or skipped"). */
@Controller('internal/matching')
export class InternalController {
  constructor(private readonly svc: AdminMatchingService) {}

  @Get('runs/:orderId')
  @InternalOr('ADMIN')
  async runs(@Param('orderId', new ParseUUIDPipe()) orderId: string) {
    return ok(await this.svc.runs(orderId));
  }
}
