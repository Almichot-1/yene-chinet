import { Controller, Get, Query } from '@nestjs/common';
import { AuthUser, CurrentUser, Roles } from '@yc/auth-kit';
import { paged, parsePage } from '@yc/contracts';
import { AuditService } from './audit.service';

/** GET /admin/audit-logs (design 5.12): filter by actor, action, entity, date. */
@Controller('admin/audit-logs')
@Roles('ADMIN')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  async list(@Query() q: Record<string, string>, @CurrentUser() user: AuthUser) {
    const page = parsePage(q);
    const { items, total } = await this.audit.list(
      user.role,
      {
        actorId: q.actorId ?? q.adminUserId,
        action: q.action,
        entityType: q.entityType ?? q.targetType,
        entityId: q.entityId ?? q.targetId,
        source: q.source,
        from: q.from,
        to: q.to,
        search: q.search ?? q.q,
      },
      page,
    );
    return paged(items, { page: page.page, limit: page.limit, total });
  }
}
