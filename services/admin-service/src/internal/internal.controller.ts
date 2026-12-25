import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { Internal } from '@yc/auth-kit';
import { ok } from '@yc/contracts';
import { DisputeService } from '../modules/dispute/dispute.service';

/** Service-token routes. Not required by other services, offered for Order/Payment checks. */
@Controller('internal/disputes')
@Internal()
export class InternalController {
  constructor(private readonly disputes: DisputeService) {}

  @Get('by-order/:orderId')
  async byOrder(@Param('orderId', new ParseUUIDPipe()) orderId: string) {
    return ok(await this.disputes.byOrder(orderId));
  }

  @Get('stats')
  async stats() {
    return ok({ open: await this.disputes.openCount() });
  }
}
