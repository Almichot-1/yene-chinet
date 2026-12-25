import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { Roles } from '@yc/auth-kit';
import { ok, paged, parsePage } from '@yc/contracts';
import { CustomersService } from '../customers/customers.service';

/**
 * GET /admin/customers (design 5.4). The old GET /admin/customers/:id/requests
 * moved to order-service as GET /admin/orders?customerId=<userId>.
 */
@Controller('admin/customers')
@Roles('ADMIN')
export class AdminCustomersController {
  constructor(private readonly svc: CustomersService) {}

  @Get()
  async list(@Query() q: Record<string, string>) {
    const page = parsePage(q);
    const company = q.company === 'true' || q.type === 'company' ? true : q.company === 'false' ? false : undefined;
    const { items, total } = await this.svc.adminList({ q: q.q ?? q.search, company }, page);
    return paged(items, { page: page.page, limit: page.limit, total });
  }

  /** Accepts the customer id or the account (user) id. */
  @Get(':id')
  async byId(@Param('id', new ParseUUIDPipe()) id: string) {
    return ok(await this.svc.getById(id));
  }
}
