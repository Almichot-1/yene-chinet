import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { Internal } from '@yc/auth-kit';
import { ApiError, ok } from '@yc/contracts';
import { CustomersService } from '../modules/customers/customers.service';

/** Lookup for Order and Notification (design 5.4). Keyed by Identity account id. */
@Controller('internal/customers')
@Internal()
export class InternalController {
  constructor(private readonly svc: CustomersService) {}

  @Get(':userId')
  async byUser(@Param('userId', new ParseUUIDPipe()) userId: string) {
    return ok(await this.svc.getByUserId(userId));
  }

  @Get()
  async list(@Query('ids') ids?: string) {
    const list = (ids ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    if (!list.length) throw ApiError.badRequest('ids is required');
    if (list.length > 200) throw ApiError.badRequest('At most 200 ids');
    return ok(await this.svc.listByUserIds(list));
  }
}
