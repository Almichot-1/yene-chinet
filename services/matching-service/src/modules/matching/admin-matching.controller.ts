import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { AuthUser, CurrentUser, Roles } from '@yc/auth-kit';
import { ok, paged, parsePage, zod } from '@yc/contracts';
import { z } from 'zod';
import { AdminMatchingService } from './admin-matching.service';
import { matchConfigPatchSchema } from './match-config';

const surgeSchema = z.object({
  id: z.string().uuid().optional(),
  city: z.string().trim().min(1).default('addis-ababa'),
  name: z.string().trim().min(2).max(120),
  minOpenOrders: z.number().int().min(0),
  maxOnlineDrivers: z.number().int().min(0),
  multiplierBps: z.number().int().min(10000).max(50000).default(10000),
  active: z.boolean().default(true),
  startsAt: z.string().datetime().optional().nullable(),
  endsAt: z.string().datetime().optional().nullable(),
});

/** /api/v1/admin/matching/* (design 5.8 admin rows + old admin match logs and ops metrics). */
@Controller('admin/matching')
@Roles('ADMIN')
export class AdminMatchingController {
  constructor(private readonly svc: AdminMatchingService) {}

  @Get('config')
  async config() {
    return ok(await this.svc.getConfig());
  }

  /** Change weights and radius (audited: new version row with actor and reason). */
  @Patch('config')
  async updateConfig(@Body(zod(matchConfigPatchSchema)) body: z.infer<typeof matchConfigPatchSchema>, @CurrentUser() user: AuthUser) {
    return ok(await this.svc.updateConfig(body, user.id), 'Matching configuration updated');
  }

  @Get('surge')
  async surge() {
    return ok(await this.svc.listSurge());
  }

  @Post('surge')
  async upsertSurge(@Body(zod(surgeSchema)) body: z.infer<typeof surgeSchema>, @CurrentUser() user: AuthUser) {
    return ok(await this.svc.upsertSurge(body, user.id), 'Surge rule saved');
  }

  @Get('runs/:orderId')
  async runs(@Param('orderId', new ParseUUIDPipe()) orderId: string) {
    return ok(await this.svc.runs(orderId));
  }

  @Get('match-logs')
  async matchLogs(@Query() q: Record<string, string>) {
    const page = parsePage(q);
    const { items, total } = await this.svc.matchLogs({ orderId: q.orderId, driverId: q.driverId, outcome: q.outcome }, page);
    return paged(items, { page: page.page, limit: page.limit, total });
  }

  @Get('metrics')
  async metrics() {
    return ok(await this.svc.metrics());
  }
}
